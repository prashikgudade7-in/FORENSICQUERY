import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'

const BUCKET = 'forensic-evidence'
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  const limited = await enforceActionRateLimit(req, auth, 'download', res)
  if (limited) return limited
  try {
    const id = req.body?.id
    if (!idPattern.test(id || '')) return reply(res, 400, { error: 'A valid evidence id is required.' })
    const rows = await databaseRequest(auth, 'evidence_records', {
      query: `select=id,owner_id,storage_path,upload_status&id=eq.${id}&archived_at=is.null&limit=1`,
    })
    const evidence = rows?.[0]
    if (!evidence || evidence.owner_id !== auth.user.id) return reply(res, 404, { error: 'Evidence record was not found.' })
    if (evidence.upload_status !== 'verified' || !evidence.storage_path) {
      return reply(res, 409, { error: 'Only verified evidence files can be downloaded.' })
    }
    const response = await fetch(`${auth.url}/storage/v1/object/sign/${BUCKET}/${evidence.storage_path.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST',
      headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 60 }),
      signal: AbortSignal.timeout(8000),
    })
    const data = await response.json().catch(() => null)
    if (!response.ok || !data?.signedURL) return reply(res, 503, { error: 'A secure download link could not be created.' })
    const signedUrl = data.signedURL.startsWith('http') ? data.signedURL : `${auth.url}/storage/v1${data.signedURL}`
    const parsed = new URL(signedUrl)
    if (parsed.origin !== auth.url) return reply(res, 502, { error: 'Storage returned an invalid download location.' })
    const purpose = req.body?.purpose === 'preview' ? 'preview' : 'download'
    let auditRecorded = true
    try {
      await databaseRequest(auth, 'evidence_events', {
        method: 'POST',
        body: {
          owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: id,
          event_type: purpose === 'preview' ? 'viewed' : 'exported',
          details: { note: purpose === 'preview' ? 'A short-lived private preview URL was issued.' : 'A short-lived signed download URL was issued.', access_method: purpose, expires_in: 60 },
        },
      })
    } catch { auditRecorded = false }
    return reply(res, 200, { download_url: signedUrl, expires_in: 60, audit_recorded: auditRecorded })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
