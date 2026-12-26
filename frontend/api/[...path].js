import { reply } from './_lib/supabase.js'
import health from '../server/routes/health.js'
import investigations from '../server/routes/investigations.js'
import evidence from '../server/routes/evidence.js'
import evidenceDownload from '../server/routes/evidence/download.js'
import evidencePreviewText from '../server/routes/evidence/preview-text.js'
import evidenceFinalize from '../server/routes/evidence/finalize.js'
import evidenceProcess from '../server/routes/evidence/process.js'
import evidenceSearch from '../server/routes/evidence/search.js'
import evidenceUploadIntent from '../server/routes/evidence/upload-intent.js'
import evidenceOcr from '../server/routes/evidence/ocr.js'
import evidenceVerify from '../server/routes/evidence/verify.js'
import evidenceChainVerify from '../server/routes/evidence/chain-verify.js'
import ask from '../server/routes/ask.js'
import audit from '../server/routes/audit.js'
import timeline from '../server/routes/analysis/timeline.js'
import contradictions from '../server/routes/analysis/contradictions.js'
import signin from '../server/routes/auth/signin.js'
import signup from '../server/routes/auth/signup.js'
import session from '../server/routes/auth/session.js'
import signout from '../server/routes/auth/signout.js'
import mfa from '../server/routes/auth/mfa.js'
import reportAudit from '../server/routes/reports/audit.js'

const routes = new Map([
  ['health', health],
  ['investigations', investigations],
  ['evidence', evidence],
  ['evidence/download', evidenceDownload],
  ['evidence/preview-text', evidencePreviewText],
  ['evidence/finalize', evidenceFinalize],
  ['evidence/process', evidenceProcess],
  ['evidence/search', evidenceSearch],
  ['evidence/upload-intent', evidenceUploadIntent],
  ['evidence/ocr', evidenceOcr],
  ['evidence/verify', evidenceVerify],
  ['evidence/chain-verify', evidenceChainVerify],
  ['ask', ask],
  ['audit', audit],
  ['analysis/timeline', timeline],
  ['analysis/contradictions', contradictions],
  ['auth/signin', signin],
  ['auth/signup', signup],
  ['auth/session', session],
  ['auth/signout', signout],
  ['auth/mfa', mfa],
  ['reports/audit', reportAudit],
])

export function resolveApiRoute(path) {
  return routes.get(String(path || '').replace(/^\/+|\/+$/g, '')) || null
}

export default async function handler(req, res) {
  let path = ''
  try {
    path = new URL(req.url || '/', 'http://localhost').pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '')
  } catch {
    path = ''
  }
  const route = resolveApiRoute(path)
  if (!route) return reply(res, 404, { error: 'API route was not found.' })
  return route(req, res)
}
