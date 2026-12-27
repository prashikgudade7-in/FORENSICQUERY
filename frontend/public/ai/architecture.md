# FORENSICQUERY — Architecture and trust boundaries

## Components
- React + Vite frontend in frontend/.
- Vercel serverless API under frontend/api/.
- Supabase Auth proxy using Secure, HttpOnly, SameSite cookies.
- Supabase PostgreSQL with owner-scoped RLS.
- Database-backed per-user API rate limits.
- Append-only evidence audit events, with administrative mutation caveats.

## Trust boundaries
- Browser: user interface, local file hashing, and presentation.
- Serverless API: validates sessions, same-origin requests, CSRF header, ownership, and rate limits.
- Supabase: authentication and database-level row ownership.
- Public documentation: product information only; no private case data.

## Security principles
Keep Supabase service-role/secret keys server-side. RLS must remain enabled for exposed tables. Require authenticated owner-scoped access to case records. Keep access/refresh tokens in Secure, HttpOnly cookies. Never treat crawler User-Agent strings as identity or authorization. Treat uploaded files as untrusted data and never execute them.

## Integrity caveat
SHA-256 hashing and append-only application events do not create a tamper-proof legal chain of custody. Project administrators may still alter database records. Do not make forensic-grade or legal-admissibility guarantees.
