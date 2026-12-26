# FORENSICQUERY security policy

## Reporting a vulnerability

Do not publish exploitable details in a public issue. Use GitHub's private vulnerability reporting / Security Advisories for this repository. Include the affected commit, endpoint or component, reproduction conditions, and impact. Do not include real investigation files, personal data, credentials, access tokens, or production evidence.

## Implemented controls

- Same-origin serverless API routing with CSRF and Origin checks.
- Supabase Auth sessions stored in HttpOnly cookies; no Supabase access token in browser localStorage.
- Protected API requests require an AAL2 session.
- Supabase publishable key only; no service-role key in browser or application API configuration.
- Authenticated database requests use the user's JWT and owner-scoped RLS.
- Database-backed, per-user API rate limiting with fail-closed behavior.
- Private evidence Storage with owner-scoped object paths and short-lived signed URLs.
- Server-side file signature/MIME validation, 6 MiB upload cap and SHA-256 digest calculation.
- Verified file objects are immutable through normal application operations.
- Server-side text extraction is bounded; PDF and Office extraction is best-effort.
- Optional OCR sends a user-selected PDF/image to OCR.space only after an explicit UI confirmation; 1 MiB limit in this integration.
- Evidence events can use a per-owner SHA-256 hash chain after the root custody migration is applied.
- Vercel CSP and other security headers; source maps disabled for production builds.
- GitHub Actions dependency audit, route syntax checks, test suite and production build; CodeQL and Dependabot configured.

## Important limitations

- A file signature check is not malware scanning, quarantine, or complete parser validation.
- The PDF parser is best-effort and does not support every PDF object/compression feature.
- OCR may misread text. Always compare OCR output with the original.
- The application hash chain is tamper-evident for normal application writes, not a trusted timestamping authority or legally certified forensic chain of custody. A privileged database administrator can alter database state.
- Automated contradiction and timeline outputs are review candidates, not validated findings.
- Live cross-account authorization tests, backup/restore tests, and production-domain acceptance tests remain required before production use.
- The connected Supabase migration history and Vercel runtime configuration must be reconciled using the production runbook before a release.

## Security expectations

- Never commit secrets, API keys, access tokens, service-role keys, production database URLs with credentials, or real evidence.
- Keep OCR and AI provider keys server-side only.
- Use synthetic evidence in development and staging.
- Do not disable RLS, CSRF, AAL2, or Storage owner checks to work around errors.
- Do not describe the application as a certified forensic platform until independent security, legal and forensic validation is complete.
