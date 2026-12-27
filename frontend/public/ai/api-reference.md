# FORENSICQUERY — API and integration notes

The repository README documents these Vercel API surfaces:
- GET /api/health — API availability and environment-configuration status.
- GET /api/investigations — list the authenticated user's investigations.
- POST /api/investigations — create an owner-scoped investigation.
- PATCH /api/investigations — update an owner-scoped investigation.
- DELETE /api/investigations — delete an owner-scoped investigation.
- GET /api/evidence — read owner-scoped evidence metadata.
- POST /api/evidence — register evidence metadata.
- PATCH /api/evidence — update evidence metadata.
- DELETE /api/evidence — archive an evidence record.
- /api/auth — Supabase Auth proxy and session lifecycle.

Mutating and read API calls require same-origin validation and a custom CSRF header. Authenticated data endpoints use database-backed per-user rate limits. Exact payload schemas must be taken from the current route implementation, not inferred from this overview.

Private evidence file-byte upload and signed download are not implemented. No anonymous public case-data API or public MCP server is advertised.

Any future agent interface must require explicit user authorization, narrow per-investigation scopes, audit logging, and server-side owner checks. Public docs and crawler identity never grant access to case records.
