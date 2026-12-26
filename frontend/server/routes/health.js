import { configReady, reply } from './_lib/supabase.js'

export default function handler(req, res) {
  if (req.method !== 'GET') return reply(res, 405, { error: 'Method not allowed.' })
  return reply(res, 200, {
    service: 'FORENSICQUERY API',
    status: 'online',
    databaseConfigured: configReady(),
    aiConfigured: process.env.AI_GATEWAY_ENABLED === 'true' && Boolean(process.env.AI_GATEWAY_MODEL) && Boolean(process.env.AI_GATEWAY_API_KEY || req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN),
    ocrConfigured: Boolean(process.env.OCR_SPACE_API_KEY),
    timestamp: new Date().toISOString(),
  })
}
