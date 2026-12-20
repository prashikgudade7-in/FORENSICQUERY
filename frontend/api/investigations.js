import { authenticate, databaseRequest, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

export default async function handler(req, res) {
  if (!['GET', 'POST'].includes(req.method)) return methodNotAllowed(res, ['GET', 'POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })

  try {
    if (req.method === 'GET') {
      const rows = await databaseRequest(auth, 'investigations', {
        query: 'select=id,title,category,status,description,created_at,updated_at&order=updated_at.desc',
      })
      return reply(res, 200, { investigations: rows })
    }

    const { title, category = 'Digital forensics', status = 'Active', description = '' } = req.body || {}
    if (typeof title !== 'string' || !title.trim() || title.length > 120) {
      return reply(res, 400, { error: 'Title is required and must be 120 characters or fewer.' })
    }
    if (typeof description !== 'string' || description.length > 1000) {
      return reply(res, 400, { error: 'Description must be 1,000 characters or fewer.' })
    }
    const rows = await databaseRequest(auth, 'investigations', {
      method: 'POST',
      body: { owner_id: auth.user.id, title: title.trim(), category, status, description: description.trim() },
    })
    return reply(res, 201, { investigation: rows?.[0] })
  } catch (error) {
    return reply(res, error.status || 500, safeError(error))
  }
}
