import { randomUUID } from 'node:crypto'
import { authenticate, databaseRequest, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'
import { rateLimit } from '../_lib/security.js'

const BUCKET = 'forensic-evidence'
const MAX_BYTES = 6 * 1024 * 1024
const mimeByExtension = {
  '.pdf':'application/pdf','.json':'application/json','.zip':'application/zip',
  '.txt':'text/plain','.log':'text/plain','.csv':'text/csv',
  '.md':'text/markdown','.xml':'application/xml','.html':'text/html','.tsv':'text/tab-separated-values',
  '.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp',
  '.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.mp3':'audio/mpeg','.wav':'audio/wav','.mp4':'video/mp4',
}
const mimeAliases = {
  '.zip': ['application/x-zip-compressed'],
  '.md': ['text/plain'],
  '.xml': ['text/xml'],
  '.tsv': ['text/plain'],
}
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  const uploadAllowed = await rateLimit(req, 'upload', auth.token).catch(() => null)
  if (uploadAllowed === null) return reply(res, 503, { error: 'Upload rate-limit service is unavailable.' })
  if (!uploadAllowed) return reply(res, 429, { error: 'Upload limit reached. Please try again later.' })
  try {
    const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
    const name = typeof input.file_name === 'string' ? input.file_name.trim() : ''
    const mime = typeof input.mime_type === 'string' ? input.mime_type.toLowerCase().split(';')[0].trim() : ''
    const size = Number(input.file_size)
    const extension = name.slice(name.lastIndexOf('.')).toLowerCase()
    if (!name || name.length > 255 || /[\\/\u0000-\u001f\u007f]/.test(name) || name === '.' || name === '..' ||
        !Number.isSafeInteger(size) || size < 1 || size > MAX_BYTES ||
        !mimeByExtension[extension] || (mime && mimeByExtension[extension] !== mime && !(mimeAliases[extension] || []).includes(mime))) {
      return reply(res, 400, { error: 'Invalid file metadata. Supported files must be between 1 byte and 6 MiB.' })
    }
    const investigationId = input.investigation_id || null
    const evidenceTypes = new Set(['Document', 'Image', 'Log', 'Audio', 'Video', 'Other'])
    if (input.evidence_type != null && !evidenceTypes.has(input.evidence_type)) return reply(res, 400, { error: 'Evidence type is not supported.' })
    if (investigationId && !idPattern.test(investigationId)) return reply(res, 400, { error: 'Investigation ID is invalid.' })
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 160) return reply(res, 400, { error: 'Evidence name is required.' })

    const evidenceId = randomUUID()
    const safeName = name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180)
    const path = `${auth.user.id}/${investigationId || 'unlinked'}/${evidenceId}/${safeName}`
    const rows = await databaseRequest(auth, 'evidence_records', {
      method: 'POST',
      body: {
        id: evidenceId, owner_id: auth.user.id, investigation_id: investigationId,
        name: input.name.trim(), evidence_type: input.evidence_type || 'Other',
        source: typeof input.source === 'string' ? input.source.trim().slice(0, 500) : '',
        description: typeof input.description === 'string' ? input.description.trim().slice(0, 2000) : '',
        file_name: name, file_size: size, mime_type: mimeByExtension[extension],
        storage_path: path, upload_status: 'upload_pending', integrity_label: 'Pending review',
      },
    })
    if (!rows?.[0]) return reply(res, 503, { error: 'Evidence record could not be created.' })
    let auditRecorded = true
    try {
      await databaseRequest(auth, 'evidence_events', {
        method: 'POST',
        body: {
          owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: evidenceId,
          event_type: 'registered',
          details: { note: 'Verified upload intent registered.', file_name: name, declared_size: size, declared_mime_type: mimeByExtension[extension] },
        },
      })
    } catch { auditRecorded = false }

    const signed = await fetch(`${auth.url}/storage/v1/object/upload/sign/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST',
      headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(8000),
    })
    const signedData = await signed.json().catch(() => null)
    if (!signed.ok || !signedData?.token) {
      await databaseRequest(auth, 'evidence_records', {
        method: 'PATCH', query: `id=eq.${evidenceId}`,
        body: { upload_status: 'rejected', integrity_label: 'Unverified' },
      }).catch(() => {})
      return reply(res, 503, { error: 'Secure upload authorization could not be created.' })
    }
    const uploadUrl = `${auth.url}/storage/v1/object/upload/sign/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}?token=${encodeURIComponent(signedData.token)}`
    return reply(res, 201, {
      evidence: rows[0],
      upload: { bucket: BUCKET, path, token: signedData.token, url: uploadUrl, expires_in: 7200 },
      upload_instructions: 'Send a PUT request with the file bytes and returned canonical Content-Type to the signed URL, then call /api/evidence/finalize with this evidence id.',
      audit_recorded: auditRecorded,
    })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
