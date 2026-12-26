import { authenticate, consumeRateLimit, databaseRequest, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })

  try {
    if (!(await consumeRateLimit(auth, 'evidence'))) {
      res.setHeader('Retry-After', '60')
      return reply(res, 429, { error: 'Too many requests. Please wait one minute and try again.' })
    }
    // RLS restricts this query to the authenticated user's own audit events.
    let events
    try {
      events = await databaseRequest(auth, 'evidence_events', { query: 'select=id,evidence_id,actor_id,event_type,details,created_at,chain_sequence,previous_event_hash,event_hash&order=created_at.desc&limit=100' })
    } catch (error) {
      if (!/chain_sequence|previous_event_hash|event_hash|schema cache|does not exist/i.test(String(error.message))) throw error
      events = await databaseRequest(auth, 'evidence_events', { query: 'select=id,evidence_id,actor_id,event_type,details,created_at&order=created_at.desc&limit=100' })
    }
    return reply(res, 200, { events: events || [] })
  } catch (error) {
    return reply(res, error.status || 500, safeError(error))
  }
}
