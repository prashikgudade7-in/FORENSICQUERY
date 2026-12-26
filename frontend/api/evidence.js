import { authenticate, databaseRequest, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

const hashPattern = /^[a-f0-9]{64}$/i
const allowedTypes = new Set(['Document', 'Image', 'Audio', 'Video', 'Archive', 'Other'])

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) return methodNotAllowed(res, ['GET', 'POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })

  try {
    if (req.method === 'GET') {
      const rows = await databaseRequest(auth, 'evidence_records', {
        query: 'select=id,investigation_id,name,evidence_type,source,description,sha256,file_name,file_size,mime_type,integrity_label,created_at,updated_at&order=created_at.desc',
      })
      return reply(res, 200, { evidence: rows })
    }

    const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (!name || name.length > 160) {
      return reply(res, 400, { error: 'Evidence name is required and must be 160 characters or fewer.' })
    }
    if (input.sha256 != null && input.sha256 !== '' && (typeof input.sha256 !== 'string' || !hashPattern.test(input.sha256))) {
      return reply(res, 400, { error: 'SHA-256 must be a 64-character hexadecimal digest.' })
    }
    if (input.file_size != null && (!Number.isSafeInteger(input.file_size) || input.file_size < 0 || input.file_size > 250 * 1024 * 1024)) {
      return reply(res, 400, { error: 'File size must be a non-negative integer no larger than 250 MB.' })
    }
    if (input.investigation_id != null && (typeof input.investigation_id !== 'string' || input.investigation_id.length > 64)) {
      return reply(res, 400, { error: 'Investigation ID is invalid.' })
    }

    const evidenceType = allowedTypes.has(input.evidence_type) ? input.evidence_type : 'Other'
    const rows = await databaseRequest(auth, 'rpc/register_evidence_with_event', {
      method: 'POST',
      body: {
        p_investigation_id: input.investigation_id || null,
        p_name: name,
        p_evidence_type: evidenceType,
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
    return reply(res, error.status || 503, safeError(error))
  }
}
