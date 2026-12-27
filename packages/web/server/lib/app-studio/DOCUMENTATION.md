# App Studio Server Proxy & Guardrails

## Ownership

This folder owns the OpenChamber Node/Express server side of App Studio:

- Managing and proxying the loopback `fda serve` Python daemon under `/api/fda/*` (`fda-daemon.ts`).
- Serving the self-contained preview interaction bridge at `/__app_preview_bridge.js` (`preview-bridge-client.ts`).
- Proxying same-origin workspace live previews and Vite HMR WebSockets under `/__app_preview/:workspaceKey/*` (`preview-proxy.ts`).
- Reading fixed-path backend dev logs safely under `GET /api/app-studio/backend-logs` (`backend-logs.ts`).
- Issuing isolated read-only preview API probes under `POST /api/app-studio/preview/proxy-read` (`preview-read.ts`).
- Checking candidate file mutations in Global Chat mode before backend/schema edits (`global-chat-guard.ts`).
- Composing these routes and upgrade handlers onto the OpenChamber Express app and HTTP server (`routes.ts`).

## Invariants

- **`/api/fda/*` streaming & auth:** Strips only `/api/fda` while preserving raw query strings, replaces incoming `Authorization` and `Cookie` headers with the owner-only `fda serve` Bearer token, forces `Accept-Encoding: identity`, never buffers or compresses `text/event-stream` responses, and aborts the upstream request when the client closes before `res.writableEnded` or before `req.complete`. For `GET /api/fda/studio/prototype` HTTP `200` `text/html` responses, the proxy injects the inline draft sandbox bridge (`<script data-draft-sandbox="true">`) while preserving `Content-Security-Policy: sandbox allow-scripts allow-forms` so element picking and red-box annotation work without granting `allow-same-origin`.
- **Preview HTTP & WebSocket authorization:** When `uiAuthController`, `tunnelAuthController`, or `isRequestOriginAllowed` are provided, HTTP `/__app_preview/*` requests enforce `tunnelAuthController.requireTunnelSession` (`oc_tunnel_session` cookie or hub Bearer token) on tunnel/public scopes and `uiAuthController.requireAuth` (enforcing client-token auth on relay provenance even when passwordless) on local/relay scopes; WebSocket upgrades reuse `createTerminalAdmission` so tunnel sessions, hub Bearer tokens, relay client credentials, origin checks, and live session/client revocations behave identically across password and passwordless modes.
- **Node `IncomingMessage` `close` handling:** On `POST` SSE endpoints (`/studio/tests/run`, `/studio/slices/:sliceId/build-stream`), Node emits `req.close` once the request body finishes draining (`req.complete === true`) rather than when the TCP socket drops. Client disconnect detection therefore gates on `!req.complete` or `!res.writableEnded` on `res.close`.
- **Same-origin preview injection boundary:** `/__app_preview/:workspaceKey/*` only registers or defaults to loopback upstream targets (`127.0.0.1`, `localhost`, `::1`), sets `Accept-Encoding: identity` only for likely HTML document requests, injects `<script src="/__app_preview_bridge.js"></script>` strictly on HTTP `200` `text/html` responses, strips `X-Frame-Options` and CSP `frame-ancestors` directives, and streams JS, CSS, JSON, binary assets, and non-`200` (`304`, `404`, `500`) responses byte-identically.
- **Fixed default preview target & startup reconnect:** Fixed container deployments can configure a default loopback upstream via `OPENCHAMBER_PREVIEW_TARGET_URL` or `OPENCHAMBER_PREVIEW_TARGET_PORT` (with optional `OPENCHAMBER_PREVIEW_TARGET_HOST` and `OPENCHAMBER_PREVIEW_TARGET_PROTOCOL`). Explicit per-workspace registrations take precedence over `defaultTarget`, which is also exposed on `GET /api/app-studio/preview/targets`. When an upstream target is unreachable on a browser document navigation, the proxy returns HTTP `502` with `X-OpenChamber-Preview-Status: upstream-unreachable` and an auto-retrying connecting HTML page (`preview-status-pages.ts`); non-document requests still receive the JSON `502` error payload.
- **Global Chat write guard:** Pure frontend copy, layout, component, and theme edits remain allowed in `global-chat` mode; Alembic migrations, SQL/ORM models, OpenAPI schemas, and backend route/Python edits fail closed with `schema_or_route_change` until upgraded to a tracked requirement slice.
- **Backend log reader (`GET /api/app-studio/backend-logs`):** Enforces `httpAuthorizer`, reads only the fixed server-configured path (`OPENCHAMBER_BACKEND_LOG_PATH` or `/tmp/fastapi-dev.log`, or test-injected `backendLogPath`) and ignores client-supplied path parameters. Opens asynchronously with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK` and checks `handle.stat().isFile()`, mapping `ELOOP`, `EISDIR`, `ENOTDIR`, `ENXIO`, and non-regular files to HTTP `422` (`invalid_log_path`) and `ENOENT` to `{ exists: false }`. Reads at most the trailing 256 KiB and 500 lines, redacts `Authorization` and `Cookie` values without swallowing trailing status text, and applies `search` against redacted lines only.
- **Read-only preview proxy (`POST /api/app-studio/preview/proxy-read`):** Enforces `httpAuthorizer`, accepts only `GET` or `HEAD`, validates `workspaceKey` and requires `path` to be printable ASCII (`0x21..0x7e`) starting with a single `/` without `://`, `\`, or `#`, rejects non-Latin-1 (`> 0xff`) or control characters in `appAuthorization` and allowlisted `appHeaders`, and resolves targets exclusively through `previewTargets` / `effectiveResolvePreviewTarget` (loopback only). Builds upstream headers from scratch so host `Authorization` and `Cookie` (`oc_ui_session`, `oc_tunnel_session`) are never leaked; forwards only explicit `appAuthorization` and allowlisted `appHeaders`. Sends one `http.request`/`https.request` inside `try/catch` (mapping synchronous `TypeError` to `400 invalid_preview_read_request`) with no redirect following, returning `{ status, ok, redirected: true, redirectLocation }` on `3xx`, enforces a 256 KiB body cap (`502 preview_response_too_large`) and a 15s deadline (`504 preview_read_timeout`), and aborts upstream only on `!req.complete` or `!res.writableEnded`.

- **Frozen `runtime.ts` seam:** `packages/web/server/runtime.ts` stays limited to its 5-line registration/path-predicate wiring; all new routes, env config, and lifecycle handling belong inside `packages/web/server/lib/app-studio/` so upstream server merges stay conflict-free.

The preview bridge accepts storage changes only from its parent at the configured Studio origin. An identity change updates named local or session storage entries together. An empty value removes the key. The parent verifies the result after reload, reading same-origin storage directly or requesting a receipt from the cross-origin frame. A receipt contains only the request ID and success flag.

## Decisions

### Why the preview verifies storage after reload

Hosted previews use a separate origin. The host cannot inspect that storage directly, and a load event alone cannot tell whether the application retained the token. The host matches the frame, origin and request ID before changing the selected role.


### Why `/__app_preview` WebSocket HMR upgrades forward raw HTTP sockets via `net.connect`

Vite HMR negotiates custom subprotocols (`vite-hmr`) and extensions (`permessage-deflate`) during the HTTP `101` handshake. Forwarding the rewritten upgrade handshake and piping raw TCP/TLS streams preserves subprotocols, frame fragmentation, and upstream rejection codes without re-framing overhead.

### Why `POST /api/app-studio/preview/proxy-read` is separate from `/__app_preview/*`

`/__app_preview/*` strips incoming `Authorization` so host credentials never reach workspace dev servers, and hosted previews run on a separate `previewOrigin`. A dedicated `GET`/`HEAD`-only endpoint lets app-user browsing and request replay carry an explicit `appAuthorization` while keeping host cookies/tokens isolated and refusing `3xx` redirects.

### Why `backend-logs.ts` opens with `O_NOFOLLOW` + `handle.stat()` instead of `lstat` then `open`

Checking `lstatSync` before `openSync` leaves a symlink TOCTOU window and blocks the Node event loop during periodic log polling. Async `fs.promises.open` with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK` followed by `handle.stat()` closes the race on the opened file descriptor and avoids hanging on FIFOs.
