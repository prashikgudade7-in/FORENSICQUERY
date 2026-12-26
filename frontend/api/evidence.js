import { authenticate, consumeRateLimit, databaseRequest, methodNotAllowed, reply, safeError, requireAal2 } from './_lib/supabase.js'

const hashPattern = /^[a-f0-9]{64}$/i
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const mimeByExtension = {
  '.pdf':'application/pdf','.txt':'text/plain','.log':'text/plain','.csv':'text/csv','.json':'application/json',
  '.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp',
  '.wav':'audio/wav','.mp3':'audio/mpeg','.mp4':'video/mp4','.zip':'application/zip',
  '.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
const maxFileSize = 25 * 1024 * 1024
function validateFile(input) {
  if (!input.file_name) return null
  if (typeof input.file_name !== 'string' || input.file_name.length > 255 ||
      input.file_name.includes('/') || input.file_name.includes(String.fromCharCode(92)) ||
      Array.from(input.file_name).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
      input.file_name === '.' || input.file_name === '..') return 'Invalid file name.'
  const extension = input.file_name.slice(input.file_name.lastIndexOf('.')).toLowerCase()
  if (!Object.hasOwn(mimeByExtension, extension)) return 'This file extension is not supported.'
  if (input.mime_type !== mimeByExtension[extension]) return 'File extension and MIME type do not match.'
  if (!Number.isSafeInteger(input.file_size) || input.file_size < 1 || input.file_size > maxFileSize) return 'File size must be between 1 byte and 25 MB.'
  if (input.sha256 && !hashPattern.test(input.sha256)) return 'SHA-256 must be a 64-character hexadecimal digest.'
  return null
}
function validCaseId(value) { return value == null || value === '' || idPattern.test(value) }

async function addEvent(auth, evidenceId, eventType, details = {}) {
  return databaseRequest(auth, 'evidence_events', {
    method: 'POST',
    body: { owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: evidenceId || null, event_type: eventType, details },
  })
}

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method)) return methodNotAllowed(res, ['GET', 'POST', 'PATCH', 'DELETE'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })

  try {
    if (!(await consumeRateLimit(auth, 'evidence'))) {
      res.setHeader('Retry-After', '60')
      return reply(res, 429, { error: 'Too many requests. Please wait one minute and try again.' })
    }
    if (req.method !== 'GET' && !(await requireAal2(auth))) return reply(res, 403, { error: 'AAL2 multi-factor authentication is required for this operation.' })
    if (req.method === 'GET') {
      let rows
      try {
        rows = await databaseRequest(auth, 'evidence_records', { query: 'select=id,investigation_id,name,evidence_type,source,description,sha256,file_name,file_size,mime_type,storage_path,extracted_text,ocr_text,ocr_status,extraction_method,extraction_completed_at,integrity_label,archived_at,created_at,updated_at&archived_at=is.null&order=created_at.desc' })
      } catch (error) {
        if (!/ocr_text|ocr_status|extraction_method|extraction_completed_at|schema cache|does not exist/i.test(String(error.message))) throw error
        rows = await databaseRequest(auth, 'evidence_records', { query: 'select=id,investigation_id,name,evidence_type,source,description,sha256,file_name,file_size,mime_type,storage_path,extracted_text,integrity_label,archived_at,created_at,updated_at&archived_at=is.null&order=created_at.desc' })
      }
      return reply(res, 200, { evidence: rows })
    }

    const input = req.body || {}
    if (!idPattern.test(input.id || '') && req.method !== 'POST') return reply(res, 400, { error: 'A valid evidence id is required.' })

    if (req.method === 'DELETE') {
      const rows = await databaseRequest(auth, 'evidence_records', {
        method: 'PATCH',
        query: `id=eq.${encodeURIComponent(input.id)}`,
        body: { archived_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      })
      if (rows?.[0]) await addEvent(auth, rows[0].id, 'archived', { note: 'Evidence metadata archived; audit history retained.' })
      return reply(res, 200, { success: true })
    }

    if (req.method === 'PATCH') {
      if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 160) return reply(res, 400, { error: 'Evidence name is required and must be 160 characters or fewer.' })
      if (input.sha256 && !hashPattern.test(input.sha256)) return reply(res, 400, { error: 'SHA-256 must be a 64-character hexadecimal digest.' })
      if (!validCaseId(input.investigation_id)) return reply(res, 400, { error: 'A valid investigation id is required.' })
      const fileError = validateFile(input); if (fileError) return reply(res, 400, { error: fileError })
      const rows = await databaseRequest(auth, 'evidence_records', {
        method: 'PATCH',
        query: `id=eq.${encodeURIComponent(input.id)}&archived_at=is.null`,
        body: {
          investigation_id: input.investigation_id || null,
          name: input.name.trim(),
          evidence_type: input.evidence_type || 'Other',
          source: String(input.source || '').slice(0, 500),
          description: String(input.description || '').slice(0, 2000),
          sha256: input.sha256 || null,
          file_name: input.file_name || null,
          file_size: Number.isSafeInteger(input.file_size) && input.file_size >= 0 ? input.file_size : null,
          mime_type: input.mime_type || null,
          updated_at: new Date().toISOString(),
        },
      })
      if (rows?.[0]) await addEvent(auth, rows[0].id, 'metadata_updated')
      return reply(res, 200, { evidence: rows?.[0] || null })
    }

    if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 160) return reply(res, 400, { error: 'Evidence name is required and must be 160 characters or fewer.' })
    if (input.sha256 && !hashPattern.test(input.sha256)) return reply(res, 400, { error: 'SHA-256 must be a 64-character hexadecimal digest.' })
    const fileError = validateFile(input)
    if (fileError) return reply(res, 400, { error: fileError })
    if (!validCaseId(input.investigation_id)) return reply(res, 400, { error: 'A valid investigation id is required.' })
    const rows = await databaseRequest(auth, 'rpc/register_evidence_with_event', {
      method: 'POST',
      body: {
        p_investigation_id: input.investigation_id || null,
        p_name: input.name.trim(),
        p_evidence_type: allowedTypes.has(input.evidence_type) ? input.evidence_type : 'Other',
        p_source: String(input.source || '').slice(0, 500),
        p_description: String(input.description || '').slice(0, 2000),
        p_sha256: input.sha256 || null,
        p_file_name: typeof input.file_name === 'string' ? input.file_name.slice(0, 255) : null,
        p_file_size: input.file_size ?? null,
        p_mime_type: typeof input.mime_type === 'string' ? input.mime_type.slice(0, 120) : null,
      },
    })
    return reply(res, 201, { evidence: Array.isArray(rows) ? rows[0] : rows })
  } catch (error) {
    return reply(res, error.status || 500, safeError(error))
  }
}
