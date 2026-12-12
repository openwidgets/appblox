# Creator release workflow

This document describes the initial controlled release workflow introduced by migration 0009.

## Lifecycle

1. A creator saves editable source in `app_drafts`.
2. The creator creates an immutable `app_versions` snapshot. Snapshot numbers are allocated above the current published pointer; creating a snapshot does not change the live app.
3. A creator submits the latest snapshot for review. AppBlox records a SHA-256 digest and an append-only submission event.
4. A different workspace owner or admin must approve and publish, or reject with review feedback. The submitter cannot approve their own release.
5. Publishing atomically changes the app status to `published`, visibility to `public`, and current version pointer to the reviewed immutable snapshot.
6. An owner or admin may roll back to an earlier version that was previously published. A reason is required and recorded in release history.

## Enforcement

- App creation is restricted to private draft records.
- Direct changes to `apps.status`, `apps.visibility`, or `apps.version` are rejected unless performed by the narrowly scoped publish or rollback database functions.
- Immutable source snapshots reject update and delete operations; ordinary authenticated clients have read-only access.
- Release review and audit tables are not client-writable. Mutations occur through authenticated SECURITY DEFINER functions.
- Each publication verifies the stored artifact digest against the immutable version source.
- The app launch route continues to expose only the current published version to installed users.

## Runtime gate and remaining work

The publish API fails closed unless `APPBLOX_RUNTIME_ORIGIN` resolves to a valid separate HTTPS runtime origin. The runtime host must separately be configured with the exact `APPBLOX_PARENT_ORIGIN`.

This is a first release-control layer, not a complete app-store review system. It does not yet provide automated malware scanning, dependency analysis, static security review, signed artifacts, external reviewer accounts, scheduled releases, staged rollouts, or a browser-tested production runtime boundary. A workspace with only one owner/admin cannot self-approve its own submission; another owner/admin must be added. Independent security review and production browser testing remain release gates.
