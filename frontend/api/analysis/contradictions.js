import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'
import { findPotentialContradictions } from '../_lib/analysis.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  const limited = await enforceActionRateLimit(req, auth, 'search', res)
  if (limited) return limited
  try {
    const records = await databaseRequest(auth, 'evidence_records', {
      query: 'select=id,name,file_name,sha256,extracted_text&processing_status=eq.processed&archived_at=is.null&order=created_at.desc&limit=20',
    })
    return reply(res, 200, { candidates: findPotentialContradictions(records || []), source_records: (records || []).length })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
