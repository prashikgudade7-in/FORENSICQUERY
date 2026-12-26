import { authenticate, databaseRequest, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

const hashPattern = /^[a-f0-9]{64}$/i
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const evidenceTypes = new Set(['Document', 'Image', 'Log', 'Audio', 'Video', 'Other'])
const allowedFiles = new Map([
  ['.pdf', 'application/pdf'], ['.json', 'application/json'], ['.zip', 'application/zip'],
  ['.txt', 'text/plain'], ['.log', 'text/plain'], ['.csv', 'text/csv'],
  ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.png', 'image/png'], ['.webp', 'image/webp'],
  ['.mp3', 'audio/mpeg'], ['.wav', 'audio/wav'], ['.mp4', 'video/mp4'],
])

function validateFileMetadata(input) {
  const fields = [input.file_name, input.file_size, input.mime_type, input.sha256]
  if (fields.every(value => value == null || value === '')) return null
  if (typeof input.file_name !== 'string' || typeof input.mime_type !== 'string' ||
      !Number.isSafeInteger(input.file_size) || input.file_size < 1 || input.file_size > 50 * 1024 * 1024 ||
      typeof input.sha256 !== 'string' || !hashPattern.test(input.sha256)) {
    return 'File metadata is incomplete or invalid. Files must be at most 50 MB and include a SHA-256 digest.'
  }
  const name = input.file_name.trim()
  if (!name || name.length > 255 || /[\\/\u0000-\u001f\u007f]/.test(name) || name === '.' || name === '..') {
    return 'File name must be a plain file name without paths or control characters.'
  }
  const extension = name.slice(name.lastIndexOf('.')).toLowerCase()
  if (!allowedFiles.has(extension) || allowedFiles.get(extension) !== input.mime_type.toLowerCase()) {
    return 'File type is not allowed or its extension does not match the declared MIME type.'
  }
  return null
}

async function addEvent(auth, evidenceId, eventType, details = {}) {
  try {
    await databaseRequest(auth, 'evidence_events', {
      method: 'POST',
      body: { owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: evidenceId || null, event_type: eventType, details },
    })
    return true
  } catch {
    return false
  }
}

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method)) return methodNotAllowed(res, ['GET', 'POST', 'PATCH', 'DELETE'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })

  try {
    if (req.method === 'GET') {
      let rows
      try {
        rows = await databaseRequest(auth, 'evidence_records', {
          query: 'select=id,investigation_id,name,evidence_type,source,description,sha256,file_name,file_size,mime_type,integrity_label,upload_status,processing_status,file_verified_at,ocr_status,extraction_method,extraction_completed_at,archived_at,created_at,updated_at&archived_at=is.null&order=created_at.desc',
        })
      } catch (error) {
        if (!/ocr_status|extraction_method|extraction_completed_at|schema cache|does not exist/i.test(String(error.message))) throw error
        rows = await databaseRequest(auth, 'evidence_records', {
          query: 'select=id,investigation_id,name,evidence_type,source,description,sha256,file_name,file_size,mime_type,integrity_label,upload_status,processing_status,file_verified_at,archived_at,created_at,updated_at&archived_at=is.null&order=created_at.desc',
        })
      }
      return reply(res, 200, { evidence: rows })
    }

    const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
    if (req.method !== 'POST' && !idPattern.test(input.id || '')) return reply(res, 400, { error: 'A valid evidence id is required.' })
    if (input.investigation_id != null && input.investigation_id !== '' && !idPattern.test(input.investigation_id)) return reply(res, 400, { error: 'Investigation ID is invalid.' })
    if (input.evidence_type != null && !evidenceTypes.has(input.evidence_type)) return reply(res, 400, { error: 'Evidence type is not supported.' })
    const fileError = validateFileMetadata(input)
    if (fileError) return reply(res, 400, { error: fileError })

    if (req.method === 'DELETE') {
      const rows = await databaseRequest(auth, 'evidence_records', {
        method: 'PATCH', query: `id=eq.${input.id}&archived_at=is.null`,
        body: { archived_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      })
      const archived = rows?.[0]
      if (!archived) return reply(res, 404, { error: 'Evidence record was not found or is already archived.' })
      let storageDeleted = true
      if (archived?.storage_path) {
        const storageResponse = await fetch(`${auth.url}/storage/v1/object/forensic-evidence`, {
          method: 'DELETE',
          headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefixes: [archived.storage_path] }),
          signal: AbortSignal.timeout(8000),
        }).catch(() => null)
        storageDeleted = Boolean(storageResponse?.ok)
      }
      const auditRecorded = await addEvent(auth, archived.id, 'archived', { note: 'Evidence metadata archived; storage cleanup attempted.', storage_deleted: storageDeleted })
      return reply(res, 200, { success: true, storage_deleted: storageDeleted, audit_recorded: auditRecorded })
    }

    if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 160) {
      return reply(res, 400, { error: 'Evidence name is required and must be 160 characters or fewer.' })
    }
    if (input.sha256 != null && input.sha256 !== '' && (typeof input.sha256 !== 'string' || !hashPattern.test(input.sha256))) {
      return reply(res, 400, { error: 'SHA-256 must be a 64-character hexadecimal digest.' })
    }

    const metadata = {
      investigation_id: input.investigation_id || null,
      name: input.name.trim(),
      evidence_type: input.evidence_type || 'Other',
      source: typeof input.source === 'string' ? input.source.trim().slice(0, 500) : '',
      description: typeof input.description === 'string' ? input.description.trim().slice(0, 2000) : '',
      sha256: null,
      updated_at: new Date().toISOString(),
    }

    if (req.method === 'PATCH') {
      const { investigation_id, name, evidence_type, source, description, updated_at } = metadata
      const rows = await databaseRequest(auth, 'evidence_records', {
        method: 'PATCH', query: `id=eq.${input.id}&archived_at=is.null`, body: { investigation_id, name, evidence_type, source, description, updated_at },
      })
      if (!rows?.[0]) return reply(res, 404, { error: 'Evidence record was not found or is archived.' })
      const auditRecorded = await addEvent(auth, rows[0].id, 'metadata_updated')
      return reply(res, 200, { evidence: rows[0], audit_recorded: auditRecorded })
    }

    const rows = await databaseRequest(auth, 'rpc/register_evidence_with_event', {
      method: 'POST',
      body: {
        p_investigation_id: metadata.investigation_id,
        p_name: metadata.name,
        p_evidence_type: metadata.evidence_type,
        p_source: metadata.source,
        p_description: metadata.description,
        p_sha256: null,
        p_file_name: null,
        p_file_size: null,
        p_mime_type: null,
      },
    })
    const evidence = rows?.[0] || null
    return reply(res, 201, { evidence, audit_recorded: Boolean(evidence) })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
