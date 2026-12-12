# App-scoped user storage API

**Status:** initial server-mediated storage and consent implementation. The runtime bridge does not call these routes yet. No creator app receives storage capability by default.

## API

All endpoints require a signed-in AppBlox user session and a public, published app. Each operation is scoped to the authenticated user and app ID. Creator tenant ID is resolved server-side from the app row; it is never accepted from the caller.

- `POST /api/apps/{appId}/storage/consent` — explicitly grant `read`, `write`, or both for the fixed `app_storage` purpose. Optional expiry is limited to 365 days.
- `DELETE /api/apps/{appId}/storage/consent?grantId={uuid}` — revoke only the signed-in user's matching storage grant.
- `GET /api/apps/{appId}/storage` — read up to 100 records; optional `?key={recordKey}` reads one record.
- `PUT /api/apps/{appId}/storage` — create or replace one record. Requires write consent.
- `DELETE /api/apps/{appId}/storage?key={recordKey}` — delete one record. Requires write consent.

## Envelope contract

The write endpoint accepts a base64-encoded ciphertext, a 12-byte base64 nonce, algorithm label `AES-256-GCM`, and key version. It stores only that opaque envelope and never decrypts it. It enforces a 64 KiB ciphertext limit and a bounded record key. The API cannot prove that a client actually encrypted the content or that a key was securely generated, stored, or rotated. Do not claim end-to-end encryption or zero-knowledge from this storage format alone.

The encryption/key-management client, authenticated runtime bridge, key rotation/recovery, and encrypted backup design remain separate implementation work. Until those exist, do not expose this endpoint as an app capability or store real sensitive user data in it.

## Authorization and audit

Storage rows have RLS enabled and no direct table privileges for `anon` or `authenticated`. Authenticated SECURITY DEFINER functions derive the actor from `auth.uid()`, verify the app is public and published, require an unexpired non-revoked grant with the exact storage purpose and requested action, and scope every query to that actor and app. Creator membership is not sufficient to read user storage.

Each successful grant, revoke, read, write, and delete writes a privacy audit event in the same database transaction. Audit entries omit record keys, ciphertext, nonce, and plaintext. Revoke takes effect on the next storage operation.

## Security notes

- Mutation routes reject cross-origin requests and require JSON where a body is used.
- API responses use `Cache-Control: no-store`.
- App ID, tenant ID, and user ID are never trusted from the request body.
- The current policy permits storage only for public published apps. Private installs need an explicit installation/entitlement model before support is added.
- The current runtime bridge exposes no storage method. A later bridge integration must independently bind requests to the exact app deployment and current user session, and must not hand the platform session token to creator code.
