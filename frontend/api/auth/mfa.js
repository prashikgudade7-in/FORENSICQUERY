import { cookies, verifyCsrf, checkBodySize, rateLimit, setSessionCookies, ensureCsrfCookie, applyApiHeaders } from '../_lib/security.js'
import { supabaseConfig, reply } from '../_lib/supabase.js'

const ACCESS_COOKIE = process.env.NODE_ENV === 'production' ? '__Host-fq_access' : 'fq_access'
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function aal(token) {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).aal || 'aal1' }
  catch { return 'aal1' }
}

export default async function handler(req, res) {
  applyApiHeaders(res)
  if (!['GET', 'POST'].includes(req.method)) return reply(res, 405, { error: 'Method not allowed.' })
  const config = supabaseConfig()
  if (config.error) return reply(res, config.status, { error: config.error })
  const token = cookies(req)[ACCESS_COOKIE]
  if (!token) return reply(res, 401, { error: 'Sign in before configuring multi-factor authentication.' })

  try {
    if (req.method === 'POST') { verifyCsrf(req); checkBodySize(req) }
    const userResponse = await fetch(`${config.url}/auth/v1/user`, {
      headers: { apikey: config.key, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    })
    if (!userResponse.ok) return reply(res, 401, { error: 'Your session is invalid or expired.' })
    const user = await userResponse.json()
    const limited = await rateLimit(req, 'mfa', user.id)
    if (limited === null) return reply(res, 503, { error: 'MFA protection is temporarily unavailable.' })
    if (!limited) return reply(res, 429, { error: 'Too many MFA requests. Wait before trying again.' })

    if (req.method === 'GET') {
      const response = await fetch(`${config.url}/auth/v1/factors`, {
        headers: { apikey: config.key, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) return reply(res, 503, { error: 'Could not retrieve MFA factors.' })
      const data = await response.json()
      const factors = (data.totp || []).map(f => ({ id: f.id, friendly_name: f.friendly_name, status: f.status, factor_type: f.factor_type }))
      return reply(res, 200, { factors, aal: aal(token), csrfToken: ensureCsrfCookie(req, res) })
    }

    const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
    if (input.action === 'enroll') {
      const response = await fetch(`${config.url}/auth/v1/factors`, {
        method: 'POST',
        headers: { apikey: config.key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ factor_type: 'totp', friendly_name: 'FORENSICQUERY authenticator' }),
        signal: AbortSignal.timeout(8000),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) return reply(res, 400, { error: 'Could not start authenticator enrollment.' })
      return reply(res, 201, { factorId: data.id, qrCode: data.totp?.qr_code, secret: data.totp?.secret })
    }

    if (!idPattern.test(input.factorId || '')) return reply(res, 400, { error: 'A valid MFA factor is required.' })
    const factorResponse = await fetch(`${config.url}/auth/v1/factors`, {
      headers: { apikey: config.key, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    })
    if (!factorResponse.ok) return reply(res, 503, { error: 'Could not verify MFA factor ownership.' })
    const factorData = await factorResponse.json()
    const owned = (factorData.totp || []).some(f => f.id === input.factorId)
    if (!owned) return reply(res, 404, { error: 'MFA factor was not found for this account.' })

    if (input.action === 'challenge') {
      const response = await fetch(`${config.url}/auth/v1/factors/${input.factorId}/challenge`, {
        method: 'POST',
        headers: { apikey: config.key, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.id) return reply(res, 400, { error: 'Could not create an authenticator challenge.' })
      return reply(res, 200, { challengeId: data.id })
    }

    if (input.action === 'verify') {
      if (!idPattern.test(input.challengeId || '') || !/^\d{6,8}$/.test(String(input.code || ''))) {
        return reply(res, 400, { error: 'Enter the current code from your authenticator app.' })
      }
      const response = await fetch(`${config.url}/auth/v1/factors/${input.factorId}/verify`, {
        method: 'POST',
        headers: { apikey: config.key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge_id: input.challengeId, code: String(input.code) }),
        signal: AbortSignal.timeout(8000),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.access_token || !data.refresh_token) return reply(res, 400, { error: 'The authenticator code was not accepted. Try the latest code.' })
      setSessionCookies(res, req, data)
      return reply(res, 200, { success: true, user: data.user, csrfToken: ensureCsrfCookie(req, res) })
    }

    return reply(res, 400, { error: 'Unsupported MFA action.' })
  } catch (error) {
    return reply(res, error.status || 503, { error: error.status ? error.message : 'MFA service is unavailable.' })
  }
}
