# FORENSICQUERY — User workflows

## Create and organize an investigation
1. Authenticate through the same-origin Supabase Auth proxy.
2. Create an investigation through the owner-scoped API.
3. Register evidence metadata and associate records with the investigation.
4. Review activity history.
5. Export supported investigation information as JSON or a printable report.

## Register a file and calculate a digest
1. Select a local file within the documented 25 MB limit.
2. The browser reads the file and calculates a SHA-256 digest.
3. Metadata and digest are associated with an evidence record.
4. The current hashing flow does not upload or retain file bytes.

A digest can help determine whether a later file matches the previously hashed bytes. It does not establish who created the file, where it came from, or whether custody was continuous.

## Review evidence safely
Use fictional or synthetic case material in demos. Treat files as untrusted data and never execute them. Treat AI-generated observations as leads for human review. Require source-document citations and excerpts for future AI answers. Abstain when evidence is insufficient. Never infer guilt or present an AI output as a legal finding.

## Current gaps
Private file-byte upload and signed download are not implemented. AI investigation Q&A, contradiction analysis, and timeline analysis remain planned or unverified unless confirmed by the running implementation.
