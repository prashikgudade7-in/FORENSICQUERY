import { authenticate, databaseRequest, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })

  try {
    const evidenceId = typeof req.query?.evidence_id === 'string' ? req.query.evidence_id : ''
    if (evidenceId && !idPattern.test(evidenceId)) {
      return reply(res, 400, { error: 'Evidence id is invalid.' })
    }
    const filters = ['select=id,evidence_id,actor_id,event_type,details,created_at', 'order=created_at.desc', 'limit=100']
    if (evidenceId) filters.push(`evidence_id=eq.${evidenceId}`)
    let evidenceEvents
    const chainFilters = [
      'select=id,evidence_id,actor_id,event_type,details,created_at,chain_sequence,previous_event_hash,event_hash',
      'order=created_at.desc',
      'limit=100',
    ]
    if (evidenceId) chainFilters.push(`evidence_id=eq.${evidenceId}`)
    try {
      evidenceEvents = await databaseRequest(auth, 'evidence_events', { query: chainFilters.join('&') })
    } catch (error) {
      if (!['PGRST204', '42703'].includes(error.code) && !/chain_sequence|previous_event_hash|event_hash|schema cache|does not exist/i.test(String(error.message))) throw error
      evidenceEvents = await databaseRequest(auth, 'evidence_events', { query: filters.join('&') })
    }
    const investigationEvents = evidenceId ? [] : await databaseRequest(auth, 'investigation_events', {
      query: 'select=id,investigation_id,actor_id,event_type,details,created_at&order=created_at.desc&limit=100',
    })
    const events = [
      ...(evidenceEvents || []).map(event => ({ ...event, scope: 'evidence' })),
      ...(investigationEvents || []).map(event => ({ ...event, evidence_id: null, scope: 'investigation' })),
    ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 100)
    return reply(res, 200, { events: events || [] })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
