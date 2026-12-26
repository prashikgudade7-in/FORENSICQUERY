import { authenticate, databaseRequest, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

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

    const input = req.body || {}
    if (req.method === 'DELETE' || req.method === 'PATCH') {
      if (!idPattern.test(input.id || '')) return reply(res, 400, { error: 'A valid investigation id is required.' })
      if (req.method === 'DELETE') {
        await databaseRequest(auth, 'investigations', { method: 'DELETE', query: `id=eq.${encodeURIComponent(input.id)}`, prefer: 'return=minimal' })
        return reply(res, 200, { success: true })
      }
      if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 120) return reply(res, 400, { error: 'Title is required and must be 120 characters or fewer.' })
      const description = typeof input.description === 'string' ? input.description : ''
      if (description.length > 1000) return reply(res, 400, { error: 'Description must be 1,000 characters or fewer.' })
      const rows = await databaseRequest(auth, 'investigations', {
        method: 'PATCH',
        query: `id=eq.${encodeURIComponent(input.id)}`,
        body: { title: input.title.trim(), category: input.category || 'Digital forensics', status: input.status || 'Active', description: description.trim(), updated_at: new Date().toISOString() },
      })
      return reply(res, 200, { investigation: rows?.[0] || null })
    }

    if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 120) return reply(res, 400, { error: 'Title is required and must be 120 characters or fewer.' })
    const description = typeof input.description === 'string' ? input.description : ''
    if (description.length > 1000) return reply(res, 400, { error: 'Description must be 1,000 characters or fewer.' })
    const rows = await databaseRequest(auth, 'investigations', {
      method: 'POST',
      body: { owner_id: auth.user.id, title: input.title.trim(), category: input.category || 'Digital forensics', status: input.status || 'Active', description: description.trim() },
    })
    return reply(res, 201, { investigation: rows?.[0] })
  } catch (error) {
    return reply(res, error.status || 500, safeError(error))
  }
}
