# App installation and AI entitlements

## Authorization model

An authenticated AppBlox identity alone does not authorize app AI use. An end user must have an active installation of the exact app, and the app must be both `published` and `public`. The creator must explicitly enable AI for the app. Creator owner/admin roles configure the app policy; creator owner/admin/developer roles may continue to test their own draft or published apps. End users never receive creator tenant roles.

The database is the final enforcement point. The AI usage reservation RPC rechecks the actor, app visibility/status, active installation, enabled policy, and per-user limits in the same transaction that reserves usage. The privacy audit writer independently checks creator membership or active end-user installation plus enabled AI policy. The route performs early checks for useful HTTP errors, but these are not substitutes for the database checks.

## Creator policy

`app_ai_policies` is disabled by default. A creator owner/admin can configure:
- `enabled`: explicit opt-in to AI features for this app.
- `daily_requests_per_user`: 1–100 requests per user per day (default 10).
- `max_output_tokens`: per-request ceiling (default 1024, max 2048).

Endpoints:
- `GET /api/creator/apps/:appId/ai-policy`: read policy for an owner/admin.
- `PUT /api/creator/apps/:appId/ai-policy`: set `enabled`, `dailyRequestsPerUser`, and `maxOutputTokens`.

The Creator Studio app list now includes an expandable AI access settings panel for owner/admin users. It loads the policy and saves changes through the authenticated policy API.

## Installation lifecycle

- `GET /apps` lists public published apps for signed-in users.
- `POST /api/apps/:appId/install` installs a published public app for the signed-in user.
- `DELETE /api/apps/:appId/install` revokes that user's installation.
- The catalogue shows each user's installation state and supports install/uninstall without granting access to private vault data.
- The `app_installations` table is not directly writable by browser roles. Authenticated users can read only their own installation rows; install/uninstall mutations go through `auth.uid()`-scoped RPCs.
- A revoked installation does not authorize new AI usage reservations.

Installing an app does not grant access to private user-vault data, storage consent, contacts, or other apps. Those remain separate permissions and purpose-bound grants. External AI processing consent is still required on each AI request.

## AI gateway enforcement

End-user AI use is accepted only when all of the following hold:
1. The caller is authenticated.
2. The app is public and published.
3. The caller has an active installation for that app and tenant.
4. The creator has enabled AI for the app.
5. The requested output token limit is within the app policy.
6. The request's external-processing consent and washing checks pass.
7. The usage reservation RPC revalidates entitlement and enforces per-user daily request/output/input limits.

The existing AppBlox-managed payer is the only enabled payer. User/creator BYOK and silent payer switching remain unavailable.

## Tests and remaining validation

- `tests/ai/app-entitlement.test.ts` covers installed-user, non-installed, private/unpublished, disabled-policy, output-ceiling, and creator-draft cases.
- `supabase/tests/0007_app_install_ai_entitlements.test.sql` checks database grants and RLS policy installation.
- `supabase/tests/0007_app_install_ai_entitlements.integration.test.sql` creates disposable users, tenant, and app fixtures inside a transaction; it exercises owner policy configuration, denied outsider updates, public-app installation, private-draft denial, successful AI reservation, daily quota rejection, uninstall, and denial after revocation. It requires a disposable Supabase test project and has not been executed here.
- Run `npm test`, `supabase test db`, typecheck and build after applying migrations in order.
- The authored pgTAP integration scenario still needs execution against a disposable Supabase project. Additional production validation must test concurrent reservations, quota boundary races, app unpublishing after installation, and route-level behavior.

This is an initial entitlement foundation, not a complete billing/subscription system, purchase entitlement, or production security certification. No payment or subscription status is inferred from installation.
