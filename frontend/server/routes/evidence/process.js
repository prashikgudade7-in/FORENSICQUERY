import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'
import { readEvidenceResponse, MAX_EVIDENCE_BYTES } from '../_lib/evidence-file.js'
import { extractEvidenceText } from '../_lib/extract-text.js'

const BUCKET = 'forensic-evidence'
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const supported = new Set(['.txt', '.log', '.csv', '.json', '.md', '.xml', '.html', '.tsv', '.pdf', '.docx', '.xlsx'])

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  const limited = await enforceActionRateLimit(req, auth, 'process', res)
  if (limited) return limited

  try {
    const id = req.body?.id
    if (!idPattern.test(id || '')) return reply(res, 400, { error: 'A valid evidence id is required.' })
    const rows = await databaseRequest(auth, 'evidence_records', {
      query: `select=id,owner_id,file_name,mime_type,storage_path,upload_status,processing_status&id=eq.${id}&archived_at=is.null&limit=1`,
    })
    const evidence = rows?.[0]
    if (!evidence || evidence.owner_id !== auth.user.id) return reply(res, 404, { error: 'Evidence record was not found.' })
    if (evidence.upload_status !== 'verified' || !evidence.storage_path) {
      return reply(res, 409, { error: 'Only verified evidence files can be processed.' })
    }
    const extension = String(evidence.file_name || '').slice(String(evidence.file_name || '').lastIndexOf('.')).toLowerCase()
    if (!supported.has(extension)) {
      await databaseRequest(auth, 'evidence_records', {
        method: 'PATCH', query: `id=eq.${id}`,
        body: { processing_status: 'unsupported', processing_error: 'This file format is not supported by the current text extractor.' },
      })
      return reply(res, 415, { error: 'Native extraction supports TXT, LOG, CSV, JSON, Markdown, XML, HTML, TSV, PDF text, DOCX and XLSX. Scanned PDFs and images may require OCR; image, audio, video and ZIP content is not natively indexed.' })
    }

    const claimed = await databaseRequest(auth, 'evidence_records', {
      method: 'PATCH',
      query: `id=eq.${id}&upload_status=eq.verified&processing_status=neq.processing`,
      body: { processing_status: 'processing', processing_error: null, updated_at: new Date().toISOString() },
    })
    if (!claimed?.[0]) {
      return reply(res, 409, { error: 'This evidence is already being processed or its state changed. Wait for the current operation to finish, then retry.' })
    }
    const objectUrl = `${auth.url}/storage/v1/object/authenticated/${BUCKET}/${evidence.storage_path.split('/').map(encodeURIComponent).join('/')}`
    const response = await fetch(objectUrl, {
      headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}` },
      signal: AbortSignal.timeout(12000),
    })
    if (!response.ok) throw new Error('Verified evidence object could not be retrieved.')
    const bytes = await readEvidenceResponse(response, MAX_EVIDENCE_BYTES)
    let extraction
    try {
      extraction = extractEvidenceText(bytes, extension)
    } catch {
      throw new Error('The document could not be safely parsed within the configured extraction limits.')
    }
    const extracted = String(extraction.text || '')
    if (extracted.includes('\\u0000')) throw new Error('The document contains unsupported binary content.')
    if (extension === '.json') {
      try { JSON.parse(extracted) } catch { throw new Error('The JSON document is malformed.') }
    }
    const normalized = extracted.replace(/\\r\\n?/g, '\\n').slice(0, 50000)
    const wasTruncated = Boolean(extraction.truncated) || extracted.length > normalized.length
    const updated = await databaseRequest(auth, 'evidence_records', {
      method: 'PATCH', query: `id=eq.${id}&upload_status=eq.verified`,
      body: {
        extracted_text: normalized,
        processing_status: 'processed',
        processing_error: wasTruncated ? 'Text extraction was capped at 50,000 characters for indexing.' : (!normalized.trim() ? 'No readable text was extracted. For scanned PDFs or images, use the OCR action.' : null),
        processed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    })
    if (!updated?.[0]) return reply(res, 409, { error: 'Evidence changed while processing. Retry the operation.' })
    let auditRecorded = true
    try {
      await databaseRequest(auth, 'evidence_events', {
        method: 'POST',
        body: {
          owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: id,
          event_type: 'processed',
          details: { note: 'Verified text evidence was processed and indexed for search.', characters: normalized.length, truncated: wasTruncated },
        },
      })
    } catch { auditRecorded = false }
    return reply(res, 200, { success: true, processing_status: 'processed', extracted_text: normalized, characters: normalized.length, truncated: wasTruncated, no_text_found: !normalized.trim(), format: extraction.format, audit_recorded: auditRecorded })
  } catch (error) {
    const id = req.body?.id
    if (idPattern.test(id || '')) {
      await databaseRequest(auth, 'evidence_records', {
        method: 'PATCH', query: `id=eq.${id}&upload_status=eq.verified`,
        body: { processing_status: 'failed', processing_error: String(error.message || 'Processing failed').slice(0, 300) },
      }).catch(() => {})
    }
    return reply(res, error.status || 422, safeError(error))
  }
}
