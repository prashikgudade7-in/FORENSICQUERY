import { authenticate, databaseRequest, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

const hashPattern = /^[a-f0-9]{64}$/i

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

    const input = req.body || {}
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 160) {
      return reply(res, 400, { error: 'Evidence name is required and must be 160 characters or fewer.' })
    }
    if (input.sha256 && !hashPattern.test(input.sha256)) {
      return reply(res, 400, { error: 'SHA-256 must be a 64-character hexadecimal digest.' })
    }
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
    if (evidence) {
      await databaseRequest(auth, 'evidence_events', {
        method: 'POST',
        body: {
          owner_id: auth.user.id,
          evidence_id: evidence.id,
          event_type: 'registered',
          details: { note: 'Evidence metadata registered through FORENSICQUERY API.' },
        },
      })
    }
    return reply(res, 201, { evidence })
  } catch (error) {
    return reply(res, error.status || 500, safeError(error))
  }
}
