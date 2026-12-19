# Architecture Notes

## Frontend
- React + Vite, served locally on `127.0.0.1:5173`.
- UI is a browser application, not an executable or background service.
- Dark and light themes use CSS variables and persist in localStorage.

## Planned backend
- Node.js + Express modular monolith.
- Supabase PostgreSQL with pgvector for evidence retrieval.
- Gemini API called from the backend only.
- PDF text extraction and chunking performed in a controlled processing service.

## Evidence workflow
1. Validate file size and actual file content.
2. Store uploaded files as data; never execute them.
3. Extract text and preserve document/page metadata.
4. Chunk and index content for retrieval.
5. Retrieve supporting passages for each question.
6. Generate an answer only from retrieved evidence.
7. Return document/page citations and exact excerpts.
8. Abstain when the evidence is insufficient or conflicting.

## Safety
Use fictional/synthetic case materials for demos. AI-generated observations must be presented as leads for human review, never as determinations of guilt.
