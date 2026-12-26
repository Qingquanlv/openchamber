# App Studio Server Proxy & Guardrails

## Ownership

This folder owns the OpenChamber Node/Express server side of App Studio:

- Managing and proxying the loopback `fda serve` Python daemon under `/api/fda/*` (`fda-daemon.ts`).
- Serving the self-contained preview interaction bridge at `/__app_preview_bridge.js` (`preview-bridge-client.ts`).
- Proxying same-origin workspace live previews and Vite HMR WebSockets under `/__app_preview/:workspaceKey/*` (`preview-proxy.ts`).
- Checking candidate file mutations in Global Chat mode before backend/schema edits (`global-chat-guard.ts`).
- Composing these routes and upgrade handlers onto the OpenChamber Express app and HTTP server (`routes.ts`).

## Invariants

- **`/api/fda/*` streaming & auth:** Strips only `/api/fda` while preserving raw query strings, replaces incoming `Authorization` and `Cookie` headers with the owner-only `fda serve` Bearer token, forces `Accept-Encoding: identity`, never buffers or compresses `text/event-stream` responses, and aborts the upstream request when the client closes before `res.writableEnded` or before `req.complete`. For `GET /api/fda/studio/prototype` HTTP `200` `text/html` responses, the proxy injects the inline draft sandbox bridge (`<script data-draft-sandbox="true">`) while preserving `Content-Security-Policy: sandbox allow-scripts allow-forms` so element picking and red-box annotation work without granting `allow-same-origin`.
- **Preview HTTP & WebSocket authorization:** When `uiAuthController`, `tunnelAuthController`, or `isRequestOriginAllowed` are provided, HTTP `/__app_preview/*` requests enforce `tunnelAuthController.requireTunnelSession` (`oc_tunnel_session` cookie or hub Bearer token) on tunnel/public scopes and `uiAuthController.requireAuth` (enforcing client-token auth on relay provenance even when passwordless) on local/relay scopes; WebSocket upgrades reuse `createTerminalAdmission` so tunnel sessions, hub Bearer tokens, relay client credentials, origin checks, and live session/client revocations behave identically across password and passwordless modes.
- **Node `IncomingMessage` `close` handling:** On `POST` SSE endpoints (`/studio/tests/run`, `/studio/slices/:sliceId/build-stream`), Node emits `req.close` once the request body finishes draining (`req.complete === true`) rather than when the TCP socket drops. Client disconnect detection therefore gates on `!req.complete` or `!res.writableEnded` on `res.close`.
- **Same-origin preview injection boundary:** `/__app_preview/:workspaceKey/*` only registers or defaults to loopback upstream targets (`127.0.0.1`, `localhost`, `::1`), sets `Accept-Encoding: identity` only for likely HTML document requests, injects `<script src="/__app_preview_bridge.js"></script>` strictly on HTTP `200` `text/html` responses, strips `X-Frame-Options` and CSP `frame-ancestors` directives, and streams JS, CSS, JSON, binary assets, and non-`200` (`304`, `404`, `500`) responses byte-identically.
- **Fixed default preview target & startup reconnect:** Fixed container deployments can configure a default loopback upstream via `OPENCHAMBER_PREVIEW_TARGET_URL` or `OPENCHAMBER_PREVIEW_TARGET_PORT` (with optional `OPENCHAMBER_PREVIEW_TARGET_HOST` and `OPENCHAMBER_PREVIEW_TARGET_PROTOCOL`). Explicit per-workspace registrations take precedence over `defaultTarget`, which is also exposed on `GET /api/app-studio/preview/targets`. When an upstream target is unreachable on a browser document navigation, the proxy returns HTTP `502` with `X-OpenChamber-Preview-Status: upstream-unreachable` and an auto-retrying connecting HTML page (`preview-status-pages.ts`); non-document requests still receive the JSON `502` error payload.
- **Global Chat write guard:** Pure frontend copy, layout, component, and theme edits remain allowed in `global-chat` mode; Alembic migrations, SQL/ORM models, OpenAPI schemas, and backend route/Python edits fail closed with `schema_or_route_change` until upgraded to a tracked requirement slice.

- **Frozen `runtime.ts` seam:** `packages/web/server/runtime.ts` stays limited to its 5-line registration/path-predicate wiring; all new routes, env config, and lifecycle handling belong inside `packages/web/server/lib/app-studio/` so upstream server merges stay conflict-free.

The preview bridge accepts storage changes only from its parent at the configured Studio origin. An identity change updates named local or session storage entries together. An empty value removes the key. The parent verifies the result after reload, reading same-origin storage directly or requesting a receipt from the cross-origin frame. A receipt contains only the request ID and success flag.

## Decisions

### Why the preview verifies storage after reload

Hosted previews use a separate origin. The host cannot inspect that storage directly, and a load event alone cannot tell whether the application retained the token. The host matches the frame, origin and request ID before changing the selected role.


### Why `/__app_preview` WebSocket HMR upgrades forward raw HTTP sockets via `net.connect`

Vite HMR negotiates custom subprotocols (`vite-hmr`) and extensions (`permessage-deflate`) during the HTTP `101` handshake. Forwarding the rewritten upgrade handshake and piping raw TCP/TLS streams preserves subprotocols, frame fragmentation, and upstream rejection codes without re-framing overhead.
