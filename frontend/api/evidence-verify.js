import { createHash, timingSafeEqual } from 'node:crypto'
import { authenticate, consumeRateLimit, databaseRequest, methodNotAllowed, reply, safeError, requireAal2 } from './_lib/supabase.js'

const BUCKET = 'forensic-evidence'
export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  try {
    if (!(await consumeRateLimit(auth, 'evidence'))) { res.setHeader('Retry-After', '60'); return reply(res, 429, { error: 'Too many requests. Please wait one minute.' }) }
    if (!(await requireAal2(auth))) return reply(res, 403, { error: 'AAL2 multi-factor authentication is required for this operation.' })
    const id = String(req.body?.id || '')
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return reply(res, 400, { error: 'A valid evidence id is required.' })
    const rows = await databaseRequest(auth, 'evidence_records', { query: `select=id,storage_path,sha256,file_name&id=eq.${encodeURIComponent(id)}&archived_at=is.null` })
    const record = rows?.[0]
    if (!record?.storage_path || !record.sha256 || !record.storage_path.startsWith(`${auth.user.id}/`)) return reply(res, 404, { error: 'A stored file with a recorded SHA-256 digest is required.' })
    const path = record.storage_path.split('/').map(encodeURIComponent).join('/')
    const response = await fetch(`${auth.url}/storage/v1/object/${BUCKET}/${path}`, { headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}` } })
    if (!response.ok) throw Object.assign(new Error('Could not retrieve the private evidence file.'), { status: response.status >= 500 ? 503 : 404 })
    const bytes = Buffer.from(await response.arrayBuffer())
    const actual = createHash('sha256').update(bytes).digest('hex')
    const expectedBuffer = Buffer.from(record.sha256, 'hex')
    const actualBuffer = Buffer.from(actual, 'hex')
    const verified = expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer)
    const checkedAt = new Date().toISOString()
    await databaseRequest(auth, 'evidence_records', { method: 'PATCH', query: `id=eq.${encodeURIComponent(id)}&archived_at=is.null`, body: { integrity_label: verified ? 'Verified' : 'Mismatch', updated_at: checkedAt } })
    await databaseRequest(auth, 'evidence_events', { method: 'POST', body: { owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: id, event_type: verified ? 'integrity_check_passed' : 'integrity_check_failed', details: { expected_sha256: record.sha256, actual_sha256: actual, file_size: bytes.length, checked_at: checkedAt } } })
    return reply(res, 200, { verified, expectedSha256: record.sha256, actualSha256: actual, checkedAt, fileSize: bytes.length })
  } catch (error) { return reply(res, error.status || 500, safeError(error)) }
}
