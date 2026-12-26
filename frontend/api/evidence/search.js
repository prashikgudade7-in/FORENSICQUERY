import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  const limited = await enforceActionRateLimit(req, auth, 'search', res)
  if (limited) return limited
  const query = typeof req.query?.q === 'string' ? req.query.q.trim() : ''
  if (query.length < 2 || query.length > 300) {
    return reply(res, 400, { error: 'Search text must contain between 2 and 300 characters.' })
  }
  try {
    const results = await databaseRequest(auth, 'rpc/search_evidence', {
      method: 'POST',
      body: { p_query: query, p_limit: 25 },
    })
    try {
      const auditRows = (results || []).map(row => ({
        owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: row.evidence_id,
        event_type: 'viewed',
        details: { note: 'Evidence returned by full-text search.', query_length: query.length },
      }))
      if (auditRows.length) await databaseRequest(auth, 'evidence_events', { method: 'POST', body: auditRows })
    } catch { /* Search remains available if audit storage is temporarily unavailable. */ }
    return reply(res, 200, { query, results: results || [] })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
