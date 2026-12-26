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
npm.cmd install
npm.cmd run dev
```

The Vite server binds to `127.0.0.1:5173` and does not expose itself to the local network.

## Safety and evidence principles
- Use fictional or synthetic case materials for the hackathon demo.
- AI responses must cite source documents and excerpts.
- The system must clearly abstain when available evidence is insufficient.
- AI-generated observations are leads for human review, not findings of guilt.
- Uploaded files are data only and must never be executed.
- The current evidence hashing flow reads a selected file in the browser (25 MB maximum) and stores its metadata, extracted text (for TXT/LOG/CSV/JSON), and SHA-256 digest in localStorage; original file bytes are not uploaded or retained. When the user submits an AI investigation, extracted text from up to 12 records is sent to the configured Gemini API through the server-side endpoint.
- A calculated SHA-256 digest supports later comparison but does not, by itself, prove provenance, authenticity, or an unbroken chain of custody.
- Keep API keys on the server; never put secrets in frontend code.

## Planned modules
Dashboard · Investigations · Evidence Vault · AI Investigation · Analysis · Timeline · Reports · Settings

## Backend API foundation

The Vercel serverless API lives in `frontend/api/`:
- `GET /api/health` reports API availability and whether Supabase environment variables are configured.
- `POST /api/investigate` runs a bounded Gemini tool-calling investigation over user-selected extracted evidence text. It exposes `search_evidence`, `compare_evidence`, and `build_timeline` tools, and returns the agent's tool trace with its answer.
- `GET/POST /api/investigations` reads and creates authenticated investigations.
- `GET/POST /api/evidence` reads and registers evidence metadata, including an optional SHA-256 digest.
- API requests validate Supabase access tokens with Supabase Auth and use the caller's token for PostgREST requests. Row Level Security remains the database authorization boundary.

### Backend environment variables

Configure these in the Vercel project settings (server-side environment only):
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `GEMINI_API_KEY` (required for `/api/investigate`; server-side only)

Never add a service-role key to frontend or public environment variables. The API is not fully connected until a dedicated FORENSICQUERY Supabase project is provisioned, the migration in `frontend/supabase/migrations/` is applied, and a frontend authentication flow supplies valid Supabase access tokens.

The database schema uses owner-scoped RLS policies. Evidence audit events have no update/delete policies, but this is not a tamper-proof legal chain of custody: project administrators can still alter database records. File bytes are not yet uploaded to object storage.


### Agentic investigation setup

Set `GEMINI_API_KEY` as a server-side Vercel environment variable. Never prefix it with `VITE_` and never commit it to Git. The investigation endpoint uses Gemini function calling to choose among evidence search, record comparison, and explicit-date timeline tools. It is bounded to 5 tool-call rounds, 12 evidence records, and 5,000 extracted characters per record.

The current AI workflow supports extracted TXT, LOG, CSV and JSON text only. It does not perform PDF OCR or image analysis. Only submit fictional or synthetic training evidence. The agent's output is an investigative lead, not a finding of guilt, attribution, or legal conclusion. Verify every cited source line against the original material.
