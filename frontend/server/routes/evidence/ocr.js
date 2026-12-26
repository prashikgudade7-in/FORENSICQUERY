import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'
import { readEvidenceResponse } from '../_lib/evidence-file.js'
import { formatOcrResults } from '../_lib/ocr.js'

const BUCKET = 'forensic-evidence'
const MAX_OCR_BYTES = 1 * 1024 * 1024
const MAX_OCR_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_TEXT = 200000
const supported = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  const limited = await enforceActionRateLimit(req, auth, 'process', res)
  if (limited) return limited

  if (req.body?.external_processing_consent !== true) {
    return reply(res, 400, { error: 'Explicit consent is required before sending evidence to an external OCR provider.' })
  }

  try {
    const id = req.body?.id
    if (!idPattern.test(id || '')) return reply(res, 400, { error: 'A valid evidence id is required.' })
    const rows = await databaseRequest(auth, 'evidence_records', {
      query: `select=id,owner_id,storage_path,file_name,file_size,mime_type,sha256,upload_status,ocr_status&id=eq.${id}&archived_at=is.null&limit=1`,
    })
    const record = rows?.[0]
    if (!record || record.owner_id !== auth.user.id) return reply(res, 404, { error: 'Evidence record was not found.' })
    if (record.upload_status !== 'verified' || !record.storage_path) return reply(res, 409, { error: 'Only verified private evidence can be sent for OCR.' })
    if (!supported.has(record.mime_type)) return reply(res, 415, { error: 'OCR supports PDF, JPEG, PNG and WebP files only.' })
    if (record.file_size > MAX_OCR_BYTES) return reply(res, 413, { error: 'The OCR provider free tier accepts files up to 1 MiB. The original remains safely stored.' })
    const key = process.env.OCR_SPACE_API_KEY
    if (!key) return reply(res, 503, { error: 'OCR is not configured. Add OCR_SPACE_API_KEY as a server-side environment variable.' })

    const objectUrl = `${auth.url}/storage/v1/object/authenticated/${BUCKET}/${record.storage_path.split('/').map(encodeURIComponent).join('/')}`
    const stored = await fetch(objectUrl, {
      headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}` },
      signal: AbortSignal.timeout(8000),
    })
    if (!stored.ok) return reply(res, 404, { error: 'The private evidence file could not be retrieved.' })
    let bytes
    try { bytes = await readEvidenceResponse(stored, MAX_OCR_BYTES) }
    catch { return reply(res, 413, { error: 'The stored file exceeds the OCR provider 1 MiB limit or could not be read.' }) }

    const form = new FormData()
    form.append('file', new Blob([bytes], { type: record.mime_type }), record.file_name)
    form.append('language', 'auto')
    form.append('isOverlayRequired', 'false')
    form.append('detectOrientation', 'true')
    form.append('scale', 'true')
    form.append('OCREngine', '2')
    const response = await fetch('https://api.ocr.space/parse/image', {
      method: 'POST',
      headers: { apikey: key },
      body: form,
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return reply(res, 503, { error: 'The OCR provider could not process this file. The original evidence is unchanged.' })
    let data
    try {
      const responseBytes = await readEvidenceResponse(response, MAX_OCR_RESPONSE_BYTES)
      data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(responseBytes))
    } catch {
      return reply(res, 503, { error: 'The OCR provider returned an invalid or oversized response. The original evidence is unchanged.' })
    }
    if (!data || typeof data !== 'object' || data.IsErroredOnProcessing) {
      return reply(res, 503, { error: 'The OCR provider could not process this file. The original evidence is unchanged.' })
    }

    const formatted = formatOcrResults(data.ParsedResults || [], record.mime_type, MAX_TEXT)
    const text = String(formatted.text || '').replace(/\u0000/g, '').slice(0, MAX_TEXT)
    const status = text ? 'ocr_completed' : 'ocr_no_text'
    const updated = await databaseRequest(auth, 'evidence_records', {
      method: 'PATCH',
      query: `id=eq.${id}&upload_status=eq.verified&archived_at=is.null`,
      body: { ocr_text: text, ocr_status: status, extraction_method: 'ocr-space-engine-2', extraction_completed_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    })
    if (!updated?.[0]) return reply(res, 409, { error: 'Evidence changed during OCR. Retry the operation.' })
    let auditRecorded = true
    try {
      await databaseRequest(auth, 'evidence_events', {
        method: 'POST',
        body: {
          owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: id,
          event_type: status,
          details: { provider: 'OCR.space Engine 2', pages: formatted.pageCount, characters: text.length, source_sha256: record.sha256 || null },
        },
      })
    } catch { auditRecorded = false }
    return reply(res, 200, { text, status, pages: formatted.pageCount, characters: text.length, audit_recorded: auditRecorded })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
