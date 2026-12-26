# FORENSICQUERY

Evidence-led investigation workspace for organising fictional or authorised case materials.

**Hackathon track:** FOR06 — Ask Questions Across Evidence

## Current implementation

- Supabase Auth with same-origin serverless API routes and HttpOnly session cookies.
- Mandatory AAL2/TOTP checks in the application API and database policies.
- Owner-scoped investigation and evidence CRUD protected by PostgreSQL Row Level Security.
- Private evidence storage with short-lived signed upload and download URLs.
- Server-side file signature and SHA-256 verification (maximum 6 MiB per file).
- Append-only evidence and investigation audit events.
- Authenticated, per-user atomic rate limits for API, MFA, uploads, processing, downloads, search, AI and reports; anonymous sign-in/sign-up rely on Supabase Auth's built-in rate limits.
- Native extraction for UTF-8 TXT, LOG, CSV, JSON, Markdown, XML, HTML and TSV, plus best-effort PDF text and DOCX/XLSX extraction.
- PostgreSQL full-text search over evidence metadata, native extraction and optional OCR text, with indexed-text line locators.
- Source-backed Q&A with evidence IDs and validated indexed-text line citations; optional Vercel AI Gateway generation is disabled by default and falls back to retrieval.
- Rule-based timestamp extraction and potential contradiction candidates.
- Printable workspace reports and JSON exports with a SHA-256 digest recorded in the audit log.

## Important limitations

- Scanned PDFs and JPEG/PNG/WebP images can use optional OCR.space processing after explicit user consent; it remains disabled until `OCR_SPACE_API_KEY` is configured. PDF text extraction is best-effort. ZIP, audio and video content is not currently indexed or transcribed.
- File signature checks are not malware scanning and do not prove a file is safe.
- Q&A always retrieves source excerpts. Optional generative answers require explicit server-side AI Gateway configuration; generated answers are checked for citations to retrieved evidence IDs but can still be wrong and do not establish findings.
- Timeline and contradiction detection are deterministic heuristics. They can miss events and produce false positives. Every candidate requires human review against the original file.
- Evidence events are append-only for normal authenticated application users and linked by a per-owner SHA-256 custody chain. This is tamper-evident, not tamper-proof against project/database administrators.
- Live Supabase integration, two-account BOLA/RLS tests, storage lifecycle tests, backup/restore drills and production penetration testing remain outstanding. The connected project's remote migration baseline is not yet represented in the local migration folder; see `docs/LIVE_STAGING_AUDIT.md`.

## Requirements

- Node.js 26.x
- npm
- A dedicated Supabase project for FORENSICQUERY

## Run locally (Windows PowerShell)

```powershell
cd "$HOME\Downloads\FORENSICQUERY-starter\FORENSICQUERY\frontend"
npm.cmd ci
npx.cmd vercel login
npx.cmd vercel link
npx.cmd vercel env pull .env.local
```

Set `APP_ORIGIN=http://localhost:3000` in the uncommitted `.env.local`, then run the full frontend + serverless API stack:

```powershell
npm.cmd run dev:full
```

This uses Vercel's local runtime so `/api/*` routes are available. `npm.cmd run dev` starts only the Vite frontend and is useful for UI-only work; API-backed workspace features require `dev:full`.

Run the frontend and API unit tests:

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run release:check
```

## Server-side environment

Set these variables in the local serverless environment and Vercel project settings. Never prefix server secrets with `VITE_`.

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `APP_ORIGIN` — exact deployed HTTPS origin

Do not configure a service-role key in the browser or application runtime. Database requests use the authenticated user's access token so that RLS applies to every record operation.

## Database migrations

Migration files are in the repository-root `supabase/migrations/` folder. They include security controls, evidence upload lifecycle, document search, investigation audit, user-scoped rate limits, atomic evidence registration, OCR fields and evidence custody-chain support.

Before applying anything to a real project:
1. Inspect the project's migration history.
2. Compare the applied schema with every migration in timestamp order.
3. Confirm that the project is dedicated to FORENSICQUERY.
4. Back up the database.
5. Apply only unapplied migrations, then run the live RLS and storage tests.

Do not assume that a migration file has been applied because it exists in this repository. In particular, document search and investigation audit require the later migrations that add their columns, functions and tables. Enable TOTP verification in Supabase Auth settings before allowing workspace access.

## Optional source-grounded AI

AI generation is disabled by default. To enable it deliberately, configure these server-side Vercel variables:

- `AI_GATEWAY_ENABLED=true`
- `AI_GATEWAY_MODEL=provider/model` — choose an exact current ID from the public `https://ai-gateway.vercel.sh/v1/models` catalog.
- `AI_GATEWAY_API_KEY` — optional when the Vercel deployment supplies an OIDC token.

Only retrieved excerpts (not original uploaded files) are sent to AI Gateway. Review the provider's data handling terms before enabling this for sensitive evidence. Requests are rate-limited, answers must cite IDs from the retrieved source set, and the application falls back to retrieval-only mode if generation is unavailable. For local OIDC, `vercel env pull` provides `VERCEL_OIDC_TOKEN`; refresh it when its 12-hour lifetime expires. No live AI request or spend test has been performed as part of this code change.

## Vercel deployment preparation

The Vercel project must use `frontend/` as its Root Directory so that Vercel detects `frontend/api/`, `frontend/vercel.json`, and the frontend package manifest together.

Expected build settings:
- Node.js: `26.x`
- Function region: `bom1` (Mumbai)
- Install: `npm ci`
- Build: `npm run build`
- Output: `dist`

Before deploying a preview:
1. Confirm the branch CI workflow, CodeQL and `npm run release:check` pass on Node.js 26.
2. Confirm the dedicated Supabase project's migration history and apply only approved, unapplied migrations.
3. Configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and the exact `APP_ORIGIN` for the preview domain.
4. Configure Supabase Auth redirect URLs and TOTP verification. Production uses the exact `APP_ORIGIN`; Vercel Preview deployments are restricted to their platform-provided `VERCEL_URL` origin.
5. Test `/api/health`, sign-in, session refresh, MFA, two-account ownership isolation, file upload/finalization/download, search, audit and report generation.

Do not point a public production domain at the app until live RLS/BOLA, storage cleanup, recovery and backup tests pass. Deployment has not been performed as part of this branch work.

## Release documentation

See [`docs/PRODUCTION_RELEASE_RUNBOOK.md`](docs/PRODUCTION_RELEASE_RUNBOOK.md) for the migration sequence, Supabase/Vercel configuration, live staging acceptance tests, rollback guidance and explicit release gates.

All API endpoints are dispatched through one Vercel catch-all function (`frontend/api/[...path].js`) to stay within the Vercel Hobby serverless-function limit. Individual handlers live under `frontend/server/routes/`; shared runtime helpers are under `frontend/server/routes/_lib/`.

## API overview

Evidence endpoints include verified upload/finalize/download, native document processing, optional OCR, SHA-256 re-verification, and per-owner custody-chain verification. OCR is disabled until `OCR_SPACE_API_KEY` is configured and requires explicit user consent before a file is sent to OCR.space.


- `/api/auth/*` — sign-in, sign-up, session, sign-out and MFA.
- `/api/investigations` — owner-scoped investigation CRUD.
- `/api/evidence` — evidence metadata and archive operations.
- `/api/evidence/upload-intent`, `finalize`, `download`, `preview-text`, `process`, `ocr`, `verify`, `chain-verify`, `search` — private object lifecycle, extracted-text preview, OCR and integrity checks.
- `/api/ask` — source-retrieval Q&A.
- `/api/analysis/timeline` — timestamped source-line extraction.
- `/api/analysis/contradictions` — potential opposite-status signals for review.
- `/api/audit` — combined evidence and investigation audit history.
- `/api/reports/audit` — report-generation audit events, including optional JSON report digests.
- `/api/health` — API/configuration status only; it does not prove database readiness.

## Evidence principles

- Use fictional or authorised case materials.
- Preserve original files and verify every excerpt against its source.
- Treat automated observations as leads for human review, not findings of guilt or proof of intent.
- A SHA-256 digest supports later integrity comparison but does not, by itself, prove provenance or an unbroken chain of custody.
- Never execute uploaded files.
- Keep secrets server-side and out of logs, screenshots and source control.
