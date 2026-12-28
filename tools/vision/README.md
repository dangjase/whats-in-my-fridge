# Build H · Read labels on this Mac

This is a local experiment for an isolated Expo web export. Use synthetic inputs during verification. The server serves the app and runs Apple Vision on one JPEG per explicit request. No OCR code runs in Expo Go. The frozen G.1 service on 8193 and the F.2 preview on 8190 remain independent. Never start the H service against their exports.

## Run the isolated checks

Use the project Mac with Swift, the installed Apple Vision framework, `/usr/bin/sandbox-exec` and Python 3.14 on PATH. No packages, project installs, downloaded models, secrets or cloud services are required. Run the following from the project root **when 8195 is free**. Leave an active preview alone.

```sh
python3 -B tools/vision/tests.py
```

This temporarily binds only `127.0.0.1:8195` with a synthetic page. It compiles a disposable worker and fixture generator, draws labels in memory, and checks the real OCR result. The suite rejects the G.1 origin and header, the F.2 origin and video bodies. It also verifies network denial inside the worker profile, exact request headers, static allowlist, response limits, concurrency, disconnect and a real 15-second timeout. A first-ever Vision cold start can exceed the deadline. If it does, the read fails and manual entry remains available. The tests neither launch an H preview nor use the kitchen database.

## Launch an isolated candidate for verification

Use only the trusted H export that Principal built with `EXPO_PUBLIC_LABEL_PILOT=H`. Verify the matching frozen sources and compile a fresh worker in a new temporary directory for every launch. Keep the executable and server outside the web directory. No request can provide a path or choose an executable.

```sh
kit="$(mktemp -d)" &&
swiftc -target arm64-apple-macosx15.0 tools/vision/ReadLabels.swift -o "$kit/read-labels" &&
python3 -B tools/vision/serve.py /absolute/path/to/frozen-web "$kit/read-labels"
```

Use the installed Apple Silicon toolchain on this Mac. Keep the temporary worker in place while the server runs. The foreground process has no access log or startup banner. Stop it with Control-C before removing the temporary worker. Verify readiness against the H export with one synthetic image under the 15-second deadline. Use the matching frozen G.1 kit only for [G.1 restarts](../../docs/DEVELOPMENT.md#build-g-local-label-reading). A fresh build does not guarantee a fast cold start.

Keep the exact origin `http://127.0.0.1:8195`. Do not proxy, tunnel or expose it to a LAN. A different port, hostname, iframe, absent build flag or missing response marker disables the UI action. A manual app export does not gain the feature from the marker alone.

The server reads only the index, its one hashed Expo web JS bundle and favicon at startup. It rejects symlinks and unexpected index layouts. The in-memory HTML receives one `<meta name="fridge-labels" content="H">` before the closing head tag. On-disk bytes and the JS bundle do not change. Query strings such as a build fingerprint on the page are ignored for static lookup. No directory listing, source tree, source maps, arbitrary file routes or native bundles are served. Responses have no-store, a same-origin resource policy, no CORS access and a content security policy prohibiting framing and remote resources.

## Browser contract

The app handles video length, section navigation and decoding. The five-minute pilot changes none of the OCR size or time limits. Opening a clip, switching sections or browsing stills must never invoke OCR. Only **Read labels** on the selected photo or currently displayed still submits a single JPEG. Never send the movie, audio or consecutive frames for automatic review.

- Use only `POST /api/read-labels` at the exact origin. No query string. Require `Host: 127.0.0.1:8195`, `Origin: http://127.0.0.1:8195`, `Sec-Fetch-Site: same-origin`, `X-Fridge-Labels: H`, `Content-Type: image/jpeg` and a fixed positive Content-Length. The browser sets the standard headers from a same-origin fetch with a JPEG Blob. Omit credentials. No redirects, multipart, chunked bodies, content encoding or paths.
- Send the flattened upright photo or user-chosen video still. The H browser scales to 1600 pixels on the long edge. The service independently limits both dimensions to 2048 and the body to 2 MiB. Validate JPEG markers, ImageIO type, single image, orientation and dimensions before OCR. Limit header input to 16 KiB, header and body intake to five seconds each, and simultaneous handlers to twelve. Only one image intake or OCR job can run at once. A second job gets HTTP 429.
- The process receives bytes on stdin and returns JSON on stdout. It runs English Apple Vision text recognition, accurate revision 3, through a network-denied sandbox. No fallback to an unsandboxed worker. The service kills the worker on disconnect or after 15 seconds, reaps it and drops the pending result. The browser independently aborts at 20 seconds. Worker stderr is discarded. A failure returns a generic error with no OCR, path or image content.
- A successful response has `{lines:[{text,confidence,box:{x,y,width,height}}]}`. Coordinates use the top-left corner and fractions of the submitted upright JPEG. Return up to 80 lines, 180 UTF-16 units per line and 96 KiB of JSON. Controls, bidi formatting and malformed boxes are excluded or fail the response. Text confidence measures transcription. It cannot establish the existence, number, remaining amount or expiry of a product.
- [The matching rules](../../src/domain/labels.ts) belong to the browser. [The evidence view](../../src/ui/Labels.tsx) shows the source crop and exact quote. Keep each candidate unchecked and editable. Confirm the name and quantity, and choose any reminder manually. A serving idea, ingredient panel or label printed twice can be misleading. Cancel, error or empty results leave manual review available. No multi-frame inference.

## Data lifetime and limits

The application service never writes received images, temporary image files, request logs or OCR transcripts. Only the operator's build artifacts and the frozen export are required on disk. Input and output pass through memory and pipes. Static HTML and JS remain in server memory. The browser retains the current media and evidence for review. This is application-level behavior, with no guarantee of secure erasure of process memory, OS caches, swap or crash diagnostics. The system picker may download cloud-backed assets separately. Use local synthetic files.

The fixed origin and headers guard a browser boundary. They do not authenticate another local program that can construct HTTP requests. Use a trusted local machine and a trusted, fingerprinted export and helper. No public or multi-user deployment. Independent QA and HCI verification are required before offering H. See [capture findings](../../docs/CAPTURE.md) for the earlier experiment and failure cases.
