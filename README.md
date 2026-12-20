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
- The current evidence hashing flow reads a selected file in the browser (25 MB maximum) and stores only its metadata and SHA-256 digest in localStorage; file bytes are not uploaded or retained.
- A calculated SHA-256 digest supports later comparison but does not, by itself, prove provenance, authenticity, or an unbroken chain of custody.
- Keep API keys on the server; never put secrets in frontend code.

## Planned modules
Dashboard · Investigations · Evidence Vault · AI Investigation · Analysis · Timeline · Reports · Settings
