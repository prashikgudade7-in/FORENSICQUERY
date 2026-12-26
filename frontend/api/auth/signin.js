import { supabaseConfig, reply } from '../_lib/supabase.js'
import { assertSameOrigin, checkBodySize, rateLimit, setSessionCookies, ensureCsrfCookie } from '../_lib/security.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed.' })
  try {
    assertSameOrigin(req); checkBodySize(req)
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !password || password.length > 128) {
      return reply(res, 400, { error: 'Enter a valid email address and password.' })
    }
    const limit = await rateLimit(req, 'signin', email)
    if (limit === null) return reply(res, 503, { error: 'Sign-in protection is temporarily unavailable.' })
    if (!limit) return reply(res, 429, { error: 'Too many sign-in attempts. Try again later.' })
    const config = supabaseConfig()
    if (config.error) return reply(res, config.status, { error: config.error })
    const response = await fetch(`${config.url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: config.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(8000),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok || !data.access_token || !data.refresh_token) return reply(res, response.status === 429 ? 429 : 401, { error: 'Email or password was not accepted.' })
    setSessionCookies(res, req, data)
    const csrfToken = ensureCsrfCookie(req, res)
    return reply(res, 200, { user: data.user, csrfToken })
  } catch (error) {
    return reply(res, error.status || 503, { error: error.status ? error.message : 'Sign-in service is unavailable.' })
  }
}
