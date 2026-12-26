import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'
import { readEvidenceResponse, MAX_EVIDENCE_BYTES } from '../_lib/evidence-file.js'
import { verifySha256 } from '../_lib/integrity.js'

const BUCKET = 'forensic-evidence'
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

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
      query: \`select=id,owner_id,storage_path,sha256,file_name,upload_status&id=eq.\${id}&archived_at=is.null&limit=1\`,
    })
    const record = rows?.[0]
    if (!record || record.owner_id !== auth.user.id) return reply(res, 404, { error: 'Evidence record was not found.' })
    if (record.upload_status !== 'verified' || !record.storage_path || !record.sha256) {
      return reply(res, 409, { error: 'A verified stored file with a server-calculated SHA-256 digest is required.' })
    }
    const objectUrl = \`\${auth.url}/storage/v1/object/authenticated/\${BUCKET}/\${record.storage_path.split('/').map(encodeURIComponent).join('/')}\`
    const response = await fetch(objectUrl, {
      headers: { apikey: auth.key, Authorization: \`Bearer \${auth.token}\` },
      signal: AbortSignal.timeout(12000),
    })
    if (!response.ok) return reply(res, 404, { error: 'The private evidence file could not be retrieved.' })
    const bytes = await readEvidenceResponse(response, MAX_EVIDENCE_BYTES)
    const result = verifySha256(bytes, record.sha256)
    const checkedAt = new Date().toISOString()
    const label = result.verified ? 'Verified' : 'Mismatch'
    const updated = await databaseRequest(auth, 'evidence_records', {
      method: 'PATCH', query: \`id=eq.\${id}&upload_status=eq.verified&archived_at=is.null\`,
      body: { integrity_label: label, updated_at: checkedAt },
    })
    if (!updated?.[0]) return reply(res, 409, { error: 'Evidence changed during integrity verification.' })
    let auditRecorded = true
    try {
      await databaseRequest(auth, 'evidence_events', {
        method: 'POST',
        body: {
          owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: id,
          event_type: result.verified ? 'integrity_check_passed' : 'integrity_check_failed',
          details: { expected_sha256: record.sha256, actual_sha256: result.actual, file_size: bytes.length, checked_at: checkedAt },
        },
      })
    } catch { auditRecorded = false }
    return reply(res, 200, { verified: result.verified, expected_sha256: record.sha256, actual_sha256: result.actual, checked_at: checkedAt, audit_recorded: auditRecorded })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
