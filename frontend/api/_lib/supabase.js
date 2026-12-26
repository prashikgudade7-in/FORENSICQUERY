const json = (res, status, body) => res.status(status).json(body)

export function reply(res, status, body) {
  return json(res, status, body)
}

export function configReady() {
  return Boolean(process.env.SUPABASE_URL && (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY))
}

export async function authenticate(req) {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY
  if (!url || !key) return { error: 'Backend is not configured. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in the server environment.', status: 503 }
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) return { error: 'A valid bearer access token is required.', status: 401 }
  const response = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, {
    headers: { apikey: key, Authorization: `Bearer ${token}` },
  })
  if (!response.ok) return { error: 'Session is invalid or expired.', status: 401 }
  const user = await response.json()
  if (!user?.id) return { error: 'Unable to identify the authenticated user.', status: 401 }
  return { user, token, url: url.replace(/\/$/, ''), key }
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
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(data?.message || data?.hint || 'Database request failed.')
    error.status = response.status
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
