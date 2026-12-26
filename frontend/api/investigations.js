import { authenticate, databaseRequest, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const categories = new Set(['Digital forensics', 'Document analysis', 'Timeline analysis', 'Incident review', 'Other'])
const statuses = new Set(['Active', 'In review', 'Evidence pending', 'Closed'])

async function recordInvestigationEvent(auth, investigationId, eventType, details = {}) {
  try {
    await databaseRequest(auth, 'investigation_events', {
      method: 'POST',
      body: {
        owner_id: auth.user.id,
        actor_id: auth.user.id,
        investigation_id: investigationId,
        event_type: eventType,
        details,
      },
    })
    return true
  } catch {
    return false
  }
}

export default async function handler(req, res) {
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method)) return methodNotAllowed(res, ['GET', 'POST', 'PATCH', 'DELETE'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })

  try {
    if (req.method === 'GET') {
      const rows = await databaseRequest(auth, 'investigations', {
        query: 'select=id,title,category,status,description,created_at,updated_at&order=updated_at.desc',
      })
      return reply(res, 200, { investigations: rows })
    }

    const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
    if (req.method === 'DELETE' || req.method === 'PATCH') {
      if (!idPattern.test(input.id || '')) return reply(res, 400, { error: 'A valid investigation id is required.' })
      if (req.method === 'DELETE') {
        const linkedEvidence = await databaseRequest(auth, 'evidence_records', {
          query: `select=id&investigation_id=eq.${input.id}&limit=1`,
        })
        if (linkedEvidence?.length) {
          return reply(res, 409, { error: 'This investigation still has linked evidence records, including archived records. Reassign or unlink every linked evidence record before deleting the investigation.' })
        }
        const deleted = await databaseRequest(auth, 'investigations', { method: 'DELETE', query: `id=eq.${input.id}`, prefer: 'return=representation' })
        if (!deleted?.length) return reply(res, 404, { error: 'Investigation was not found.' })
        const auditRecorded = await recordInvestigationEvent(auth, null, 'deleted', { target_investigation_id: input.id, title: deleted[0].title })
        return reply(res, 200, { success: true, audit_recorded: auditRecorded })
      }
    }

    if (typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 120) {
      return reply(res, 400, { error: 'Title is required and must be 120 characters or fewer.' })
    }
    const description = typeof input.description === 'string' ? input.description.trim() : ''
    if (description.length > 1000) return reply(res, 400, { error: 'Description must be 1,000 characters or fewer.' })
    const category = input.category || 'Digital forensics'
    const status = input.status || 'Active'
    if (!categories.has(category) || !statuses.has(status)) return reply(res, 400, { error: 'Category or status is not supported.' })

    const values = { title: input.title.trim(), category, status, description, updated_at: new Date().toISOString() }
    if (req.method === 'PATCH') {
      const rows = await databaseRequest(auth, 'investigations', {
        method: 'PATCH', query: `id=eq.${input.id}`, body: values,
      })
      if (!rows?.[0]) return reply(res, 404, { error: 'Investigation was not found.' })
      const auditRecorded = await recordInvestigationEvent(auth, rows[0].id, 'updated', { title: rows[0].title })
      return reply(res, 200, { investigation: rows[0], audit_recorded: auditRecorded })
    }
    const rows = await databaseRequest(auth, 'investigations', {
      method: 'POST', body: { ...values, owner_id: auth.user.id },
    })
    const auditRecorded = rows?.[0] ? await recordInvestigationEvent(auth, rows[0].id, 'created', { title: rows[0].title }) : false
    return reply(res, 201, { investigation: rows?.[0], audit_recorded: auditRecorded })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
