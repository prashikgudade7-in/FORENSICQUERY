# FORENSICQUERY production release runbook

This repository is the application source. A successful CI run is not a production release: a dedicated Supabase project, Vercel project, environment configuration, domain, and live acceptance tests are still required.

## 1. Release architecture

- Frontend: React 18 + Vite 6, served by Vercel.
- API: Vercel serverless functions under `frontend/api`.
- Database and authentication: dedicated Supabase project.
- Evidence storage: private Supabase Storage bucket `forensic-evidence`.
- Authentication: email/password plus TOTP MFA; protected workspace routes require AAL2.
- AI: disabled by default. Optional Vercel AI Gateway receives retrieved text excerpts only.

Never use a Supabase service-role key in browser code or expose it through a `VITE_*` variable. The application currently uses the publishable/anon key and the authenticated user's session for database and storage operations.

## 2. Required release environment

Create a new, dedicated Supabase project for FORENSICQUERY. Do not reuse a database that contains unrelated applications or real case records.

Configure these Vercel environment variables for **Production**, **Preview**, and **Development** only where appropriate:

| Variable | Required | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | Yes | HTTPS project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Yes | Supabase publishable key (or legacy anon key supported by API) |
| `APP_ORIGIN` | Yes for Production/local | Exact deployed origin, e.g. `https://your-domain.example`; no trailing slash. Preview deployments may use Vercel's trusted `VERCEL_URL` fallback when `APP_ORIGIN` is not set. |
| `AI_GATEWAY_ENABLED` | No | Keep `false` until AI privacy, budget and provider settings are approved |
| `AI_GATEWAY_MODEL` | No | Provider/model identifier |
| `AI_GATEWAY_API_KEY` | No | Server-side only; never expose to the browser |
| `OCR_SPACE_API_KEY` | No | Required only for OCR; server-side only. OCR transmits selected files to OCR.space and is limited to 1 MiB per file in this integration |

Do not commit actual credentials, tokens, database passwords, or user data.

## 3. Database migration sequence

The canonical Supabase CLI migration directory is repository-root `supabase/migrations/` (not `frontend/supabase/migrations/`). The latter legacy copies were removed so the CLI has one source of truth.

The repository currently contains these migrations in timestamp order:

1. `20261226000300_security_controls.sql`
2. `20261226000400_evidence_object_lifecycle.sql`
3. `20261226000500_document_search.sql`
4. `20261226000600_investigation_audit.sql`
5. `20261226000700_audit_event_types.sql`
6. `20261226000800_report_audit.sql`
7. `20261226000900_user_scoped_rate_limits.sql`
8. `20261226131623_persist_evidence_text_extracts.sql`
9. `20261226165000_atomic_evidence_registration.sql`
10. `20261226170000_ocr_chain_of_custody.sql`

**Live migration-history blocker:** the connected Supabase project reports an applied migration `20261226122249 forensicquery_production_foundation`, but the exact matching migration file is not present in the repository. The pending local migrations `20261226000300`–`20261226000900` also predate that remote version even though they depend on its tables.

Recover the applied baseline without changing the remote database:
1. Initialize the repository's Supabase CLI configuration with `supabase init` if `supabase/config.jsonc` is absent.
2. Authenticate and link the CLI to project `cjanftoyzolnhpozipgt`.
3. Run `supabase migration fetch --remote` to fetch the already-applied migration files from the remote history table. Inspect the recovered `20261226122249` and the existing `20261226131623` files against the repository; do not overwrite local files without reviewing the diff.
4. Create replacement files for the un-applied security/lifecycle/search/audit/rate-limit migrations using `supabase migration new <name>`, so their generated timestamps are after `20261226131623`. Move each original SQL body into its corresponding newly generated file, preserve dependency order, then remove the old un-applied timestamped files.
5. Run `supabase migration list --remote` and inspect the local/remote diff. Do not run `supabase db push` until the sequence is correct and a recoverable backup is confirmed.

The official `supabase migration fetch` command retrieves migration files from the history table; unlike `supabase pull`/ `db pull`, it does not run a schema diff or update the remote migration history. Use the CLI's migration repair workflow only if the final list shows a genuine history mismatch. The current project already has real tables and evidence data; never reset it to make migration history appear clean.

The live project was inspected read-only on 2026-12-26. The missing schema dependencies and storage-policy gaps are listed in `docs/LIVE_STAGING_AUDIT.md`. Apply the missing security, lifecycle, search, audit, rate-limit and OCR migrations to staging only after migration-history reconciliation, backup and review.

Before applying migrations to a non-empty database:
- Take a recoverable backup and verify restore access.
- Inspect Supabase migration history and reconcile the remote-only baseline migration.
- Confirm there are no unrelated tables, policies, buckets, or data to overwrite.
- Review each SQL migration in the PR diff.
- Run the migrations in a staging project first.
- Run Supabase security/performance advisors and verify RLS, grants, Storage policies, functions and indexes after applying.

## 4. Supabase Auth and Storage configuration

In Supabase Auth:
- Set the production Site URL to the exact application origin.
- Add the production origin and approved preview origins to redirect URL allowlists.
- Configure email confirmation and password policies.
- Enable TOTP MFA in the Auth provider settings.
- Test enrollment, verification, challenge, session refresh, sign-out and recovery with real test accounts.
- Confirm the application receives an AAL2 access token after MFA verification.

In Supabase Storage:
- Confirm `forensic-evidence` exists and is private.
- Confirm the bucket size limit is 6 MiB after migrations.
- Confirm only the intended evidence MIME types are accepted.
- Confirm object policies enforce owner scope and AAL2.
- Test upload, finalize, download, archive cleanup and evidence reassignment.

Do not place real sensitive evidence in staging. Use synthetic test files.

## 5. Vercel project configuration

Set the Vercel project Root Directory to `frontend`.

- Install command: `npm ci`
- Build command: `npm run build`
- Output directory: `dist`
- Node.js: 26.x (matches `frontend/.nvmrc` and `package.json`)
- Function region: `bom1` (Mumbai), configured in `frontend/vercel.json` to align with the Supabase project region
- Ensure API routes under `frontend/api` are deployed as serverless functions.
- Attach the production domain only after staging acceptance tests pass.
- Keep deployment protection enabled for preview environments containing test data.

## 6. Local validation on Windows

From the `frontend` directory:

```powershell
npm.cmd ci
npm.cmd audit --audit-level=high
npm.cmd test
npm.cmd run build
npm.cmd run release:check
```

The GitHub Actions workflow performs dependency audit, serverless API syntax checks, API tests, production build and static release preflight. The preflight checks required routes/migrations, one Vercel catch-all function, security headers, no browser-exposed service-role credential, disabled source maps and release documentation. It deliberately reports live Supabase migration/configuration gaps as release gates rather than pretending to verify them. A green CI run validates code in GitHub's runner; it does not validate external Supabase or Vercel configuration.

## 7. Live staging acceptance tests

Use at least two separate test accounts (Account A and Account B).

### Authentication
- Sign up, email confirmation, sign in and sign out.
- Enroll and verify TOTP MFA.
- Confirm AAL1 sessions cannot access protected data.
- Confirm AAL2 session works.
- Refresh and revoke sessions.
- Verify cookies are HttpOnly, Secure in production, SameSite=Lax and host-only.

### Authorization and isolation
- Account A cannot read, update, archive, process, download or search Account B's investigation/evidence.
- Account A cannot attach evidence to Account B's investigation.
- Direct REST and Storage API calls cannot bypass RLS.
- Anonymous and unauthenticated access is denied.
- Rate limits reject repeated requests and fail closed if the limiter is unavailable.

### Evidence lifecycle
- Upload valid sample files for every supported type.
- Reject mismatched extension/MIME/signature and oversized files.
- Confirm the server-calculated SHA-256 matches an independent local digest.
- Verify uploaded evidence is immutable and private.
- Test evidence reassignment between investigations; processing and downloads must continue to work.
- Archive evidence and verify the signed download route denies it.
- Confirm storage cleanup succeeds or is surfaced as pending for operator action.

### Processing and analysis
- Process TXT, LOG, CSV, JSON, Markdown, XML, HTML, TSV, PDF, DOCX and XLSX. PDF extraction is best-effort; scanned PDFs and supported images require the optional OCR path.
- Reject unsupported image/audio/video/ZIP native processing with an explicit message; offer OCR only for verified PDF/JPEG/PNG/WebP files within the 1 MiB provider cap and after explicit user consent.
- Verify source IDs and extracted-text line locators against the original file. A line locator refers to the extracted text stream, not necessarily the original PDF page or a certified document line number.
- Verify Q&A cites only returned evidence IDs and falls back safely if AI is disabled or unavailable.
- Verify timeline and contradiction results are labelled as candidates requiring manual review.

### Audit and reporting
- Confirm upload, verification, processing, view, export, archive and investigation lifecycle events.
- Verify audit queries are owner-scoped.
- Confirm report exports contain source identifiers and limitations.
- For JSON exports, verify `report_sha256` against the exported payload (excluding the `report_sha256` field); confirm the same digest appears in the report-generation audit event.
- Do not represent the current audit log as tamper-proof or as a legally certified chain of custody.

## 8. Current product limitations that block a full forensic production claim

- OCR integration is implemented through optional OCR.space for verified PDF/JPEG/PNG/WebP files up to 1 MiB, but the provider key, provider privacy review, live migration and deployed end-to-end test remain outstanding.
- Native PDF text extraction is best-effort and does not support every PDF object stream, encryption or compression variant; scanned PDFs require OCR.
- Malware scanning and quarantine are not implemented.
- Large/resumable uploads are not implemented; the cap is 6 MiB.
- Current contradiction analysis is heuristic and produces candidates, not validated findings.
- Timeline extraction recognizes a limited set of timestamp formats.
- AI answers are not independently verified and must be checked against original evidence.
- A per-owner SHA-256 event chain and immutable evidence-event trigger are implemented in code/migration, but are not active in the connected project until the root custody migration is applied and verified. Even then, this is not a tamper-proof forensic ledger or trusted timestamp.
- Live Supabase end-to-end, two-account BOLA, backup/restore, and production-domain tests have not been completed.

Do not market the product as a certified forensic platform, evidentiary authority, or legally validated chain-of-custody system until those gaps are addressed and independently reviewed.

## 9. Release gates

A release is eligible for production only after all of these are true:

- [ ] Staging migrations applied and verified.
- [ ] Supabase Auth and TOTP configuration verified.
- [ ] Two-account authorization tests pass against live staging.
- [ ] Evidence lifecycle and Storage policies pass live tests.
- [ ] Backups and restore procedure are verified.
- [ ] CI passes on the exact release commit.
- [ ] Vercel staging build and serverless routes pass smoke tests.
- [ ] Accessibility, browser and mobile checks pass.
- [ ] Privacy policy, terms, retention and incident-response procedures are approved.
- [ ] OCR/parser, malware-scanning and audit-integrity product decisions are resolved.
- [ ] Production owner explicitly approves migration, deployment and domain cutover.

## 10. Rollback

- Keep the previous Vercel deployment available for instant rollback.
- Do not use destructive schema rollback against evidence data.
- Prefer forward-only corrective migrations.
- Before any database migration, retain a verified backup and record the migration version.
- If a release exposes data across accounts, disable the affected API route or deployment immediately, preserve logs, rotate affected credentials and investigate before restoring service.
