# FORENSICQUERY — Product overview

FORENSICQUERY is an evidence-backed investigation workspace built around “Ask Questions Across Evidence.” Hackathon demonstrations should use fictional or synthetic case materials.

## Current capabilities documented
- React + Vite frontend.
- Investigation management and evidence metadata records.
- Browser-side SHA-256 hashing of selected files (25 MB maximum).
- Activity history, JSON export, and printable reports.
- Vercel serverless API foundation.
- Owner-scoped investigation and evidence metadata CRUD.
- Supabase Auth proxy using Secure, HttpOnly, SameSite cookies.
- Same-origin validation and custom CSRF header checks.
- Database-backed per-user rate limits.
- Owner-scoped Row Level Security and append-only evidence audit events.
- Evidence records are archived rather than hard-deleted.

## Data-flow clarification
The README describes frontend evidence data as browser-local while also documenting backend metadata CRUD. Verify the live deployment before describing the complete UI-to-database flow as fully integrated. The current hashing flow reads a selected file in the browser and stores metadata/digest; file bytes are not uploaded or retained by that flow.

## Limitations
Private evidence file-byte upload and signed download are not implemented. Database audit events are not a tamper-proof legal chain of custody; project administrators can still alter database records. AI investigation Q&A, contradiction analysis, and timeline analysis are planned or unverified unless the current code proves otherwise. A SHA-256 digest supports later comparison but does not independently establish provenance or authenticity.

## Evidence principles
AI observations are leads for human review, not findings of guilt. Answers should cite source documents and excerpts and abstain when evidence is insufficient. Uploaded files are untrusted data and must never be executed.

## Privacy
Public docs do not expose private investigations, evidence contents, personal data, tokens, environment variables, or credentials. Case records require authentication and owner-scoped authorization. README and current implementation are authoritative.
