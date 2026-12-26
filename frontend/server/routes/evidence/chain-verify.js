import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  const limited = await enforceActionRateLimit(req, auth, 'search', res)
  if (limited) return limited
  try {
    const verified = await databaseRequest(auth, 'rpc/verify_evidence_event_chain', { method: 'POST', body: {} })
    return reply(res, 200, { verified: verified === true, scope: 'authenticated-owner-events' })
  } catch (error) {
    if (error.status === 404 || error.status === 400) return reply(res, 409, { error: 'Custody chain verification is not configured. Apply the approved chain-of-custody migration first.' })
    return reply(res, error.status || 503, safeError(error))
  }
}
