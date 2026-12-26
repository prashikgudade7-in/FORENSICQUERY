import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const ACCESS_COOKIE = process.env.NODE_ENV === 'production' ? '__Host-fq_access' : 'fq_access'
const REFRESH_COOKIE = process.env.NODE_ENV === 'production' ? '__Host-fq_refresh' : 'fq_refresh'
const CSRF_COOKIE = 'fq_csrf'
const MAX_BODY_BYTES = 64 * 1024

export function cookies(req) {
  return Object.fromEntries(String(req.headers.cookie || '').split(';').map(part => {
    const index = part.indexOf('=')
    if (index < 0) return ['', '']
    const raw = part.slice(index + 1).trim()
    try { return [part.slice(0, index).trim(), decodeURIComponent(raw)] } catch { return [part.slice(0, index).trim(), ''] }
  }).filter(([key]) => key))
}

function cookieOptions(req, httpOnly, maxAge) {
  const secure = process.env.NODE_ENV === 'production'
  return `Path=/; SameSite=Lax; Max-Age=${maxAge}; ${httpOnly ? 'HttpOnly; ' : ''}${secure ? 'Secure; ' : ''}`
}

function appendSetCookies(res, cookiesToAppend) {
  const current = res.getHeader('Set-Cookie')
  const existing = Array.isArray(current) ? current : current ? [current] : []
  res.setHeader('Set-Cookie', [...existing, ...cookiesToAppend])
}

export function setSessionCookies(res, req, session) {
  const options = cookieOptions(req, true, Math.max(60, Math.min(Number(session.expires_in) || 3600, 86400)))
  const refreshOptions = cookieOptions(req, true, 60 * 60 * 24 * 30)
  appendSetCookies(res, [
    `${ACCESS_COOKIE}=${encodeURIComponent(session.access_token)}; ${options}`,
    `${REFRESH_COOKIE}=${encodeURIComponent(session.refresh_token)}; ${refreshOptions}`,
  ])
}

export function clearSessionCookies(res, req) {
  const expired = cookieOptions(req, true, 0)
  appendSetCookies(res, [
    `${ACCESS_COOKIE}=; ${expired}`,
    `${REFRESH_COOKIE}=; ${expired}`,
  ])
}

export function ensureCsrfCookie(req, res) {
  const existing = cookies(req)[CSRF_COOKIE]
  const token = existing && /^[a-f0-9]{64}$/.test(existing) ? existing : randomBytes(32).toString('hex')
  if (token !== existing) {
    const secure = process.env.NODE_ENV === 'production'
    const current = res.getHeader('Set-Cookie')
    const values = Array.isArray(current) ? current : current ? [current] : []
    values.push(`${CSRF_COOKIE}=${token}; Path=/; SameSite=Lax; Max-Age=86400; ${secure ? 'Secure; ' : ''}`)
    res.setHeader('Set-Cookie', values)
  }
  return token
}

export function assertSameOrigin(req) {
  const origin = req.headers.origin
  let allowed = []
  if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL) {
    allowed = [`https://${process.env.VERCEL_URL.replace(/^https?:\\/\\//, '').replace(/\\/$/, '')}`]
  } else if (process.env.APP_ORIGIN) {
    allowed = [process.env.APP_ORIGIN.replace(/\\/$/, '')]
  } else if (process.env.NODE_ENV !== 'production') {
    allowed = ['http://127.0.0.1:5173', 'http://localhost:5173']
  }
  if (!origin || !allowed.includes(origin)) {
    const error = new Error('Request origin is not allowed.')
    error.status = 403
    throw error
  }
}

export function verifyCsrf(req) {
  assertSameOrigin(req)
  const cookie = cookies(req)[CSRF_COOKIE] || ''
  const header = String(req.headers['x-csrf-token'] || '')
  if (!cookie || !header || cookie.length !== header.length ||
      !timingSafeEqual(Buffer.from(cookie), Buffer.from(header))) {
    const error = new Error('CSRF validation failed. Refresh the page and retry.')
    error.status = 403
    throw error
  }
}

export function checkBodySize(req) {
  const length = Number(req.headers['content-length'] || 0)
  const actual = Buffer.byteLength(JSON.stringify(req.body ?? null))
  if (!Number.isFinite(length) || length > MAX_BODY_BYTES || actual > MAX_BODY_BYTES) {
    const error = new Error('Request body exceeds the allowed size.')
    error.status = 413
    throw error
  }
}

export async function rateLimit(req, action, identity = '') {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY
  if (!url || !key) return false
  const ip = String(req.headers['x-vercel-forwarded-for'] || req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim()
  const rateKey = createHash('sha256').update(`${action}: ${ip}: ${identity.toLowerCase()}`).digest('hex')
  const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/consume_auth_rate_limit`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_rate_key: rateKey, p_limit: action === 'signin' ? 8 : action === 'signup' ? 5 : action === 'upload' ? 10 : action === 'ai' ? 5 : action === 'process' ? 20 : action === 'download' ? 30 : action === 'search' ? 60 : action === 'report' ? 5 : 120, p_window_seconds: action === 'signin' ? 900 : action === 'signup' ? 3600 : action === 'upload' || action === 'process' || action === 'download' ? 3600 : 60 }),
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) return null
  return response.json()
}

export function applyApiHeaders(res) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
}
