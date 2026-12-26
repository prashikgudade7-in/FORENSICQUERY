# FORENSICQUERY security and OCR setup

This document describes the server-side configuration for the OCR, private preview, report, custody-chain and MFA work in this branch.

## Required existing Supabase settings

Keep the existing server-only settings configured in Vercel:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY` (or the existing `SUPABASE_ANON_KEY` fallback)

Do not place Supabase keys or access tokens in Vite client variables.

## OCR setup

1. Create an OCR.space API key from the provider's official API page.
2. Add `OCR_SPACE_API_KEY` as a server-side Vercel environment variable for Preview and Production environments as appropriate.
3. Redeploy the preview deployment.
4. Upload a synthetic scanned PDF or image and use the OCR action from the Evidence Vault.

The integration sends the private file bytes from Supabase Storage to OCR.space's HTTPS OCR endpoint. It uses OCR Engine 2, orientation detection and scaling. The OCR provider supports multi-page PDF parsing; PDF output is labelled with page markers before it is stored. The app retains the original upload and original SHA-256 digest separately from OCR output.

Important privacy boundary: OCR is an external processing step. The UI asks for confirmation before transmitting the file. Do not use confidential, personal, regulated, or real investigation material unless you have authority to share it with the provider and have reviewed its retention and privacy terms. OCR can misread text and is not evidence authentication. Review every result against the original document.

OCR requires an API key and is not available until configured. Provider request limits and accepted file sizes can differ from the app's 25 MB upload limit.

## MFA and AAL2 enforcement

1. Deploy this branch preview with the latest database migration applied.
2. Sign in and open Settings → Multi-factor authentication.
3. Enrol a TOTP authenticator, scan the QR code or use the manual setup key, then verify a current code.
4. Test sign-out and sign-in; the login flow should request a fresh authenticator code.
5. Only after testing a recovery procedure, set `FQ_REQUIRE_MFA=true` as a server-side Vercel environment variable and redeploy.

The database migration adds restrictive RLS policies that require `auth.jwt()->>'aal' = 'aal2'` for investigation/evidence writes and custody-event inserts. This also protects direct Supabase REST calls, not just the app API. Enrol and verify TOTP before attempting writes after the migration. Set `FQ_REQUIRE_MFA=true` as defence in depth so the API rejects lower-assurance requests before reaching Postgres. The setting does not replace account recovery planning.

## Database migration

Apply `supabase/migrations/20261226170000_ocr_chain_of_custody.sql` to the FORENSICQUERY Supabase project before using OCR persistence, chain metadata or chain verification. This migration adds separate OCR text/status fields, creates a per-owner SHA-256-linked event sequence for new custody events, and prevents updates/deletes through the application database role.

Historical events created before this migration are retained but are not retroactively assigned hashes. The verification RPC validates the chained events created after the migration. This application-level chain is not an external timestamping authority: a privileged database administrator can still alter database state. It is not a certified forensic chain-of-custody system.

## Evidence preview and reports

- PDF and image previews use owner-checked, short-lived signed URLs from the private Supabase bucket.
- Other file types use extracted text where available; unsupported binary formats are not rendered as active content.
- Reports can be printed or saved as PDF from the Reports page. They include investigation/evidence metadata, source-line locators, OCR/native extracted text excerpts, timeline entries, review flags and recent custody event hashes.
- Report locators are references to stored content, not proof of authenticity or correctness.

## Remaining operational controls

The code includes account-scoped rate limiting, CSRF/origin checks, private storage, RLS, server-side hashing, CSP/security headers, CI audit/test/build steps and CodeQL/Dependabot configuration. Before production use, still verify:

- Unauthenticated/IP-based edge rate limiting and bot protection.
- Malware scanning/quarantine for uploaded files.
- Cross-account BOLA and CSRF/CSP tests in a deployed browser environment.
- GitHub secret scanning and push protection settings.
- Production cookie, redirect, MFA recovery and deployment environment behavior.
- Whether a separate immutable external audit store or trusted timestamp is required.

Do not treat successful CI or an app-level hash chain as a security certification.
