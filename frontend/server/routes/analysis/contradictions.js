import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from '../_lib/supabase.js'
import { findPotentialContradictions } from '../_lib/analysis.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  const limited = await enforceActionRateLimit(req, auth, 'search', res)
  if (limited) return limited
  try {
    let records
    try {
      records = await databaseRequest(auth, 'evidence_records', {
        query: 'select=id,name,file_name,sha256,extracted_text,ocr_text,ocr_status&or=(processing_status.eq.processed,ocr_status.eq.ocr_completed)&archived_at=is.null&order=created_at.desc&limit=20',
      })
    } catch (error) {
      if (![400,404].includes(error.status) && !/ocr_text|ocr_status|schema cache|does not exist/i.test(String(error.message))) throw error
      records = await databaseRequest(auth, 'evidence_records', { query: 'select=id,name,file_name,sha256,extracted_text&archived_at=is.null&order=created_at.desc&limit=20', })
    }
    const sourceRecords = (records || []).filter(record => String(record.extracted_text || record.ocr_text || '').trim())
    const candidates = findPotentialContradictions(sourceRecords)
    let auditRecorded = true
    try {
      const auditRows = sourceRecords.map(record => ({
        owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: record.id,
        event_type: 'viewed',
        details: { note: 'Contradiction analysis returned indexed source content.' },
      }))
      if (auditRows.length) await databaseRequest(auth, 'evidence_events', { method: 'POST', body: auditRows })
    } catch { auditRecorded = false }
    return reply(res, 200, { candidates, source_records: sourceRecords.length, audit_recorded: auditRecorded })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
