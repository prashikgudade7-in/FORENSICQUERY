const REQUEST_TIMEOUT_MS = 8000

const json = (res, status, body) => res.status(status).json(body)

export function reply(res, status, body) {
  return json(res, status, body)
}

function backendConfig() {
  const rawUrl = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY
  if (!rawUrl || !key) return { error: 'Backend is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in the server environment.', status: 503 }
  let parsed
  try { parsed = new URL(rawUrl) } catch { return { error: 'SUPABASE_URL must be a valid HTTPS URL.', status: 503 } }
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    return { error: 'SUPABASE_URL must use HTTPS.', status: 503 }
  }
  return { url: parsed.origin, key }
}

export function configReady() {
  return !backendConfig().error
}

function timedFetch(url, options = {}) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
}

export async function authenticate(req) {
  const config = backendConfig()
  if (config.error) return config
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token || token.length > 4096) return { error: 'A valid bearer access token is required.', status: 401 }
  try {
    const response = await timedFetch(`${config.url}/auth/v1/user`, {
      headers: { apikey: config.key, Authorization: `Bearer ${token}` },
    })
    if (response.status === 401 || response.status === 403) return { error: 'Session is invalid or expired.', status: 401 }
    if (!response.ok) return { error: 'Authentication service is temporarily unavailable.', status: 503 }
    const user = await response.json()
    if (!user?.id) return { error: 'Unable to identify the authenticated user.', status: 401 }
    return { user, token, ...config }
  } catch {
    return { error: 'Authentication service timed out or is unavailable.', status: 503 }
  }
}

export async function databaseRequest(auth, table, { method = 'GET', query = '', body, prefer = 'return=representation' } = {}) {
  const response = await timedFetch(`${auth.url}/rest/v1/${table}${query ? `?${query}` : ''}`, {
    method,
    headers: {
      apikey: auth.key,
      Authorization: `Bearer ${auth.token}`,
      'Content-Type': 'application/json',
      Prefer: prefer,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(response.status >= 500 ? 'Database service is temporarily unavailable.' : (data?.message || 'Database request was rejected.'))
    error.status = response.status >= 500 ? 503 : response.status
    throw error
  }
  return data
}

export function safeError(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return { error: 'The backend request timed out. Please retry.' }
  }
  return { error: error?.message || 'Unexpected backend error.' }
}

export function methodNotAllowed(res, allowed) {
  res.setHeader('Allow', allowed.join(', '))
  return reply(res, 405, { error: 'Method not allowed.' })
}
