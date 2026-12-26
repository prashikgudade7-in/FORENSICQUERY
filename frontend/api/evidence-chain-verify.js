import { authenticate, consumeRateLimit, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  try {
    if (!(await consumeRateLimit(auth, 'evidence'))) { res.setHeader('Retry-After', '60'); return reply(res, 429, { error: 'Too many requests. Please wait one minute.' }) }
    const response = await fetch(`${auth.url}/rest/v1/rpc/verify_evidence_event_chain`, {
      method: 'POST',
      headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
    if (!response.ok) throw Object.assign(new Error('Custody chain verification is not available. Apply the latest database migration first.'), { status: response.status >= 500 ? 503 : 409 })
    return reply(res, 200, { verified: (await response.json()) === true })
  } catch (error) { return reply(res, error.status || 500, safeError(error)) }
}
