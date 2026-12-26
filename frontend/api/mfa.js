import { authenticate, consumeRateLimit, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

const ACCESS = '__Host-fq_access'
const REFRESH = '__Host-fq_refresh'
const MAX_AGE = 60 * 60 * 24 * 30

function cookie(name, value, maxAge) {
  return name + '=' + encodeURIComponent(value) + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + maxAge
}
function setSession(res, session) {
  res.setHeader('Set-Cookie', [
    cookie(ACCESS, session.access_token, Math.max(60, Math.min(session.expires_in || 3600, 3600))),
    cookie(REFRESH, session.refresh_token, MAX_AGE),
  ])
}
async function refreshAfterMfa(auth) {
  if (!auth.refreshToken) throw Object.assign(new Error('The MFA session could not be refreshed. Sign in again.'), { status: 401 })
  const response = await fetch(auth.url + '/auth/v1/token?grant_type=refresh_token', {
    method: 'POST',
    headers: { apikey: auth.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: auth.refreshToken }),
  })
  const session = await response.json().catch(() => ({}))
  if (!response.ok || !session.access_token || !session.refresh_token) throw Object.assign(new Error('The MFA session could not be upgraded.'), { status: 401 })
  return session
}

async function authCall(auth, path, method = 'GET', body) {
  const response = await fetch(`${auth.url}/auth/v1/${path}`, {
    method,
    headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(data.msg || data.message || 'MFA request was rejected.'), { status: response.status >= 500 ? 503 : 400 })
  return data
}

export default async function handler(req, res) {
  if (!['GET', 'POST', 'DELETE'].includes(req.method)) return methodNotAllowed(res, ['GET', 'POST', 'DELETE'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  try {
    if (!(await consumeRateLimit(auth, 'evidence'))) { res.setHeader('Retry-After', '60'); return reply(res, 429, { error: 'Too many requests. Please wait one minute.' }) }
    if (req.method === 'GET') {
      const [factors, assurance] = await Promise.all([authCall(auth, 'factors'), authCall(auth, 'aal')])
      return reply(res, 200, { factors: factors.all || [...(factors.totp || []), ...(factors.phone || [])], currentLevel: assurance.currentLevel || 'aal1', nextLevel: assurance.nextLevel || 'aal1' })
    }
    const action = String(req.body?.action || '')
    const factorId = String(req.body?.factorId || '')
    if (action === 'enroll') {
      const data = await authCall(auth, 'factors', 'POST', { factor_type: 'totp', friendly_name: 'FORENSICQUERY authenticator' })
      return reply(res, 201, { factor: data })
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(factorId)) return reply(res, 400, { error: 'A valid MFA factor id is required.' })
    if (action === 'challenge') {
      const data = await authCall(auth, `factors/${encodeURIComponent(factorId)}/challenge`, 'POST', {})
      return reply(res, 200, { challenge: data })
    }
    if (action === 'verify') {
      const challengeId = String(req.body?.challengeId || '')
      const code = String(req.body?.code || '').replace(/\s/g, '')
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(challengeId) || !/^\d{6}$/.test(code)) return reply(res, 400, { error: 'Enter the current authenticator code.' })
      const verified = await authCall(auth, `factors/${encodeURIComponent(factorId)}/verify`, 'POST', { challenge_id: challengeId, code })
      const session = verified.access_token && verified.refresh_token ? verified : await refreshAfterMfa(auth)
      setSession(res, session)
      const assurance = await authCall({ ...auth, token: session.access_token }, 'aal')
      if (assurance.currentLevel !== 'aal2') throw Object.assign(new Error('The authenticator did not upgrade this session to AAL2.'), { status: 403 })
      return reply(res, 200, { verified: true, currentLevel: assurance.currentLevel, nextLevel: assurance.nextLevel || 'aal2' })
    }
    if (action === 'unenroll' && req.method === 'DELETE') {
      await authCall(auth, `factors/${encodeURIComponent(factorId)}`, 'DELETE')
      return reply(res, 200, { success: true })
    }
    return reply(res, 400, { error: 'Unsupported MFA action.' })
  } catch (error) { return reply(res, error.status || 500, safeError(error)) }
}
