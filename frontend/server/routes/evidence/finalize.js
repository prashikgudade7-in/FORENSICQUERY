import { authenticate, databaseRequest, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'
import { inspectEvidenceBytes, readEvidenceResponse, MAX_EVIDENCE_BYTES } from '../_lib/evidence-file.js'

const BUCKET = 'forensic-evidence'
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  try {
    const id = req.body?.id
    if (!idPattern.test(id || '')) return reply(res, 400, { error: 'A valid evidence id is required.' })
    const rows = await databaseRequest(auth, 'evidence_records', {
      query: `select=id,owner_id,investigation_id,file_name,file_size,mime_type,storage_path,upload_status&id=eq.${id}&archived_at=is.null&limit=1`,
    })
    const evidence = rows?.[0]
    if (!evidence || evidence.owner_id !== auth.user.id) return reply(res, 404, { error: 'Evidence record was not found.' })
    if (evidence.upload_status !== 'upload_pending' || !evidence.storage_path) {
      return reply(res, 409, { error: 'This evidence record is not awaiting an upload.' })
    }
    const objectUrl = `${auth.url}/storage/v1/object/authenticated/${BUCKET}/${evidence.storage_path.split('/').map(encodeURIComponent).join('/')}`
    const download = await fetch(objectUrl, {
      headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}` },
      signal: AbortSignal.timeout(12000),
    })
    if (!download.ok) return reply(res, 409, { error: 'Upload is not available yet. Finish uploading and retry verification.' })
    const declaredLength = Number(download.headers.get('content-length') || 0)
    if (declaredLength > MAX_EVIDENCE_BYTES) {
      await removeObject(auth, evidence.storage_path)
      await markRejected(auth, id, 'File exceeds the allowed size.')
      return reply(res, 400, { error: 'Uploaded file exceeds the 6 MiB limit.' })
    }
    let bytes
    try {
      bytes = await readEvidenceResponse(download, MAX_EVIDENCE_BYTES)
    } catch (error) {
      await removeObject(auth, evidence.storage_path)
      await markRejected(auth, id, error.message)
      return reply(res, 422, { error: 'Uploaded file could not be read within the allowed size and format limits.' })
    }
    let verified
    try {
      verified = inspectEvidenceBytes({ bytes, fileName: evidence.file_name, mimeType: evidence.mime_type })
      if (verified.file_size !== evidence.file_size) throw new Error('Uploaded size does not match the registered size.')
    } catch (error) {
      await removeObject(auth, evidence.storage_path)
      await markRejected(auth, id, error.message)
      return reply(res, 422, { error: 'File verification failed. The uploaded object was rejected.' })
    }
    const updated = await databaseRequest(auth, 'evidence_records', {
      method: 'PATCH', query: `id=eq.${id}&upload_status=eq.upload_pending`,
      body: {
        file_size: verified.file_size, mime_type: verified.mime_type, sha256: verified.sha256,
        upload_status: 'verified', integrity_label: 'Verified',
        file_verified_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      },
    })
    if (!updated?.[0]) return reply(res, 409, { error: 'Evidence state changed during verification. Retry or contact support.' })
    let auditRecorded = true
    try {
      await databaseRequest(auth, 'evidence_events', {
        method: 'POST',
        body: {
          owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: id,
          event_type: 'hash_checked',
          details: { note: 'Uploaded object verified by server-side file signature and SHA-256 checks.' },
        },
      })
    } catch { auditRecorded = false }
    return reply(res, 200, { success: true, evidence: updated[0], audit_recorded: auditRecorded })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}

async function removeObject(auth, path) {
  await fetch(`${auth.url}/storage/v1/object/${BUCKET}`, {
    method: 'DELETE',
    headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: [path] }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => {})
}

async function markRejected(auth, id, reason) {
  await databaseRequest(auth, 'evidence_records', {
    method: 'PATCH', query: `id=eq.${id}`,
    body: { upload_status: 'rejected', integrity_label: 'Unverified' },
  }).catch(() => {})
}
