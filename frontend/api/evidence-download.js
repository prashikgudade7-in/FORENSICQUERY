import { authenticate, consumeRateLimit, databaseRequest, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

const BUCKET = 'forensic-evidence'
function originAllowed(req) {
  const origin = req.headers.origin, host = req.headers.host
  const proto = req.headers['x-forwarded-proto'] || (host?.startsWith('localhost') ? 'http' : 'https')
  return Boolean(origin && host && origin === `${proto}://${host}`)
}
export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  if (!originAllowed(req) || req.headers['x-fq-csrf'] !== '1') return reply(res, 403, { error: 'Request origin or CSRF check failed.' })
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  try {
    if (!(await consumeRateLimit(auth, 'evidence'))) {
      res.setHeader('Retry-After', '60')
      return reply(res, 429, { error: 'Too many requests. Please wait one minute and try again.' })
    }
    const id = String(req.body?.id || '')
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return reply(res, 400, { error: 'A valid evidence id is required.' })
    const rows = await databaseRequest(auth, 'evidence_records', { query: `select=id,storage_path,file_name&id=eq.${encodeURIComponent(id)}&archived_at=is.null` })
    const path = rows?.[0]?.storage_path
    if (!path || !path.startsWith(`${auth.user.id}/`)) return reply(res, 404, { error: 'Stored evidence file not found.' })
    const response = await fetch(`${auth.url}/storage/v1/object/sign/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST',
      headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 60 }),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok || !data.signedURL) throw Object.assign(new Error('Could not create a private download link.'), { status: response.status >= 500 ? 503 : 404 })
    const url = new URL(data.signedURL, auth.url)
    if (url.origin !== auth.url) throw Object.assign(new Error('Storage returned an invalid download URL.'), { status: 503 })
    await databaseRequest(auth, 'evidence_events', { method: 'POST', body: { owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: id, event_type: 'file_accessed', details: { file_name: rows[0].file_name, access_method: 'short_lived_signed_url', expires_in_seconds: 60 } } })
    return reply(res, 200, { url: url.toString(), fileName: rows[0].file_name })
  } catch (error) {
    return reply(res, error.status || 500, safeError(error))
  }
}
