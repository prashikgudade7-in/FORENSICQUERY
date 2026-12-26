import { cookies, verifyCsrf, checkBodySize, rateLimit, applyApiHeaders } from './security.js'

const ACCESS_COOKIE = process.env.NODE_ENV === 'production' ? '__Host-fq_access' : 'fq_access'
const REFRESH_COOKIE = process.env.NODE_ENV === 'production' ? '__Host-fq_refresh' : 'fq_refresh'
const TIMEOUT_MS = 8000

const json = (res, status, body) => {
  applyApiHeaders(res)
  return res.status(status).json(body)
}
export function reply(res, status, body) { return json(res, status, body) }
export function configReady() { return Boolean(process.env.SUPABASE_URL && (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY)) }

export function supabaseConfig() {
  const raw = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY
  if (!raw || !key) return { error: 'Authentication service is not configured.', status: 503 }
  let url
  try { url = new URL(raw) } catch { return { error: 'Authentication service configuration is invalid.', status: 503 } }
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) return { error: 'Authentication service must use HTTPS.', status: 503 }
  if (url.username || url.password || url.search || url.hash) return { error: 'Authentication service URL is invalid.', status: 503 }
  return { url: url.origin, key }
}

export async function authenticate(req) {
  const config = supabaseConfig()
  if (config.error) return config
  const token = cookies(req)[ACCESS_COOKIE]
  if (!token || token.length > 4096) return { error: 'Your session is missing or expired. Please sign in again.', status: 401 }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    try { verifyCsrf(req); checkBodySize(req) } catch (error) { return { error: error.message, status: error.status || 403 } }
  }
  try {
    const response = await fetch(`${config.url}/auth/v1/user`, {
      headers: { apikey: config.key, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (response.status === 401 || response.status === 403) return { error: 'Your session is invalid or expired.', status: 401 }
    if (!response.ok) return { error: 'Authentication service is temporarily unavailable.', status: 503 }
    const user = await response.json()
    if (!user?.id) return { error: 'Unable to identify the authenticated user.', status: 401 }

    {
      const payload = token.split('.')[1]
      let claims
      try { claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) } catch { claims = null }
      if (claims?.aal !== 'aal2') return { error: 'Multi-factor authentication is required for this workspace.', status: 403, mfaRequired: true }
    }

    const allowed = await rateLimit(req, 'api', token)
    if (allowed === null) return { error: 'Security rate-limit service is unavailable.', status: 503 }
    if (!allowed) return { error: 'Too many requests. Please wait before trying again.', status: 429 }
    return { user, token, ...config }
  } catch (error) {
    return { error: error?.name === 'TimeoutError' ? 'Authentication request timed out.' : 'Authentication service is unavailable.', status: 503 }
  }
}

export async function enforceActionRateLimit(req, auth, action, res) {
  let allowed
  try { allowed = await rateLimit(req, action, auth.token) } catch { allowed = null }
  if (allowed === null) return reply(res, 503, { error: 'Security rate-limit service is unavailable.' })
  if (!allowed) return reply(res, 429, { error: 'This action is temporarily rate-limited. Please wait and retry.' })
  return null
}

export async function databaseRequest(auth, table, { method = 'GET', query = '', body, prefer = 'return=representation' } = {}) {
  const response = await fetch(`${auth.url}/rest/v1/${table}${query ? `?${query}` : ''}`, {
    method,
    headers: {
      apikey: auth.key,
      Authorization: `Bearer ${auth.token}`,
      'Content-Type': 'application/json',
      Prefer: prefer,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(response.status >= 500 ? 'Database service is temporarily unavailable.' : 'The requested database operation was rejected.')
    error.status = response.status >= 500 ? 503 : response.status
    error.code = typeof data?.code === 'string' ? data.code : null
    throw error
  }
  return data
}

export function safeError(error) {
  return { error: error?.message || 'Unexpected backend error.' }
}
export function methodNotAllowed(res, allowed) {
  res.setHeader('Allow', allowed.join(', '))
  return reply(res, 405, { error: 'Method not allowed.' })
}
