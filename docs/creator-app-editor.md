# Creator app editor

The editor is an authenticated, private-draft workflow for HTML, CSS and JavaScript source.

## Data model
- `app_drafts` stores the current mutable source for a private draft.
- `app_versions` stores immutable numbered snapshots.
- Both tables are protected by RLS and tenant membership checks.
- The version RPC locks the app row, checks owner/admin/developer membership, increments the version and inserts the snapshot atomically.

## API
- `GET /api/creator/apps/:appId/draft`: load a private draft and recent version metadata.
- `PUT /api/creator/apps/:appId/draft`: save mutable source.
- `POST /api/creator/apps/:appId/draft`: create an immutable numbered snapshot.

The editor enforces per-file size limits: HTML 512 KiB, CSS 256 KiB, JavaScript 256 KiB.

## Preview boundary
Preview is mounted only when `NEXT_PUBLIC_APPBLOX_RUNTIME_ORIGIN` is configured. It uses the separately hosted opaque-origin runtime frame and never inserts creator HTML into the trusted platform document. Do not replace this with same-origin `innerHTML`, `srcDoc`, or an unsandboxed iframe.

The existing runtime storage bridge is not yet connected to draft-only preview APIs. Draft preview is therefore for rendering only; storage requests will not be authorized until the published-app and installation/consent flow is completed.

## Remaining work
- Add a production-grade editor (syntax highlighting, diagnostics, accessibility, undo/redo and responsive layout).
- Add autosave with conflict handling and optimistic concurrency.
- Add source validation, dependency policy, build isolation, artifact signing and immutable deployment.
- Mount the runtime on an independently registrable origin and run browser security tests.
- Implement publishing review, rollback and version promotion.
- Run migrations, RLS tests, typecheck, build and independent security review before deployment.
