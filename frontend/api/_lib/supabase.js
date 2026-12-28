const REQUEST_TIMEOUT_MS = 8000
const timedFetch = (url, options = {}) => fetch(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })

const json = (res, status, body) => res.status(status).json(body)
export function reply(res, status, body) { res.setHeader('Cache-Control', 'no-store'); return json(res, status, body) }
export function configReady() { return Boolean(process.env.SUPABASE_URL && (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY)) }
function readCookie(req, name) {
  const part = (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(name + '='))
  if (!part) return ''
  try { return decodeURIComponent(part.slice(name.length + 1)) } catch { return '' }
}
function originAllowed(req) {
  const origin = req.headers.origin
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim()
  const host = forwardedHost || String(req.headers.host || '').split(',')[0].trim()
  if (!host) return false
  // Vercel may expose the public host through x-forwarded-host. Compare parsed
  // origins instead of reconstructing them from potentially internal headers.
  if (!origin) return req.method === 'GET'
  try {
    const parsed = new URL(origin)
    const proto = String(req.headers['x-forwarded-proto'] || (host.startsWith('localhost') ? 'http' : 'https')).split(',')[0].trim()
    return parsed.host.toLowerCase() === host.toLowerCase() && parsed.protocol === `${proto}:`
  } catch {
    return false
  }
}
export async function authenticate(req) {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '')
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY
  if (!url || !key) return { error: 'Backend is not configured.', status: 503 }
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.supabase.co')) return { error: 'Backend configuration is invalid.', status: 503 }
  if (!originAllowed(req) || req.headers['x-fq-csrf'] !== '1') return { error: 'Request origin or CSRF check failed.', status: 403 }
  const token = readCookie(req, '__Host-fq_access')
  if (!token) return { error: 'A valid session is required.', status: 401 }
  const response = await timedFetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } })
  if (!response.ok) return { error: 'Session is invalid or expired. Sign in again.', status: 401 }
  const user = await response.json()
  if (!user?.id) return { error: 'Unable to identify the authenticated user.', status: 401 }
  return { user, token, url, key, refreshToken: readCookie(req, '__Host-fq_refresh') }
}
export async function databaseRequest(auth, table, { method='GET', query='', body, prefer='return=representation' }={}) {
  if (!new Set(['investigations','evidence_records','evidence_events','rpc/register_evidence_with_event']).has(table)) throw Object.assign(new Error('Unsupported data resource.'),{status:400})
  const response = await timedFetch(`${auth.url}/rest/v1/${table}${query ? `?${query}` : ''}`, {
    method, headers: { apikey:auth.key, Authorization:`Bearer ${auth.token}`, 'Content-Type':'application/json', Prefer:prefer },
    ...(body===undefined ? {} : {body:JSON.stringify(body)}),
  })
  const data=await response.json().catch(()=>null)
  if(!response.ok) throw Object.assign(new Error(response.status>=500?'Database request failed.':(data?.message||'Database request rejected.')),{status:response.status>=500?503:response.status})
  return data
}
export function safeError(error) { const status=error?.status||500; return {error:status>=500?'The request could not be completed.':'Request rejected.'} }
export function methodNotAllowed(res,allowed){res.setHeader('Allow',allowed.join(', '));return reply(res,405,{error:'Method not allowed.'})}

export async function consumeRateLimit(auth, routeKey) {
  const response = await fetch(`${auth.url}/rest/v1/rpc/consume_api_rate_limit`, {
    method: 'POST',
    headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_route_key: routeKey }),
  })
  if (!response.ok) throw Object.assign(new Error('Rate-limit service unavailable.'), { status: 503 })
  return (await response.json()) === true
}

export async function requireAal2(auth) {
  if (process.env.FQ_REQUIRE_MFA !== 'true') return true
  const response = await fetch(`${auth.url}/auth/v1/aal`, { headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}` } })
  if (!response.ok) throw Object.assign(new Error('Could not verify the current MFA assurance level.'), { status: 503 })
  const assurance = await response.json()
  return assurance.currentLevel === 'aal2'
}
