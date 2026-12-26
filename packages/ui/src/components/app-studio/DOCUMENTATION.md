# App Studio roles

## Ownership

FDA supplies role declarations, account bindings and case evidence. Architecture filters the diagram and the case tree together. The preview frame owns the running app's login.

## Invariants

- A role can have backend routes without a matching page, test or account. Only explicit page evidence connects that role to a page.
- Project-root previews and fallback requirement diagrams use separate scopes. Browsing the fallback can never queue a login in either scope.
- Manual preview choices supersede queued diagram choices even during the first frame load.
- Blocked cases stay visible so a reviewer can inspect the permission boundary.
- Missing availability in a legacy response permits a unique available account for the same role. An explicit unavailable or unknown binding stays view-only.

## Decisions

### Why defer login until the preview opens

Architecture can be inspected without a running app. Applying an account while browsing diagrams would also bypass the preview frame's storage verification. A role change therefore carries only the account ID to that workspace's next live preview.
