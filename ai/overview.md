# FORENSICQUERY — Product overview

FORENSICQUERY is an evidence-backed investigation workspace built around “Ask Questions Across Evidence.” The hackathon demonstration should use fictional or synthetic case materials.

## Current capabilities documented
- React + Vite frontend.
- Investigation management and evidence metadata records.
- Browser-side SHA-256 hashing of selected files (25 MB maximum).
- Activity history, JSON export, and printable reports.
- Vercel serverless API foundation.
- Owner-scoped investigation and evidence metadata CRUD.
- Supabase Auth proxy using Secure, HttpOnly, SameSite cookies.
- Same-origin validation and a custom CSRF header for API calls.
- Database-backed per-user rate limits.
- Owner-scoped Row Level Security and append-only evidence audit events.
- Evidence records are archived rather than hard-deleted.

## Current limitations
- The README describes browser-local evidence data as well as backend metadata CRUD; verify the deployed end-to-end integration before claiming a unified data flow.
- File bytes are not uploaded or retained by the current hashing flow.
- Private file-byte upload and signed download are not implemented.
- Audit events are not a tamper-proof legal chain of custody; administrators can still alter database records.
- AI investigation, contradiction analysis, and timeline analysis are planned or unverified unless the current implementation proves otherwise.

## Evidence principles
A SHA-256 digest supports later comparison but does not independently establish provenance, authenticity, or chain of custody. AI observations are leads for human review, not findings of guilt. Answers should cite source documents and excerpts and abstain when evidence is insufficient. Uploaded files are untrusted data and must never be executed.

## Privacy
Public docs do not expose private investigations, evidence contents, personal data, authentication tokens, environment variables, or credentials. Case records require authentication and owner-scoped authorization. README.md and the current implementation are the source of truth.
