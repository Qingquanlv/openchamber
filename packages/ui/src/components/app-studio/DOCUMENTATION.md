# App Studio roles and app management

## Ownership

FDA supplies role declarations, account bindings, database metadata, and case evidence. Architecture filters the diagram and the case tree together. The preview frame owns the running app's login. App management reads live diagnostics from `useAppStudioDiagnosticsStore`, fixed-path dev logs from `GET /api/app-studio/backend-logs`, and read-only preview API probes from `POST /api/app-studio/preview/proxy-read`.

## Invariants

- A role can have backend routes without a matching page, test or account. Only explicit page evidence connects that role to a page.
- Project-root previews and fallback requirement diagrams use separate scopes. Browsing the fallback can never queue a login in either scope.
- Manual preview choices supersede queued diagram choices even during the first frame load.
- Blocked cases stay visible so a reviewer can inspect the permission boundary.
- Missing availability in a legacy response permits a unique available account for the same role. An explicit unavailable or unknown binding stays view-only.
- Write controls stay fail-closed: `useStudioReadOnly()` returns `true` unless FDA health status is `'loaded'` and `read_only` is explicitly `false`.
- Single-shot request replay and app-user reads go exclusively through `POST /api/app-studio/preview/proxy-read` with `GET` or `HEAD`, never follow redirects, and forward only explicit `appAuthorization` and allowlisted `appHeaders` without leaking host cookies or tokens.
- Recorded diagnostics in `useAppStudioDiagnosticsStore` never persist bearer tokens, cookies, or request bodies, normalize preview filenames before opening the Code drawer, and treat Hosted `previewOrigin` URLs as `sameOrigin: true`.
- Replaying a request requires explicit confirmation showing the active identity (localized Guest label when unauthenticated), never overwrites the original request record, and aborts via `AbortController` on workspace change or unmount.

## Decisions

### Why defer login until the preview opens

Architecture can be inspected without a running app. Applying an account while browsing diagrams would also bypass the preview frame's storage verification. A role change therefore carries only the account ID to that workspace's next live preview.

### Why isolate `preview/proxy-read` from `/__app_preview/*`

The `/__app_preview/*` proxy serves interactive iframe traffic and may forward mutations or redirects. App management reads and diagnostics replay must remain strictly read-only, stop at 3xx redirects, and keep host session credentials isolated from the target app.
