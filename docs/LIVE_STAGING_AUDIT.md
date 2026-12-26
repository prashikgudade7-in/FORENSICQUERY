# FORENSICQUERY live staging audit

**Inspection date:** 2026-12-26  
**Method:** Read-only inspection of the connected Supabase project and Vercel deployments/environment inventory. After the audit, the non-secret Vercel Production `APP_ORIGIN` setting was configured to the project's existing verified default domain. No database migrations, production deployment, domain cutover, or billing changes were performed.

## Supabase project

The connected dedicated project is named `FORENSICQUERY`, is active/healthy, and is hosted in `ap-south-1`.

### Migration history observed

The project reports two applied migrations:

- `20261226122249` — `forensicquery_production_foundation`
- `20261226131623` — `persist_evidence_text_extracts`

The repository now contains the later root-level migration files, but the exact `20261226122249` baseline file is still missing. The local and remote migration histories therefore remain unreconciled. Do not blindly run a migration push or assume repository migration state is synchronized.

### Current schema gaps

The live public schema currently contains only:

- `investigations`
- `evidence_records`
- `evidence_events`

The following application dependencies were not present at inspection time:

- `investigation_events` table.
- `user_rate_limits` table.
- `public.search_evidence(text, integer)` RPC.
- `public.consume_user_rate_limit(text)` RPC.
- Evidence processing lifecycle columns: `upload_status`, `processing_status`, `processed_at`, `processing_error`, and `file_verified_at`.
- Full-text `search_vector` column/index.
- Investigation audit schema and report audit event vocabulary.

The live `evidence_events.actor_id` column was nullable, while current application policy expects actor attribution to be mandatory.

RLS is enabled on the three existing public tables, but the inspected policy set did not include the current AAL2 restrictive policies. The tables did not have FORCE ROW LEVEL SECURITY enabled.

### Storage gaps

The `forensic-evidence` bucket is private, but its live settings were:

- File size limit: 50 MiB (application limit: 6 MiB).
- Allowed MIME types: unset.
- Existing policies: owner-scoped read and upload.
- Missing at inspection time: the current delete policy, exact registered-object-path checks, archived-object read denial, and AAL2 restrictive storage policy.

### Runtime impact

The current backend calls `consume_user_rate_limit` during authentication and uses `search_evidence`, processing columns, and investigation audit tables. Because those dependencies were absent, the current app cannot pass live API smoke tests against this database yet, even though repository CI passes.

### Advisor snapshot

A fresh Supabase advisor check on 2026-12-26 reported no security lints and no critical issues. The performance advisor reported one unindexed foreign key on `evidence_events.actor_id`; the feature branch now adds `evidence_events_actor_id_idx` in the custody migration. Five existing indexes were marked unused, which is expected on an empty/low-traffic project; retain them until workload data supports a safe index review.

### Safe next step

Prepare a forward-only schema reconciliation migration based on the actual live schema and compare it against every existing policy, constraint, function and index. Back up the project first. Apply changes only after reviewing the migration plan and confirming the target database. Do not reset the project or overwrite its migration history.

## Vercel project

The connected project is `forensicquery-frontend` under the Hobby team.

### Observed configuration

- Framework: Vite.
- Project Node setting: 22.x; the repository declares Node 26.x, which Vercel selected from the package engine declaration during the inspected build.
- Existing project default function region: `iad1`.
- Supabase project region: `ap-south-1`. The feature branch now sets `regions: ["bom1"]` in `frontend/vercel.json`, aligning the next deployment's serverless function with Mumbai. The existing Production deployment remains on its earlier region until redeployed.
- Environment variable names included `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.
- `APP_ORIGIN` was initially absent and has since been configured for Production as `https://forensicquery-frontend.vercel.app`. Preview requests use Vercel's deployment-specific `VERCEL_URL`; development uses the local origin.
- Legacy `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` entries were also present; the current application uses server-side Supabase variables and should not need those browser-build variables.
- Preview SSO protection is enabled.

No environment variable values were read or recorded.

### Current schema dependency verification (read-only)

The connected project migration history currently contains only:
- `20261226122249 forensicquery_production_foundation`
- `20261226131623 persist_evidence_text_extracts`

Catalog checks confirmed:
- `evidence_records.storage_path` and `evidence_records.extracted_text` exist.
- `evidence_records.upload_status`, `file_verified_at`, `processing_status`, `ocr_text` and `ocr_status` are absent.
- `evidence_events.actor_id` exists, but chain sequence/hash columns are absent.
- `public.investigation_events` and `public.user_rate_limits` do not exist.
- `public.search_evidence(text, integer)`, `public.consume_user_rate_limit(text)`, `public.verify_evidence_event_chain()` and `public.register_evidence_with_event(...)` are absent.

Supabase security and performance advisors returned no warning-level issues in the latest read-only check. That does not establish application readiness: the required API schema/RPC dependencies above are still missing.

The local root migration directory now contains migrations `20261226000300` through `20261226000900`, plus `20261226131623`, `20261226165000` and `20261226170000`. The exact remote baseline `20261226122249` is not checked into the repository. Reconcile that baseline before applying the older missing local versions; do not use a database reset or run an unreviewed push against the populated project.

### Deployment blocker found and addressed in repository

The latest inspected Vercel deployment failed with:

`exceeded_serverless_functions_per_deployment`

Vercel reported the Hobby limit of 12 Serverless Functions per deployment. The previous repository exposed 18 API route files.

The feature branch now consolidates those endpoints behind one catch-all Vercel function at `frontend/api/[...path].js`. Route handlers and their helper modules are stored outside the Vercel `api` function directory. The latest verified GitHub Actions run for feature commit `fa32242ea1ef5ca312de0394763a9dbccb8a2cf8` passed **109 tests, 0 failures**, dependency audit, API syntax checks and the production frontend build. CodeQL also passed for that feature tree.

### Preview deployment status

Vercel has a **READY** protected Preview deployment for an earlier branch commit (`3698eb597a82915c423f59cfee7adbc8f92734d0`). Its Vite production build completed successfully on Node 26, confirming that the consolidated single-function architecture passes Vercel's build pipeline and no longer hits the earlier 12-function limit. This preview predates the latest OCR, audit and migration changes and is not a validation of the current branch head. Preview SSO protection is enabled, so an authenticated browser/API smoke test remains outstanding.

The current feature branch head has no Vercel Preview deployment yet. The latest READY Production deployment is still from the older `main` commit `efae548f53f14dcd6d94e462661004657d7e3721`; its alias is `forensicquery-frontend.vercel.app`. Earlier manual preview deployment attempts were blocked by the free deployment API quota (more than 100 deployments; retry window reported as 24 hours). After the quota resets, deploy the current branch head to a protected Preview using the connected Git integration or Vercel dashboard; do not change billing settings automatically. The existing Production deployment is not the current feature branch.

## Release blockers

1. Reconcile the live Supabase schema and security policies with the application code.
2. `APP_ORIGIN` is now configured for the existing Vercel Production domain; verify it again when a custom production domain is selected.
3. Confirm TOTP MFA is enabled and verify AAL2 with real test accounts.
4. Confirm the new `bom1` region setting in a fresh Vercel Preview; the current READY preview predates this configuration.
5. Deploy the consolidated API to a protected preview after Vercel's deployment quota permits.
6. Run two-account RLS/BOLA, upload/download, archive, search, audit and MFA tests against staging.
7. Verify backup and restore before production cutover.
8. Configure the optional OCR provider key if scanned-document OCR is required; decide on malware scanning/quarantine and independent forensic validation before real case data is used.

This report is an operational snapshot, not a security certification. Re-run the checks before release because project settings and schema may change.
