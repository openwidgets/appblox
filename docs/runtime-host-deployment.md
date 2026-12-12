# Deploying the isolated runtime host

**Status:** initial frame-host implementation; no creator app capabilities are enabled. This is not production security certification.

## Separate deployment is mandatory

Deploy the `runtime-host/` directory as a separate static site on a separately registrable HTTPS domain from the authenticated AppBlox platform. Do not deploy it under the platform's origin or as a subdomain sharing its registrable domain. Configure independent DNS, TLS, monitoring, and deployment permissions.

1. Create a separate static-site project with `runtime-host/` as its project root.
2. Edit `runtime-host/config.js` and set `platformOrigin` to the exact HTTPS origin of the AppBlox platform (scheme and host only; no path or trailing slash).
3. In `runtime-host/vercel.json`, replace the frame-ancestors placeholder with that exact platform origin. Do not use a wildcard.
4. Deploy the runtime host and record its exact HTTPS origin.
5. Configure `APPBLOX_RUNTIME_ORIGIN` for the platform deployment and pass it to the platform-side frame component.
6. Verify the response headers from the deployed runtime host. Confirm CSP has the intended exact `frame-ancestors`, `connect-src 'none'`, and no permissive wildcard.
7. Test only with synthetic app content and a non-production account.

The repository intentionally leaves both origins unconfigured until the actual domains are selected. The host refuses to initialize without an exact HTTPS platform origin.

## Bootstrap protocol

The platform component creates a cryptographically random, one-use nonce and a `MessageChannel`. It transfers one port to the runtime host only after the iframe loads and posts to the exact runtime origin. The runtime host verifies the exact platform origin, parent window, app UUID, version, nonce shape, and transferred port. The host then accepts one bounded HTML payload over the private port.

Creator HTML runs in a nested iframe with `sandbox="allow-scripts"` and an opaque origin. Its CSP blocks network connections, forms, base URLs, plugins, and external script sources. It receives no platform cookies, storage, tokens, vault data, or provider credentials.

## Deliberate limitations in this slice

- The platform does not yet have an app artifact/version source to feed this frame component. Do not pass creator HTML from an untrusted client or query parameter.
- The bridge exposes no capabilities. Storage, identity/profile, file, AI, network, and native APIs remain disabled until each has an app-scoped authorization model and tests.
- The host is a static deployment and has no server-side user session or credential access.
- The component is not yet mounted in a published-app route.
- Browser sandboxing does not eliminate browser, build, dependency, or platform vulnerabilities.

## Release gates

Before enabling real creator apps, implement immutable artifact retrieval, app/version publication policy, app-scoped capability grants, revocation, resource quotas, safe build isolation, egress controls, audit, and automated cross-browser security tests. Commission independent penetration testing and privacy review.
