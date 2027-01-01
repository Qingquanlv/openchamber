# App Studio roles and app management

## Ownership

FDA supplies role declarations, account bindings, database metadata, and case evidence. Architecture filters the diagram and the case tree together. The preview frame owns the running app's login. App management reads live diagnostics from `useAppStudioDiagnosticsStore`, fixed-path dev logs from `GET /api/app-studio/backend-logs`, and read-only preview API probes from `POST /api/app-studio/preview/proxy-read`.

## Quality report repairs

When a formal failure needs diagnosis, the first decision request returns a plan without granting write access. Studio sends it to the bound main session and waits for both a completed analysis and its FDA route. Only a matching report and round can reuse the choices. A scoped adapter repair goes directly to independent verification. A product repair goes through implementation and preview checks first. Pauses and unsupported routes leave the decision with the user.

## Hosted desktop

The web host opts in by setting `<meta name="app-studio-desktop" content="1">` and supplying the matching layout CSS. The split activates desktop controls only for a hosted app with a visible stage at 900 CSS pixels or wider. Layout changes preserve mounted editors and frames. The split owns focus, resizing and tab navigation. Preview and test panes derive their status from the actual frame and current results.

The host can mount its conversation picker inside `[data-studio-conversations]`. Treat this slot as disposable on resize or unmount. Session lookup, preview credentials and external report retrieval stay with the host. A host without the marker keeps the original layout.

The titlebar, sidebar and new view read navigation metadata for the current app only. Concurrent reads for the same app and runtime share one request. The next read after completion or failure goes back to the host. If a different app cannot load, its controls keep the fallback links and hide the previous name and admin link. The server authorizes each operation.

### Hosted mobile

The web host can opt into the mobile Studio layout with the `app-studio-mobile` meta tag set to `1`. Place app navigation in `[data-studio-mobile-navigation]` and optional stage actions in `[data-studio-mobile-actions]`. A host menu button with `aria-expanded="true"` receives the first Back press. The mobile shell owns conversation selection and first-prompt intake. The Studio button opens the stage and its view switcher in a slide-in panel. Closing it unmounts the stage and preserves the draft and selected view. The active label leaves space for three 36px buttons and their 2px gaps. Sequence case sources open in the single-file viewer on phones and in Code project files on desktop. The stage uses the same project and requirement selection as chat. A request to generate code or architecture brings the composer back into view for confirmation.

The mobile drawer owns one Back entry. Keep its history state when writing the preview path. During a ticket recheck, use a separate blank frame so the browser does not add an iframe navigation ahead of the drawer.

### Optional host services

A host can declare `<meta name="app-studio-disabled-services" content="accounts shared-pages update-polling pwa-install-prompt">` in the document head. Each token is optional. The document keeps this choice for its lifetime, including reconnects. Without the marker all existing runtime rules apply.

The account token skips OpenChamber account status and machine consent. The shared pages token starts the inbox and waiting list in their disabled state. Declaring this before mount avoids requests that the host already knows will fail. Server authorization and enterprise policy still govern direct requests.

Hosts that ship OpenChamber in a managed image can set `update-polling` to skip automatic OpenChamber update checks. Probing package managers during startup can block the server long enough for a local folder check to time out. Manual checks, desktop download events and OpenCode version checks keep their usual behavior.

A host that serves each workspace on a different origin can set `pwa-install-prompt`. This cancels the browser’s automatic installation offer and skips the OpenChamber installation notifications on web and mobile web. A dismissal in storage would only cover one origin. The host policy leaves existing install preferences and other notifications alone. Place the meta tag before the first script in the parent page to use the local manifest. This avoids a second request that WebKit can send without the workspace cookie.

## Invariants

- The React and native chat footers use the same turn action buttons and localized labels from `turnActions.ts`. A locale change updates the native labels without replacing the focused button or losing an in-progress revert.

- A role can have backend routes without a matching page, test or account. Only explicit page evidence connects that role to a page.
- Project-root previews and fallback requirement diagrams use separate scopes. Browsing the fallback can never queue a login in either scope.
- Manual preview choices supersede queued diagram choices even during the first frame load.
- Blocked cases stay visible so a reviewer can inspect the permission boundary.
- Missing availability in a legacy response permits a unique available account for the same role. An explicit unavailable or unknown binding stays view-only.
- Write controls stay fail-closed: `useStudioReadOnly()` returns `true` unless FDA health status is `'loaded'` and `read_only` is explicitly `false`.
- Single-shot request replay and app-user reads go exclusively through `POST /api/app-studio/preview/proxy-read` with `GET` or `HEAD`, never follow redirects, and forward only explicit `appAuthorization` and allowlisted `appHeaders` without leaking host cookies or tokens.
- Recorded diagnostics in `useAppStudioDiagnosticsStore` never persist bearer tokens, cookies, or request bodies, normalize preview filenames against the active workspace directory before opening the Code drawer, treat Hosted `previewOrigin` URLs as `sameOrigin: true`, and clear previous-project diagnostics at `AppStudioStage` level whenever the active project changes.
- Replaying a request requires explicit confirmation showing the active identity (localized Guest label when unauthenticated), blocks replay while identities are still loading or when recorded query parameters were redacted (`[redacted]`), preserves the selected `actorId` when refreshing replay credentials, never overwrites the original request record, and aborts via `AbortController` on workspace, runtime switch, or unmount.
- `DataBackendPane` opens on `overview` by default and lifts `activeSection` above its keyed content subtree (`${normalizedTarget || '__none__'}::${effectiveSliceId || ''}`), so switching `sliceId` in the same directory keeps the user on the current section while resetting search, table selection, `usersMissingLive`, and `AppUsersView` pagination.
- Hosted Studio keeps `kb`, `env`, and `settings` visible. `EnvSecretsView` keys state by runtime and workspace, locks `protected_env_keys`, omits them from submitted updates, blocks adding protected names client-side, and maps HTTP 403 `protected_env_key` responses directly without hiding the error behind the stage store.
- `AppOverviewView` keeps identity, database, baseline, authorization, configuration, and verification load failures distinct from empty or unconfigured states, offers per-card retries on all async cards, and hides the App Users shortcut when `/api/v1/users/` 404 disabled live users.
- Hosted Studio (`isHostedStudio`) automatically relocates an idle saved session whose merged FDA worktree directory is server-confirmed missing (along with its active descendants in that directory) back to the app project root via `hostedStudioSessionRecovery.ts`, heals a missing persisted `lastDirectory` back to the project root, and directs any fallback missing-folder move button straight to the project root instead of a folder chooser. Non-hosted surfaces keep missing-worktree moves manual.

## Decisions

### Why the first overview can clear an agent wait

A phone can first open the overview while the agent works or after it finishes. A complete, current workflow for the same slice can replace the earlier handoff wait when that exact step is running. A step already marked passed on the first read also needs the quick check to have passed. A failed or interrupted build still needs newer evidence, since a previous quick check can predate that failure.

### Why a confirmed draft clears an earlier rejection

An agent can fix a rejected draft in chat and confirm it without reopening the build stream. The workflow card ignores the old rejection only when a complete workflow for the same slice shows that clarification passed and clarification was the only attempted step in the failed stream. The stream starts with pending placeholders for later stages. Other failures and pending repairs retain their diagnostics. Retry and continue use the same build action, so a failed build offers only retry.

### Why Hosted Studio relocates missing-worktree sessions to the project root

FDA slice merges delete the temporary slice worktree while preserving the conversation in OpenCode. In Hosted Studio (`allowMultiProject: false`, `allowDirectoryControls: false`), the container owns a single app root and exposes no sidebar or folder picker, so leaving a session on a deleted worktree either failed admission into a blank chat pane on fresh loads or locked the composer read-only. Relocating strictly in Hosted Studio after server-confirmed `'missing'` availability preserves full history and keeps the conversation writable while leaving multi-project local surfaces untouched.

### Why a restored preview needs a fresh ticket

The host can issue a single-use ticket while the registry is still checking who owns a port. A second check may temporarily disable the frame and cancel redemption. The browser only gets a cookie after the gateway responds. Treat each return to a live frame as a new navigation, even for the same workspace. Keep the frame blank while it waits for its own ticket. The retry control can request another ticket if the host fails.

### Why defer login until the preview opens

Architecture can be inspected without a running app. Applying an account while browsing diagrams would also bypass the preview frame's storage verification. A role change therefore carries only the account ID to that workspace's next live preview.

### Why isolate `preview/proxy-read` from `/__app_preview/*`

The `/__app_preview/*` proxy serves interactive iframe traffic and may forward mutations or redirects. App management reads and diagnostics replay must remain strictly read-only, stop at 3xx redirects, and keep host session credentials isolated from the target app.

### Why split `EnvSecretsView` from `AppSettingsView`

Splitting `.env` editing from dev-server controls lets Hosted Studio expose `kb`, `env`, and `settings` uniformly while keeping managed keys locked with `protected_env_keys`. `AppSettingsView` keeps a shortcut card pointing to `env` so existing settings workflows stay discoverable.
