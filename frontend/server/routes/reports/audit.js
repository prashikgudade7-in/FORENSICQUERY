import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  const limited = await enforceActionRateLimit(req, auth, 'report', res)
  if (limited) return limited
  const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
  const counts = ['investigation_count','evidence_count','timeline_count','contradiction_count']
  const reportType = input.report_type || 'print'
  const reportSha256 = input.report_sha256
  if (reportSha256 != null && (typeof reportSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(reportSha256))) return reply(res, 400, { error: 'Report SHA-256 is invalid.' })
  if (!['print','json'].includes(reportType)) return reply(res, 400, { error: 'Report type is invalid.' })
  if (counts.some(key => !Number.isSafeInteger(input[key]) || input[key] < 0 || input[key] > 1000)) {
    return reply(res, 400, { error: 'Report counts are invalid.' })
  }
  try {
    const rows = await databaseRequest(auth, 'investigation_events', {
      method: 'POST',
      body: {
        owner_id: auth.user.id,
        actor_id: auth.user.id,
        investigation_id: null,
        event_type: 'report_generated',
        details: {
          investigation_count: input.investigation_count,
          evidence_count: input.evidence_count,
          timeline_count: input.timeline_count,
          contradiction_count: input.contradiction_count,
          report_type: reportType,
          ...(reportSha256 ? { report_sha256: reportSha256.toLowerCase() } : {}),
        },
      },
    })
    return reply(res, 201, { event: rows?.[0] || null })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
