# FORENSICQUERY security and OCR setup

## Supabase Auth and MFA

The API requires a Supabase access token with `aal2`. Configure TOTP MFA in Supabase Auth before testing protected workspace actions.

1. Confirm TOTP MFA is enabled in the Supabase Auth provider settings.
2. Enrol a synthetic test account in the application's MFA flow.
3. Verify a current authenticator code.
4. Sign out and sign back in; confirm the app challenges for MFA.
5. Verify AAL1 requests are rejected by the API and by restrictive database policies.
6. Test account recovery and session revocation before production.
7. Configure and verify Supabase Auth's built-in rate limits for password sign-in, sign-up, refresh-token and MFA verification endpoints. The application returns provider throttling as HTTP 429; per-user database rate limits additionally protect authenticated workspace APIs.

The app always requires AAL2 for protected routes; there is no `FQ_REQUIRE_MFA` bypass flag.

## OCR setup

1. Create an OCR.space API key using the provider's official account portal.
2. Add `OCR_SPACE_API_KEY` as a server-side Vercel environment variable. Never use a `VITE_*` prefix.
3. Deploy a protected preview after the database OCR migration is applied.
4. Use a synthetic PDF or image no larger than 1 MiB to test the OCR action.

The UI asks for confirmation before sending a selected private file to OCR.space. The API independently enforces ownership, verified upload state, supported MIME type and a 1 MiB byte limit. It uses OCR Engine 2 with orientation detection and scaling. OCR text is stored separately from native extraction and the original file hash.

OCR is an external processing step. Do not send confidential, personal, regulated or real investigation material unless you have authority to share it with the provider and have reviewed its current retention and privacy terms. OCR may misread text; compare every result against the original document.

OCR is optional. Without `OCR_SPACE_API_KEY`, the UI disables the OCR action and the original file remains stored and downloadable.

## Native document extraction

The current server-side extractor supports TXT, LOG, CSV, JSON, Markdown, XML, HTML, TSV, best-effort PDF text, DOCX and XLSX. Scanned PDFs and image-only documents require OCR. ZIP, audio and video files can be stored but are not indexed for text search.

All uploaded files are capped at 6 MiB. DOCX/XLSX parsing is bounded by archive entry and expanded-output limits. This is not a malware scanner or a complete format validator.

## Evidence integrity and custody chain

- SHA-256 is calculated server-side during upload finalization.
- The verified file path and digest are immutable through normal application updates.
- Re-verification downloads the private object and compares the actual digest with the stored digest.
- The root migration `supabase/migrations/20261226170000_ocr_chain_of_custody.sql` adds OCR columns and a per-owner hash-linked append-only evidence-event sequence.
- The chain verification endpoint checks the chained events for the authenticated owner. Historical events created before the migration are not retroactively chained.

The hash chain is tamper-evident for ordinary application writes. It is not an external trusted timestamp, legal certification or protection against a privileged database administrator.

## Private previews and reports

PDF, image, audio, video and text previews use a short-lived signed URL after an owner-scoped API check. The UI records a viewed/exported audit event when a preview or download URL is issued. Reports include evidence metadata, source locators, timeline and contradiction candidates, and available custody hashes.

Reports and automated analysis are aids for review. They do not authenticate source material or establish forensic conclusions.

## Remaining release checks

- Two-account BOLA tests against live staging.
- MFA enrollment, challenge, recovery and AAL2 tests against Supabase.
- Private Storage upload, finalize, preview, download, reassignment and archive tests.
- OCR provider privacy review and real test with synthetic files.
- Malware scanning/quarantine decision.
- Backup/restore verification.
- Audit-chain verification and independent review of whether external immutable storage or trusted timestamping is required.
- Production cookie/origin/CSP review and deployed browser/mobile tests.

Do not use successful CI or a hash chain as a substitute for independent security and forensic validation.
