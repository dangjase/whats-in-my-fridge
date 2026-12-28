"""Isolated Mac pilot. Serve one frozen Expo export and one same-origin OCR action."""
import argparse
import asyncio
from contextlib import suppress
from http import HTTPStatus
import json
import math
from pathlib import Path
import re
import unicodedata

HOST, PORT = "127.0.0.1", 8195
AUTHORITY = f"{HOST}:{PORT}"
ORIGIN = "http://" + AUTHORITY
MARKER = b'<meta name="fridge-labels" content="H">'
ENDPOINT = "/api/read-labels"
MAX_JPEG = 2 * 1024 * 1024
MAX_RESPONSE = 96 * 1024
WORKER_SECONDS = 15
READ_SECONDS = 5
PROFILE = "(version 1)(allow default)(deny network*)"
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob: data:; "
       "font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")


class Reject(Exception):
    def __init__(self, code):
        self.code = code


def static_files(root):
    # Read an explicit list once. No filesystem lookup uses a request path.
    def load(name):
        path = root / name
        if path.resolve(strict=True) != path or not path.is_file():
            raise ValueError("Expected ordinary files in a frozen export")
        return path.read_bytes()

    root = root.resolve(strict=True)
    html = load("index.html")
    scripts = re.findall(rb'<script src="(/_expo/static/js/web/index-[a-f0-9]{32}\.js)"', html)
    if len(scripts) != 1 or html.count(b"</head>") != 1 or b"fridge-labels" in html:
        raise ValueError("Expected an unmodified Expo web export")
    script = scripts[0].decode("ascii")
    index = ("text/html; charset=utf-8", html.replace(b"</head>", MARKER + b"</head>"))
    return {
        "/": index, "/index.html": index,
        "/favicon.ico": ("image/x-icon", load("favicon.ico")),
        script: ("text/javascript; charset=utf-8", load(script[1:])),
    }


def valid_number(x):
    return type(x) in (float, int) and 0 <= x <= 1 and math.isfinite(x)


def checked_payload(raw):
    if len(raw) > MAX_RESPONSE:
        raise Reject(502)
    data = json.loads(raw.decode("utf-8"))
    if not isinstance(data, dict) or set(data) != {"lines"}:
        raise Reject(502)
    lines = data["lines"]
    if not isinstance(lines, list) or len(lines) > 80:
        raise Reject(502)
    for line in lines:
        if not isinstance(line, dict) or set(line) != {"text", "confidence", "box"}:
            raise Reject(502)
        text, box = line["text"], line["box"]
        if (not isinstance(text, str) or not text.strip() or len(text.encode("utf-16-le")) > 360
                or any(unicodedata.category(c) in {"Cc", "Cf", "Cs", "Zl", "Zp"} for c in text)
                or not valid_number(line["confidence"]) or not isinstance(box, dict)
                or set(box) != {"x", "y", "width", "height"}
                or not all(map(valid_number, box.values()))
                or not box["width"] or not box["height"]
                or box["x"] + box["width"] > 1.000001 or box["y"] + box["height"] > 1.000001):
            raise Reject(502)
    return raw


async def recognize(worker, image, reader):
    # The trusted binary accepts stdin only. Keep stderr, images and OCR off disk.
    process = await asyncio.create_subprocess_exec(
        "/usr/bin/sandbox-exec", "-p", PROFILE, str(worker),
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL, env={"PATH": "/usr/bin:/bin"},
    )
    io = asyncio.create_task(process.communicate(image))
    closed = asyncio.create_task(reader.read(1))
    try:
        done, _ = await asyncio.wait((io, closed), timeout=WORKER_SECONDS,
                                     return_when=asyncio.FIRST_COMPLETED)
        if closed in done:  # Disconnected or pipelined a second request.
            raise Reject(400)
        if io not in done:
            raise Reject(504)
        payload, _ = io.result()
        if process.returncode:
            raise Reject(422 if process.returncode == 2 else 503)
        return checked_payload(payload)
    finally:
        closed.cancel()
        if process.returncode is None:
            with suppress(ProcessLookupError):
                process.kill()
        await asyncio.gather(io, closed, return_exceptions=True)
        await process.wait()


async def request_headers(reader):
    raw = await reader.readuntil(b"\r\n\r\n")
    rows = raw[:-4].decode("ascii").split("\r\n")
    # One request per connection. Only HTTP/1.1 origin form and fixed lengths.
    match = re.fullmatch(r"([A-Z]+) (/[!-~]*) HTTP/1\.1", rows[0])
    if not match:
        raise Reject(400)
    headers = {}
    for row in rows[1:]:
        name, sep, value = row.partition(":")
        key = name.lower()
        if (not sep or key in headers or not re.fullmatch("[a-z0-9-]+", key)
                or not re.fullmatch("[ -~]*", value)):
            raise Reject(400)
        headers[key] = value.strip()
    if headers.get("host") != AUTHORITY or headers.get("origin", ORIGIN) != ORIGIN:
        raise Reject(403)
    if headers.keys() & {"transfer-encoding", "content-encoding", "expect", "upgrade"}:
        raise Reject(400)
    return *match.groups(), headers


class Preview:
    def __init__(self, root, worker):
        self.files = static_files(root)
        self.worker = worker.resolve(strict=True)
        self.busy = False
        self.active = 0

    async def route(self, reader, method, target, headers):
        if method in ("GET", "HEAD"):
            if "content-length" in headers and headers["content-length"] != "0":
                raise Reject(400)
            path = target.partition("?")[0]
            if path not in self.files:
                raise Reject(404)
            return self.files[path]
        if method != "POST" or target != ENDPOINT:
            raise Reject(405)
        if (headers.get("origin") != ORIGIN or headers.get("sec-fetch-site") != "same-origin"
                or headers.get("x-fridge-labels") != "H" or "authorization" in headers
                or "cookie" in headers):
            raise Reject(403)
        if headers.get("content-type") != "image/jpeg":
            raise Reject(415)
        length = headers.get("content-length", "")
        if not re.fullmatch("[1-9][0-9]{0,9}", length):
            raise Reject(400)
        if int(length) > MAX_JPEG:
            raise Reject(413)
        if self.busy:
            raise Reject(429)
        self.busy = True
        try:
            image = await asyncio.wait_for(reader.readexactly(int(length)), READ_SECONDS)
            if not image.startswith(b"\xff\xd8\xff") or not image.endswith(b"\xff\xd9"):
                raise Reject(422)
            payload = await recognize(self.worker, image, reader)
            return "application/json", payload
        finally:
            self.busy = False

    async def handle(self, reader, writer):
        if self.active >= 12:
            writer.close()
            return
        self.active += 1
        try:
            method = ""
            try:
                method, path, headers = await asyncio.wait_for(request_headers(reader), READ_SECONDS)
                mime, body = await self.route(reader, method, path, headers)
                code = 200
            except Reject as error:
                code = error.code
            except (asyncio.IncompleteReadError, asyncio.LimitOverrunError, UnicodeError):
                code = 400
            except asyncio.TimeoutError:
                code = 408
            except Exception:
                code = 503
            if code != 200:
                mime, body = "application/json", b'{"error":"unavailable"}'
            response = (f"HTTP/1.1 {code} {HTTPStatus(code).phrase}\r\n"
                        f"Content-Type: {mime}\r\nContent-Length: {len(body)}\r\n"
                        f"Content-Security-Policy: {CSP}\r\n"
                        "Connection: close\r\nCache-Control: no-store\r\n"
                        "X-Content-Type-Options: nosniff\r\nReferrer-Policy: same-origin\r\n"
                        "Cross-Origin-Resource-Policy: same-origin\r\n\r\n")
            writer.write(response.encode("ascii"))
            if method != "HEAD":
                writer.write(body)
            await asyncio.wait_for(writer.drain(), 5)
        except (ConnectionError, asyncio.TimeoutError):
            pass
        finally:
            writer.close()
            self.active -= 1

    async def listen(self):
        return await asyncio.start_server(self.handle, HOST, PORT, limit=16384, backlog=12)


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("web", type=Path)
    parser.add_argument("worker", type=Path)
    args = parser.parse_args()
    preview = Preview(args.web, args.worker)
    async with await preview.listen() as server:
        await server.serve_forever()


if __name__ == "__main__":
    with suppress(KeyboardInterrupt):
        asyncio.run(main())
