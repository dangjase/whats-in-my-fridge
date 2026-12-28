"""Offline integration tests. Use synthetic images and a throwaway export only."""
import asyncio
from contextlib import redirect_stderr, redirect_stdout, suppress
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from unittest.mock import patch

import serve

HERE = Path(__file__).resolve().parent
SCRIPT = "/_expo/static/js/web/index-" + "b" * 32 + ".js"
HTML = f'<html><head></head><body><script src="{SCRIPT}" defer></script></body></html>'.encode()
HEADERS = {"Origin": serve.ORIGIN, "Sec-Fetch-Site": "same-origin", "X-Fridge-Labels": "H",
           "Content-Type": "image/jpeg"}

# Render two labels in memory. No image is written to disk.
FIXTURE = """
import AppKit
let w = Int(CommandLine.arguments[1])!
let image = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:w,pixelsHigh:450,bitsPerSample:8,
    samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:image)!
NSColor.white.setFill()
NSRect(x:0,y:0,width:w,height:450).fill()
for x in [45,465] {
  NSColor.systemBlue.setFill()
  NSRect(x:x-10,y:115,width:255,height:280).fill()
  ("OAT MILK" as NSString).draw(at:NSPoint(x:x,y:296),
    withAttributes:[.foregroundColor:NSColor.white,.font:NSFont.boldSystemFont(ofSize:44)])
}
FileHandle.standardOutput.write(image.representation(using:.jpeg,properties:[:])!)
"""


def compile_swift(source, binary):
    subprocess.run(["swiftc", "-target", "arm64-apple-macosx15.0", source, "-o", binary], check=True)


def message(method="GET", path="/", headers=None, body=b"", extra=""):
    h = {"Host": serve.AUTHORITY, **(headers or {})}
    if body:
        h.setdefault("Content-Length", str(len(body)))
    fields = "".join(f"{k}: {v}\r\n" for k, v in h.items() if v is not None)
    return f"{method} {path} HTTP/1.1\r\n{fields}{extra}\r\n".encode("ascii") + body


def post(body, path=serve.ENDPOINT, extra="", **overrides):
    return message("POST", path, {**HEADERS, **overrides}, body, extra)


async def connect(data):
    r, w = await asyncio.open_connection(serve.HOST, serve.PORT)
    w.write(data)
    await w.drain()
    return r, w


async def expect(code, data):
    r, w = await connect(data)
    try:
        response = await asyncio.wait_for(r.read(), 19)
        head, payload = response.split(b"\r\n\r\n", 1)
        assert int(head.split()[1]) == code, (code, head.splitlines()[0])
        assert b"Cache-Control: no-store" in head and b"frame-ancestors 'none'" in head
        assert b"access-control-allow-origin" not in head.lower()
        if code != 200:
            assert payload == b'{"error":"unavailable"}'
        return payload
    finally:
        w.close()
        with suppress(ConnectionError):
            await w.wait_closed()


async def run(root, worker, jpeg, wide, slow):
    assert serve.ORIGIN == "http://127.0.0.1:8195"
    assert serve.MARKER == b'<meta name="fridge-labels" content="H">'
    preview = serve.Preview(root, worker)
    async with await preview.listen() as server:
        assert server.sockets[0].getsockname() == ("127.0.0.1", 8195)
        for path in ["/", "/index.html", "/?build=abc123"]:
            output = await expect(200, message(path=path))
            assert output.count(serve.MARKER) == 1 and output.replace(serve.MARKER, b"") == HTML
        assert (root / "index.html").read_bytes() == HTML
        assert await expect(200, message(path=SCRIPT)) == b"synthetic"
        assert await expect(200, message(method="HEAD")) == b""
        for path in ["/secret", "/_expo/", "/../secret", "/%2E%2E/secret", "/metadata.json", serve.ENDPOINT]:
            await expect(404, message(path=path))
        await expect(403, message(headers={"Host": "localhost:8195"}))
        await expect(405, message("OPTIONS", serve.ENDPOINT))
        await expect(405, post(b"test", path=serve.ENDPOINT + "?file=ignore"))
        for key, bad in [("Host", "localhost:8195"), ("Origin", None), ("Origin", "null"),
                         ("Host", "127.0.0.1:8193"), ("Origin", "http://127.0.0.1:8193"),
                         ("X-Fridge-Labels", "G"), ("Origin", "http://127.0.0.1:8190"), ("Sec-Fetch-Site", "same-site"),
                         ("Sec-Fetch-Site", None), ("X-Fridge-Labels", None),
                         ("X-Fridge-Labels", "F"), ("Cookie", "example"), ("Authorization", "example")]:
            await expect(403, post(b"test", **{key: bad}))
        await expect(400, post(b"test", extra="Origin: " + serve.ORIGIN + "\r\n"))
        await expect(400, post(b"test", extra="Content-Length: 4\r\n"))
        await expect(400, post(b"test", **{"Transfer-Encoding": "chunked"}))
        await expect(413, post(b"test", **{"Content-Length": str(serve.MAX_JPEG + 1)}))
        await expect(415, post(b"test", **{"Content-Type": "application/json"}))
        await expect(415, post(b"synthetic video", **{"Content-Type": "video/mp4"}))
        await expect(422, post(b"file:///ignore"))
        await expect(422, post(b"\xff\xd8\xffinvalid\xff\xd9"))
        await expect(422, post(wide))
        with patch.object(serve, "READ_SECONDS", 0.08):
            await expect(408, post(b"test", **{"Content-Length": "2000"}))

        # Validate actual sandbox denial against this isolated listener, without leaving the Mac.
        denial = await asyncio.create_subprocess_exec(
            "/usr/bin/sandbox-exec", "-p", serve.PROFILE, sys.executable, "-B", "-c",
            "import socket,errno; s=socket.socket();"
            "assert s.connect_ex(('127.0.0.1',8195)) in (errno.EPERM,errno.EACCES)")
        assert await denial.wait() == 0

        assert serve.WORKER_SECONDS == 15
        preview.worker = slow
        processes = []
        spawn = asyncio.create_subprocess_exec

        async def capture(*args, **kwargs):
            process = await spawn(*args, **kwargs)
            processes.append(process)
            return process

        with patch.object(asyncio, "create_subprocess_exec", capture):
            _, w = await connect(post(jpeg))
            for _ in range(100):
                if processes:
                    break
                await asyncio.sleep(.01)
            assert preview.busy and processes and processes[0].returncode is None
            await expect(429, post(jpeg))
            w.close()
            await w.wait_closed()
            await asyncio.wait_for(processes[0].wait(), 2)
            for _ in range(100):
                if not preview.busy:
                    break
                await asyncio.sleep(.01)
            assert not preview.busy and processes[0].returncode == -9
            start = time.monotonic()
            await expect(504, post(jpeg))
            assert 14.9 <= time.monotonic() - start < 18
            assert processes[-1].returncode == -9

        preview.worker = worker
        payload = await expect(200, post(jpeg))
        lines = json.loads(payload)["lines"]
        oats = [line["box"] for line in lines if line["text"].upper() == "OAT MILK"]
        assert len(oats) == 2 and abs(oats[0]["x"] - oats[1]["x"]) > .3
        assert all(0 < box["y"] < .4 for box in oats)


def check_bounds():
    for raw in [b"x" * (serve.MAX_RESPONSE + 1), b'{"lines":[{}]}',
                json.dumps({"lines": [{}] * 81}).encode()]:
        try:
            serve.checked_payload(raw)
        except serve.Reject:
            continue
        raise AssertionError("unsafe payload passed")
    for text in ["X" * 181, "bad\u202e", "bad\x00", "bad\n", "bad\u200b"]:
        item = dict(text=text, confidence=.9, box=dict(x=0, y=0, width=.5, height=.5))
        try:
            serve.checked_payload(json.dumps({"lines": [item]}).encode())
        except serve.Reject:
            continue
        raise AssertionError("unsafe text passed")


if __name__ == "__main__":
    check_bounds()
    with tempfile.TemporaryDirectory() as temp:
        kit = Path(temp)
        root = kit / "web"
        js = root / SCRIPT[1:]
        js.parent.mkdir(parents=True)
        js.write_bytes(b"synthetic")
        (root / "index.html").write_bytes(HTML)
        (root / "favicon.ico").write_bytes(b"ico")
        (root / "secret").write_bytes(b"never served")
        worker = kit / "read-labels"
        compile_swift(HERE / "ReadLabels.swift", worker)
        (kit / "test.swift").write_text(FIXTURE)
        compile_swift(kit / "test.swift", kit / "fixture")
        jpeg, wide = [subprocess.check_output([kit / "fixture", w]) for w in ("800", "2049")]
        slow = kit / "slow"
        slow.write_text("#!/bin/sh\nexec /bin/sleep 60\n")
        slow.chmod(0o700)
        before = set(kit.rglob("*"))
        output = io.StringIO()
        with redirect_stderr(output), redirect_stdout(output):
            asyncio.run(run(root, worker, jpeg, wide, slow))
        assert not output.getvalue() and set(kit.rglob("*")) == before
        print("PASS: loopback, static files, origin, JPEG, limits, sandbox, disconnect, 15s timeout, real OCR")
