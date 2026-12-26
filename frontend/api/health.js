import { configReady, reply } from './_lib/supabase.js'

export default function handler(req, res) {
  if (req.method !== 'GET') return reply(res, 405, { error: 'Method not allowed.' })
  return reply(res, 200, {
    service: 'FORENSICQUERY API',
    status: 'online',
    databaseConfigured: configReady(),
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    timestamp: new Date().toISOString(),
  })
}
