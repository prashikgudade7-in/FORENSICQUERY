import { supabaseConfig, reply } from '../_lib/supabase.js'
import { cookies, ensureCsrfCookie, setSessionCookies, clearSessionCookies } from '../_lib/security.js'

const ACCESS_COOKIE = process.env.NODE_ENV === 'production' ? '__Host-fq_access' : 'fq_access'
const REFRESH_COOKIE = process.env.NODE_ENV === 'production' ? '__Host-fq_refresh' : 'fq_refresh'

function assuranceLevel(token) {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).aal || 'aal1' }
  catch { return 'aal1' }
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return reply(res, 405, { error: 'Method not allowed.' })
  const csrfToken = ensureCsrfCookie(req, res)
  const config = supabaseConfig()
  if (config.error) return reply(res, config.status, { user: null, csrfToken })
  const jar = cookies(req)
  let access = jar[ACCESS_COOKIE]
  const refresh = jar[REFRESH_COOKIE]
  try {
    let user = null
    if (access) {
      const check = await fetch(`${config.url}/auth/v1/user`, {
        headers: { apikey: config.key, Authorization: `Bearer ${access}` },
        signal: AbortSignal.timeout(8000),
      })
      if (check.ok) user = await check.json()
    }
    if (!user?.id && refresh) {
      const response = await fetch(`${config.url}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: config.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
        signal: AbortSignal.timeout(8000),
      })
      const data = await response.json().catch(() => ({}))
      if (response.ok && data.access_token && data.refresh_token) {
        setSessionCookies(res, req, data)
        access = data.access_token
        user = data.user
      } else clearSessionCookies(res, req)
    }
    if (!user?.id || !access) return reply(res, 200, { user: null, csrfToken })

    const aal = assuranceLevel(access)
    let hasVerifiedFactor = false
    if (process.env.REQUIRE_MFA === 'true') {
      const factorResponse = await fetch(`${config.url}/auth/v1/factors`, {
        headers: { apikey: config.key, Authorization: `Bearer ${access}` },
        signal: AbortSignal.timeout(8000),
      })
      if (!factorResponse.ok) return reply(res, 503, { error: 'Could not check multi-factor enrollment.' })
      const factorData = await factorResponse.json()
      hasVerifiedFactor = (factorData.totp || []).some(f => f.status === 'verified')
    }
    const mfaRequired = process.env.REQUIRE_MFA === 'true' && aal !== 'aal2'
    return reply(res, 200, { user, csrfToken, aal, mfaRequired, mfaSetupRequired: mfaRequired && !hasVerifiedFactor })
  } catch {
    return reply(res, 503, { error: 'Session service is temporarily unavailable.' })
  }
}
