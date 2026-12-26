# FORENSICQUERY security baseline

## Implemented in this branch
- Browser auth tokens removed from localStorage. Auth is proxied through same-origin API routes and held in Secure, HttpOnly, SameSite=Lax cookies.
- All API requests require a same-origin Origin check and the `X-FQ-CSRF: 1` header. No cross-origin CORS allowlist is enabled.
- Authenticated investigations requests are limited to 60 per user per minute and evidence requests to 30 per user per minute using a database-backed atomic counter. Supabase Auth retains its platform-side sign-in/sign-up rate limits.
- API data access uses a fixed table allowlist and server-controlled Supabase URL/key. No service-role key is used.
- API errors are sanitized; credentials, request bodies, and tokens must never be logged.
- Vercel security headers include CSP, HSTS, frame denial, nosniff, referrer and permissions policies.
- Production source maps are disabled in Vite.
- Investigation/evidence row access remains owner-scoped by RLS. Evidence update policies also validate linked investigation ownership.
- Supabase Auth handles password hashing and account authentication; application code never stores or hashes passwords.
- GitHub CodeQL and Dependabot configuration added.

## Required deployment configuration
- Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in Vercel for Production, Preview and Development. Never configure a service-role/secret key in the browser or this app's runtime.
- Use HTTPS only. The `__Host-` cookies require Secure, Path=/, and no Domain attribute.
- Configure Supabase Auth site URL and redirect allowlist to the exact production and preview origins in use.
- Enable MFA (TOTP) in Supabase Auth policy/dashboard and add an application MFA enrollment/challenge flow before describing the product as MFA-protected.
- Use a managed edge/WAF rate-limit policy for `/api/auth`, `/api/investigations`, and `/api/evidence`. Supabase Auth's own limits apply to password endpoints; application-wide distributed rate limiting is not implemented by an in-memory counter.
- Enable GitHub secret scanning and push protection in repository settings if available on the repository plan.
- Configure a verified webhook secret and signature validation before adding any webhook endpoint. No webhook endpoint currently exists.
- The current feature only reads a selected local file for browser-side hashing; it does not upload file bytes. The API validates the submitted file metadata against an extension/MIME allowlist and 25 MB cap, but that is not equivalent to validating uploaded bytes. Before enabling uploads, enforce server-side magic-byte inspection, random object names, private bucket paths, malware scanning where practical, and signed download URLs. Never trust client-provided MIME or hash metadata.
- No user-controlled URL is fetched by the current API. If URL import is introduced, use strict host allowlists, block private/link-local/reserved IP ranges, validate redirects and DNS resolution, and enforce outbound network controls to prevent SSRF.
- Supabase Auth hashes passwords. Do not add custom password storage. Configure strong password policy and MFA in Supabase Auth.
- Review dependency audit alerts and update packages via Dependabot; do not use `npm audit fix --force` without reviewing breaking changes.

## Verification still required
- Cross-account tests using two separate test users for every CRUD route and storage object.
- Automated XSS/CSRF/BOLA tests and a production CSP report-only rollout review.
- Distributed rate-limit verification at the edge.
- MFA enrollment, challenge, recovery and enforcement tests.
- File upload/download security tests before implementing storage access.
- Secret scanning, webhook verification (when applicable), and production log review.
