# App-scoped user storage and runtime capability bridge

**Status:** initial server-mediated storage and user-approved runtime bridge. The runtime component is not yet mounted in a published-app route. Do not treat this as a production security certification.

## API and scope

All endpoints require a signed-in AppBlox user session and a public, published app. Each operation is scoped to the authenticated user and app ID. Creator tenant ID is resolved server-side from the app row; it is never accepted from the caller.

- `GET /api/apps/{appId}/storage/consent` — list the signed-in user's active storage grants for this app so the user can review and revoke them.
- `POST /api/apps/{appId}/storage/consent` — explicitly grant `read`, `write`, or both for the fixed `app_storage` purpose. Expiry is limited to 365 days; the runtime prompt currently requests 30 days.
- `DELETE /api/apps/{appId}/storage/consent?grantId={uuid}` — revoke only the signed-in user's matching storage grant.
- `GET /api/apps/{appId}/storage?key={recordKey}` — read one record. The endpoint also supports a user-authenticated list request, limited to 100 records.
- `PUT /api/apps/{appId}/storage` — create or replace one record. Requires write consent.
- `DELETE /api/apps/{appId}/storage?key={recordKey}` — delete one record. Requires write consent.

Storage quotas are currently 1,000 records and 10 MiB of encoded ciphertext per user/app pair. Writes serialize the quota check per user/app to prevent concurrent requests bypassing the limit. Individual ciphertext payloads are capped at 64 KiB.

## Runtime bridge protocol

The untrusted nested app frame can request only three operations from its immediate runtime-host parent:

- `get`: read one record by key.
- `put`: write one opaque encrypted envelope.
- `delete`: delete one record by key.

Example request from app code:

```js
const requestId = crypto.randomUUID().replaceAll("-", "_");
window.parent.postMessage({
  type: "APPBLOX_STORAGE_REQUEST",
  requestId,
  operation: "get",
  key: "settings"
}, "*");

window.addEventListener("message", (event) => {
  // The runtime host is the immediate parent. Only accept the response shape
  // and request ID for an operation that this app instance initiated.
  if (event.source !== window.parent) return;
  const message = event.data;
  if (message?.type !== "APPBLOX_STORAGE_RESULT" || message.requestId !== requestId) return;
  if (!message.ok) {
    console.error(message.error);
    return;
  }
  console.log(message.result.records);
});
```

For `put`, send `key`, `ciphertext`, `nonce`, `algorithm: "AES-256-GCM"`, and `keyVersion`. The creator app is responsible for encrypting before calling the bridge; the current platform cannot verify that it did so.

The runtime host validates the exact nested frame source, opaque origin, operation schema, request ID, key format, and message size. It forwards only the allowlisted operation over the one-time private `MessageChannel` bound to app ID, version, and nonce. It never forwards the platform session token or cookies.

The platform component presents a user consent prompt when an action is not yet granted. Approval creates a 30-day app-scoped grant through the authenticated same-origin API. Only then does the platform call the storage API and return the result over the private channel. The platform reloads active grants for the signed-in user when the app frame opens, so the user can revoke previously created grants from the runtime UI as well as grants created in the current session. The database checks the grant again on every read/write/delete; hiding the UI or client state is not relied on for authorization.

## Envelope contract and cryptographic limitations

The write endpoint accepts base64-encoded ciphertext, a 12-byte base64 nonce, algorithm label `AES-256-GCM`, and key version. It stores only that opaque envelope and never decrypts it. The server cannot prove that a client actually encrypted the content or that a key was securely generated, stored, or rotated. Client-side encryption, key generation/storage/rotation/recovery, and encrypted backup remain unimplemented. Do not claim end-to-end encryption or zero-knowledge from this storage format alone.

## Authorization and audit

Storage rows have RLS enabled and no direct table privileges for `anon` or `authenticated`. Authenticated SECURITY DEFINER functions derive the actor from `auth.uid()`, verify the app is public and published, require an unexpired non-revoked grant with the exact storage purpose and requested action, and scope every query to that actor and app. Creator membership is not sufficient to read user storage.

Each successful grant, revoke, read, write, and delete writes a privacy audit event in the same database transaction. Audit entries omit record keys, ciphertext, nonce, and plaintext. Revoke takes effect on the next storage operation.

## Security notes and remaining work

- Mutation routes reject cross-origin requests, require JSON where a body is used, enforce streaming request-size limits, and return `Cache-Control: no-store`.
- App ID, tenant ID, and user ID are never trusted from app messages or request bodies.
- The current policy permits storage only for public published apps. Private installs need an explicit installation/entitlement model before support is added.
- The component has not yet been mounted in a production app route. No browser integration tests, database migration execution, typecheck, or independent security review have been completed.
- Runtime capabilities other than this limited storage bridge remain disabled. No identity, vault, AI, arbitrary network, or native-device API is exposed.
