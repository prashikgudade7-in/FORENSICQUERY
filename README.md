# FORENSICQUERY

Evidence-backed investigation intelligence for fictional case materials.

**Hackathon track:** FOR06 — ForensicQuery: Ask Questions Across Evidence

## Current status
React + Vite frontend with investigation management, evidence metadata records, browser-side SHA-256 file hashing, activity history, JSON export, and printable reports. Data remains local to the browser.

## Requirements
- Node.js LTS
- npm
- Git

## Run locally (Windows PowerShell)
```powershell
cd "$HOME\Documents\FORENSICQUERY\frontend"
npm.cmd ci
npm.cmd run dev
```

The Vite server binds to `127.0.0.1:5173` and does not expose itself to the local network.

## Safety and evidence principles
- Use fictional or synthetic case materials for the hackathon demo.
- AI responses must cite source documents and excerpts.
- The system must clearly abstain when available evidence is insufficient.
- AI-generated observations are leads for human review, not findings of guilt.
- Uploaded files are data only and must never be executed.
- The current evidence hashing flow reads a selected file in the browser (25 MB maximum) and stores its metadata and SHA-256 digest in PostgreSQL; file bytes are not uploaded or retained.
- A calculated SHA-256 digest supports later comparison but does not, by itself, prove provenance, authenticity, or an unbroken chain of custody.
- Keep API keys on the server; never put secrets in frontend code.

## Planned modules
Dashboard · Investigations · Evidence Vault · AI Investigation · Analysis · Timeline · Reports · Settings

## Backend API foundation

The Vercel serverless API lives in `frontend/api/`:
- `GET /api/health` reports API availability and whether Supabase environment variables are configured.
- `GET/POST/PATCH/DELETE /api/investigations` reads, creates, updates and deletes owner-scoped investigations.
- `GET/POST/PATCH/DELETE /api/evidence` reads, registers, updates and archives evidence metadata.
- `/api/auth` proxies Supabase Auth and stores sessions in Secure, HttpOnly, SameSite cookies. Browser JavaScript never receives access or refresh tokens.
- Mutating and read API calls require same-origin validation plus a custom CSRF header. Database RLS remains the authorization boundary.
- Authenticated data endpoints use database-backed per-user rate limits.

### Backend environment variables

Configure these in the Vercel project settings (server-side environment only):
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`

Never add a service-role key to frontend or public environment variables. The dedicated FORENSICQUERY Supabase project is provisioned. The production foundation, evidence ownership hardening, and database-backed rate-limit migrations are applied. Investigation and evidence metadata CRUD uses the database; private file-byte upload and signed download are not implemented.

The database schema uses owner-scoped RLS policies, a private evidence bucket, and append-only evidence audit events. Evidence records are archived rather than hard-deleted. This is not a tamper-proof legal chain of custody: project administrators can still alter database records. The current frontend does not yet upload file bytes to object storage.


## Authentication setup

The frontend uses a same-origin Supabase Auth proxy with email/password sign-in, account creation, session restoration, refresh, and sign-out. Access and refresh tokens are held only in Secure, HttpOnly cookies.

1. Create a dedicated Supabase project for FORENSICQUERY. Do not reuse a database belonging to another application.
2. Apply the SQL migration in `frontend/supabase/migrations/` to that project.
3. Set the Vercel server-side variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` to the dedicated project's URL and publishable key. The browser does not need Supabase environment variables.
5. In Supabase Auth URL configuration, allow the local Vite URL and the production FORENSICQUERY domain. Configure email confirmation according to the intended launch policy.

Browser JavaScript cannot read the session cookies. The server validates the session with Supabase Auth and forwards the user's JWT to PostgREST so RLS policies enforce row ownership. Never expose a service-role/secret key, and keep RLS enabled on all exposed tables.

Until the project variables are configured for the deployment, the sign-in screen intentionally remains in setup mode and the workspace is not accessible. Existing browser-local demo data is not automatically migrated into the new database.
