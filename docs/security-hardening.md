# FORENSICQUERY security controls

## Implemented in the application code
- Supabase Auth is proxied through same-origin Vercel functions. Access and refresh tokens are stored only in Secure (production), HttpOnly, SameSite=Lax cookies; browser JavaScript never reads or stores bearer tokens.
- All mutating API requests require the exact configured app origin and a synchronised CSRF cookie/header token. No permissive CORS response headers are emitted.
- Authentication attempts, MFA actions and authenticated API traffic use a database-backed atomic rate limiter. Requests fail closed if the limiter is unavailable.
- Supabase Auth validates access tokens before database access. Database calls use the user's token; no service-role key or custom JWT signing secret is used.
- Authenticator-app TOTP enrollment, challenge and verification are proxied server-side. API, database RLS and storage policies require an AAL2 session.
- Supabase Auth handles password credential hashing and lifecycle. This application does not store password hashes or raw passwords.
- RLS is enabled and owner-scoped policies restrict investigations, evidence and audit events. Evidence updates also verify ownership of the linked investigation.
- Evidence metadata validation enforces a filename without path components, SHA-256 format, size limit, MIME/extension allowlist and evidence type allowlist.
- The evidence bucket is private, has a 50 MiB cap and accepts only configured MIME types. Storage policies require the object to map to an existing evidence record owned by the caller and require AAL2.
- API errors are generic; sensitive tokens, passwords and request bodies are not logged.
- Content Security Policy, anti-framing, MIME sniffing, referrer and permissions headers are configured. Vite source maps are disabled.
- SQL filters use validated UUIDs and fixed table names; request values are not interpolated as arbitrary SQL.
- The unused vulnerable React Router dependency was removed after CI's npm audit identified high-severity advisories. CI now runs npm audit and Dependabot checks.

## Configuration required before deployment
Set server-side Vercel environment variables:
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY` (never a service-role key)
- `APP_ORIGIN` (exact HTTPS origin of the deployed app)

Apply migrations in timestamp order, including `20261226000300_security_controls.sql`. The rate limiter intentionally blocks sign-in if its database function is missing or unavailable. MFA is mandatory after applying this migration; enable TOTP verification in Supabase Auth settings before inviting users.

## Controls that are not yet production-complete
- File bytes are not currently uploaded by the UI/API. Current validation protects metadata and the private bucket's policy/configuration; actual upload processing still needs server-verified file signatures, malware scanning/quarantine, and safe download handling.
- No webhook receiver exists; signature verification is therefore not applicable until a webhook is introduced.
- No user-controlled URL fetcher exists; SSRF surface is currently absent. Any future URL import must use strict destination allowlists, DNS/IP checks and redirect blocking.
- SQL migration application, live RLS/BOLA tests with two separate accounts, file-storage tests, backup/restore drills and production penetration testing must be completed against the real Supabase project.

## Operational requirements
- Rotate any credentials that were ever committed or shared. Do not add JWT signing secrets or service-role keys to source control, browser variables, logs or screenshots.
- Replace any demo/default credentials before enabling public access.
- Enable Supabase Auth email verification, configure password policy and provider-side authentication protections, and restrict database/network access in the provider dashboard.
