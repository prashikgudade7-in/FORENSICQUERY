import { authenticate, databaseRequest, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

const hashPattern = /^[a-f0-9]{64}$/i
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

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
    if (req.method === 'GET') {
      const rows = await databaseRequest(auth, 'evidence_records', {
        query: 'select=id,investigation_id,name,evidence_type,source,description,sha256,file_name,file_size,mime_type,integrity_label,archived_at,created_at,updated_at&archived_at=is.null&order=created_at.desc',
      })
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
    const record = {
      owner_id: auth.user.id,
      investigation_id: input.investigation_id || null,
      name: input.name.trim(),
      evidence_type: input.evidence_type || 'Other',
      source: String(input.source || '').slice(0, 500),
      description: String(input.description || '').slice(0, 2000),
      sha256: input.sha256 || null,
      file_name: input.file_name || null,
      file_size: Number.isSafeInteger(input.file_size) && input.file_size >= 0 ? input.file_size : null,
      mime_type: input.mime_type || null,
      integrity_label: 'Unverified',
    }
    const rows = await databaseRequest(auth, 'evidence_records', { method: 'POST', body: record })
    const evidence = rows?.[0]
    if (evidence) await addEvent(auth, evidence.id, 'registered', { note: 'Evidence metadata registered through FORENSICQUERY API.' })
    return reply(res, 201, { evidence })
  } catch (error) {
    return reply(res, error.status || 500, safeError(error))
  }
}
