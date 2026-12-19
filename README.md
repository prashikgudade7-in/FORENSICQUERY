# FORENSICQUERY

Evidence-backed investigation intelligence for fictional case materials.

**Hackathon track:** FOR06 — ForensicQuery: Ask Questions Across Evidence

## Current status
Frontend foundation (React + Vite) with a responsive investigation dashboard and persistent dark/light theme toggle.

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
- Keep API keys on the server; never put secrets in frontend code.

## Planned modules
Dashboard · Investigations · Evidence Vault · AI Investigation · Analysis · Timeline · Reports · Settings
