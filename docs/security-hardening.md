# FORENSICQUERY security controls

## Implemented in the application code
- Supabase Auth is proxied through same-origin Vercel functions. Access and refresh tokens are stored only in Secure (production), HttpOnly, SameSite=Lax cookies; browser JavaScript does not read them.
- Mutating API requests require an exact configured `APP_ORIGIN` and a synchronised CSRF cookie/header token.
- Authentication attempts and authenticated API traffic use a database-backed, atomic rate-limit function. If the limiter is unavailable, requests fail closed.
- API access tokens are validated by Supabase Auth before database access. Database calls use the user's token, not a service-role key.
- RLS is enabled and owner-scoped policies restrict investigations, evidence and audit events. Evidence updates also verify ownership of the linked investigation.
- Evidence metadata validation enforces a filename without path components, SHA-256 format, size limit, MIME/extension allowlist and evidence type allowlist.
- The evidence bucket is private, has a 50 MiB cap and accepts only configured MIME types. Storage policies require the object to map to an existing evidence record owned by the caller.
- API errors are generic; sensitive tokens, passwords and request bodies are not logged.
- Content Security Policy, anti-framing, MIME sniffing, referrer and permissions headers are configured. Vite source maps are disabled.
- SQL filters use validated UUIDs and fixed table names; request values are not interpolated as arbitrary SQL.

## Configuration required before deployment
Set server-side Vercel environment variables:
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY` (never a service-role key)
- `APP_ORIGIN` (exact HTTPS origin of the deployed app)
- `REQUIRE_MFA=true` only after enabling and enrolling Supabase Authenticator/TOTP MFA.

Apply migrations in timestamp order, including `20261226000300_security_controls.sql`. The rate limiter intentionally blocks sign-in if its database function is missing or unavailable.

## Controls that are not yet production-complete
- File bytes are not currently uploaded by the UI/API. Current validation protects metadata only; actual upload processing needs server-verified file signatures, malware scanning/quarantine, and safe download handling.
- MFA enforcement is available as a server-side AAL2 gate when `REQUIRE_MFA=true`; user enrollment and challenge UI plus Supabase project-level MFA settings still need completion before enabling it.
- No webhook receiver exists; signature verification is therefore not applicable until a webhook is introduced.
- No user-controlled URL fetcher exists; SSRF surface is currently absent. Any future URL import must use strict destination allowlists, DNS/IP checks and redirect blocking.
- Passwords are submitted only to Supabase Auth; this application does not store password hashes. Supabase Auth is responsible for password hashing and credential lifecycle.
- SQL migration application, live RLS/BOLA tests with two separate accounts, file-storage tests, backup/restore drills and production penetration testing must be completed against the real Supabase project.

## Operational requirements
- Rotate any credentials that were ever committed or shared. Do not add JWT signing secrets or service-role keys to source control, browser variables, logs or screenshots.
- Change any demo/default credentials before enabling public access.
- Enable Supabase Auth MFA and email verification, configure password policy and auth rate limits, and restrict database/network access in the provider dashboard.
