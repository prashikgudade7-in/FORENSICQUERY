import { supabaseConfig, reply } from '../_lib/supabase.js'
import { cookies, verifyCsrf, clearSessionCookies } from '../_lib/security.js'

const ACCESS_COOKIE = process.env.NODE_ENV === 'production' ? '__Host-fq_access' : 'fq_access'

export default async function handler(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { error: 'Method not allowed.' })
  try {
    verifyCsrf(req)
    const token = cookies(req)[ACCESS_COOKIE]
    const config = supabaseConfig()
    if (token && !config.error) {
      await fetch(`${config.url}/auth/v1/logout`, {
        method: 'POST',
        headers: { apikey: config.key, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5000),
      }).catch(() => null)
    }
    clearSessionCookies(res, req)
    return reply(res, 200, { success: true })
  } catch (error) {
    return reply(res, error.status || 503, { error: error.status ? error.message : 'Sign-out service is unavailable.' })
  }
}
