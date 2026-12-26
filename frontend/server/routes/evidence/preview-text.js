import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const PREVIEW_TEXT_LIMIT = 50000

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  const limited = await enforceActionRateLimit(req, auth, 'preview', res)
  if (limited) return limited

  const id = typeof req.query?.id === 'string' ? req.query.id : ''
  if (!idPattern.test(id)) return reply(res, 400, { error: 'A valid evidence id is required.' })

  try {
    let rows
    try {
      rows = await databaseRequest(auth, 'evidence_records', {
        query: `select=id,owner_id,file_name,upload_status,extracted_text,ocr_text,ocr_status,archived_at&id=eq.${id}&archived_at=is.null&limit=1`,
      })
    } catch (error) {
      if (![400, 404].includes(error.status)) throw error
      rows = await databaseRequest(auth, 'evidence_records', {
        query: `select=id,owner_id,file_name,upload_status,extracted_text,archived_at&id=eq.${id}&archived_at=is.null&limit=1`,
      })
    }
    const evidence = rows?.[0]
    if (!evidence || evidence.owner_id !== auth.user.id) return reply(res, 404, { error: 'Evidence record was not found.' })
    if (evidence.upload_status !== 'verified') return reply(res, 409, { error: 'Only verified evidence can be previewed.' })

    const nativeText = String(evidence.extracted_text || '')
    const ocrText = String(evidence.ocr_text || '')
    const sourceText = nativeText.trim() ? nativeText : ocrText
    if (!sourceText.trim()) return reply(res, 409, { error: 'No indexed text is available for this evidence. Process the document or run OCR first.' })

    const text = sourceText.slice(0, PREVIEW_TEXT_LIMIT)
    const lineCount = text.split('\n').length
    let auditRecorded = true
    try {
      await databaseRequest(auth, 'evidence_events', {
        method: 'POST',
        body: {
          owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: evidence.id,
          event_type: 'viewed',
          details: { note: 'Indexed evidence text preview opened.', preview_source: nativeText.trim() ? 'native' : 'ocr', characters: text.length },
        },
      })
    } catch { auditRecorded = false }

    return reply(res, 200, {
      evidence_id: evidence.id,
      file_name: evidence.file_name,
      text,
      extraction_method: nativeText.trim() ? 'native' : 'ocr',
      line_count: lineCount,
      truncated: sourceText.length > text.length,
      audit_recorded: auditRecorded,
    })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
