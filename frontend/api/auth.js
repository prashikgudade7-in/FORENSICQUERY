import { reply, methodNotAllowed } from './_lib/supabase.js'

const ACCESS = '__Host-fq_access'
const REFRESH = '__Host-fq_refresh'
const MAX_AGE = 60 * 60 * 24 * 30

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(part => {
    const i = part.indexOf('=')
    if (i < 0) return ['', '']
    let value = part.slice(i + 1).trim()
    try { value = decodeURIComponent(value) } catch { value = '' }
    return [part.slice(0, i).trim(), value]
  }).filter(([key]) => key))
}
function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`
}
function setSession(res, session) {
  res.setHeader('Set-Cookie', [
    cookie(ACCESS, session.access_token, Math.max(60, Math.min(session.expires_in || 3600, 3600))),
    cookie(REFRESH, session.refresh_token, MAX_AGE),
  ])
}
function clearSession(res) {
  res.setHeader('Set-Cookie', [
    cookie(ACCESS, '', 0),
    cookie(REFRESH, '', 0),
  ])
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
async function authRequest(path, body) {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '')
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY
  if (!url || !key) throw Object.assign(new Error('Authentication service is not configured.'), { status: 503 })
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.supabase.co')) throw Object.assign(new Error('Invalid authentication service configuration.'), { status: 503 })
  const response = await fetch(`${url}/auth/v1/${path}`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = data.error_description || data.msg || data.message || data.error
    throw Object.assign(new Error(typeof detail === 'string' ? detail : 'Authentication failed.'), { status: response.status >= 500 ? 503 : response.status })
  }
  return data
}
async function getUser(accessToken) {
  const url = process.env.SUPABASE_URL.replace(/\/$/, '')
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY
  const response = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${accessToken}` } })
  if (!response.ok) return null
  return response.json()
}
export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) return methodNotAllowed(res, ['GET', 'POST'])
  if (!originAllowed(req) || req.headers['x-fq-csrf'] !== '1') return reply(res, 403, { error: 'Request origin or CSRF check failed.' })
  const jar = cookies(req)
  try {
    if (req.method === 'GET') {
      let access = jar[ACCESS]
      let user = access ? await getUser(access) : null
      if (!user && jar[REFRESH]) {
        const refreshed = await authRequest('token?grant_type=refresh_token', { refresh_token: jar[REFRESH] })
        if (refreshed.access_token && refreshed.refresh_token) {
          setSession(res, refreshed)
          access = refreshed.access_token
          user = refreshed.user || await getUser(access)
        }
      }
      if (!user) { clearSession(res); return reply(res, 200, { user: null }) }
      return reply(res, 200, { user })
    }
    const action = req.body?.action
    if (action === 'confirm') {
      const accessToken = String(req.body?.access_token || '')
      const refreshToken = String(req.body?.refresh_token || '')
      if (!accessToken || !refreshToken) return reply(res, 400, { error: 'The confirmation link is missing its session tokens. Request a new confirmation email.' })
      const user = await getUser(accessToken)
      if (!user?.id || !user.email_confirmed_at) return reply(res, 401, { error: 'Email confirmation could not be verified. Request a new confirmation email.' })
      setSession(res, { access_token: accessToken, refresh_token: refreshToken, expires_in: 3600 })
      return reply(res, 200, { user })
    }
    if (action === 'logout') {
      if (jar[ACCESS]) {
        const url = process.env.SUPABASE_URL.replace(/\/$/, '')
        const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY
        await fetch(`${url}/auth/v1/logout`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${jar[ACCESS]}` } }).catch(() => {})
      }
      clearSession(res)
      return reply(res, 200, { success: true })
    }
    let session
    if (action === 'signin') {
      session = await authRequest('token?grant_type=password', { email: String(req.body.email || '').trim().toLowerCase(), password: String(req.body.password || '') })
    } else if (action === 'signup') {
      const email = String(req.body.email || '').trim().toLowerCase()
      const password = String(req.body.password || '')
      if (password.length < 12 || password.length > 128) return reply(res, 400, { error: 'Use a password between 12 and 128 characters.' })
      const host = req.headers.host
      const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim()
      if (!host || !/^[a-z0-9.-]+(?::\d+)?$/i.test(host)) return reply(res, 400, { error: 'Could not determine the application URL for email confirmation.' })
      const redirectTo = `${proto}://${host}/auth/callback`
      session = await authRequest(`signup?redirect_to=${encodeURIComponent(redirectTo)}`, { email, password })
      if (!session.access_token || !session.refresh_token) return reply(res, 200, { needsEmailConfirmation: true })
    } else if (action === 'refresh') {
      if (!jar[REFRESH]) return reply(res, 401, { error: 'Session expired. Sign in again.' })
      session = await authRequest('token?grant_type=refresh_token', { refresh_token: jar[REFRESH] })
    } else {
      return reply(res, 400, { error: 'Unsupported authentication action.' })
    }
    if (!session.access_token || !session.refresh_token) return reply(res, 401, { error: 'Authentication did not return a valid session.' })
    setSession(res, session)
    return reply(res, 200, { user: session.user || null })
  } catch (error) {
    clearSession(res)
    const status = error.status || 503
    const safeMessage = status === 401
      ? 'Email or password is incorrect, or the session is invalid.'
      : status === 400 || status === 422
        ? (error.message || 'Check the email address and password requirements, then try again.')
        : 'Authentication service is temporarily unavailable.'
    return reply(res, status, { error: safeMessage })
  }
}
