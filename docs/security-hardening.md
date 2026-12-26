# FORENSICQUERY security controls and deployment status

## Implemented in application code

- Supabase Auth is proxied through same-origin Vercel functions. Access and refresh tokens use HttpOnly, SameSite=Lax cookies; production cookies are Secure and use the `__Host-` prefix.
- Mutating API requests require the configured exact origin and a synchronised CSRF cookie/header token. No permissive CORS response headers are emitted.
- Authenticated API routes validate the access token with Supabase Auth and require AAL2. Database operations use the caller's access token; no service-role key or custom JWT signing secret is used.
- TOTP enrollment, challenge and verification are proxied server-side.
- Supabase Auth owns password hashing and credential lifecycle; the application does not store raw passwords or password hashes.
- Investigations, evidence records, evidence events and investigation events use owner-scoped RLS policies. Investigation deletion is blocked while any evidence record remains linked, including archived evidence.
- Evidence storage is private. Uploads use short-lived signed URLs; the server re-reads uploaded bytes, enforces a 6 MiB cap, checks allowlisted signatures/text encodings, and calculates SHA-256 before marking a file verified.
- Verified files can be downloaded through short-lived signed URLs. Verified objects are immutable in the application workflow; replacing a file requires a new evidence record.
- TXT, LOG, CSV, JSON, Markdown, XML, HTML and TSV content can be extracted (up to 50,000 characters per file) and indexed with PostgreSQL full-text search.
- Search and Q&A use owner-scoped database retrieval and return source identifiers, excerpts and hashes. Optional Vercel AI Gateway generation is disabled by default; when explicitly enabled, only retrieved excerpts are sent to the configured model and the output must cite IDs in the retrieved source set.
- Timeline extraction and opposite-status contradiction candidates are deterministic heuristics. They include evidence IDs and line references and are labelled for manual review.
- Evidence and investigation audit events are append-only for normal authenticated users. They are not tamper-proof against database/project administrators.
- Request bodies are size-limited; API errors are generalised; responses use no-store and basic browser security headers; frontend source maps are disabled.
- Authenticated actions use an atomic `auth.uid()`-bound rate-limit RPC with no direct table grants. The older anonymous caller-keyed RPC/table are dropped by the latest migration. Sign-in and sign-up rely on Supabase Auth's provider-side rate limits.
- SQL identifiers and query shapes are fixed in code; user-supplied identifiers are validated and search terms are passed as RPC parameters.

## Configuration required before deployment

Set server-side Vercel environment variables:
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `APP_ORIGIN` — exact HTTPS origin of the deployed application

Production mutating requests require the exact `APP_ORIGIN`. Preview deployments use the exact platform-provided `https://VERCEL_URL` origin; the origin is never inferred from an untrusted request header. Do not configure a service-role key in browser code or the application runtime.

Inspect the actual Supabase migration history before applying migrations. Apply only unapplied migrations in timestamp order and back up the dedicated project first. The later document-search and investigation-audit migrations add columns, functions and tables required by the current APIs. Do not assume that a migration has been applied because its file exists in the repository.

Enable TOTP verification and configure Supabase Auth email confirmation, redirect URLs and password policy. Confirm the cookie domain and exact `APP_ORIGIN` on the production domain.

## Remaining production blockers

- The SQL migrations and current APIs have not been validated end-to-end against the live FORENSICQUERY Supabase project.
- No two-account BOLA/RLS integration test has been run against a real project.
- No malware scanning or quarantine is implemented. Signature validation is not malware detection or complete parser validation.
- PDF extraction, OCR, ZIP inspection, audio/video transcription and semantic embeddings are not implemented.
- Search/Q&A uses lexical full-text retrieval; it does not generate AI conclusions.
- Timeline and contradiction heuristics can produce false positives and false negatives. They must not be treated as findings without human verification.
- Per-user rate limiting does not provide a global per-IP limit for authenticated traffic. Confirm Supabase Auth's anonymous endpoint rate limits and consider Vercel Firewall protection for additional IP-based abuse controls.
- Signed upload/download URL behavior, Storage cleanup, backups/restores, account recovery and production penetration testing require live validation.
- CI status for the latest branch commits has not been confirmed. A Vercel preview was previously rate-limited by the team's daily deployment quota; no production deployment has been made.

## Operational requirements

- Rotate any credentials that were ever committed or shared.
- AI Gateway configuration is opt-in: set `AI_GATEWAY_ENABLED=true`, choose an exact `AI_GATEWAY_MODEL` from the live model catalog, and provide `AI_GATEWAY_API_KEY` or use Vercel OIDC. Only excerpts are sent, but excerpts may still contain sensitive information; review provider data terms and obtain the necessary authorization before enabling. No live model call or credit spend has been performed.
- Enable provider-side authentication protections, monitor audit and storage behavior, and define retention and incident-response policies before public use.
