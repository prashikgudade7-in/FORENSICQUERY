import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from './_lib/supabase.js'
import { rateLimit } from './_lib/security.js'
import { generateGroundedAnswer } from './_lib/ai-gateway.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  const limited = await enforceActionRateLimit(req, auth, 'search', res)
  if (limited) return limited
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : ''
  if (question.length < 2 || question.length > 300) {
    return reply(res, 400, { error: 'Question must contain between 2 and 300 characters.' })
  }
  try {
    const results = await databaseRequest(auth, 'rpc/search_evidence', {
      method: 'POST',
      body: { p_query: question, p_limit: 8 },
    })
    try {
      const auditRows = (results || []).map(row => ({
        owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: row.evidence_id,
        event_type: 'viewed',
        details: { note: 'Evidence excerpt returned by source-retrieval Q&A.', question_length: question.length },
      }))
      if (auditRows.length) await databaseRequest(auth, 'evidence_events', { method: 'POST', body: auditRows })
    } catch { /* Retrieval remains available if audit storage is temporarily unavailable. */ }
    const sources = (results || []).map(row => ({
      id: row.evidence_id,
      name: row.evidence_name,
      fileName: row.file_name,
      type: row.evidence_type,
      sha256: row.sha256,
      excerpt: row.snippet,
      relevance: row.relevance,
      lineNumber: row.line_number == null ? null : Number(row.line_number),
      extractionMethod: row.extraction_method || 'metadata',
    }))
    const sourceRefs = sources.map(source => source.lineNumber ? `[${source.id}:L${source.lineNumber}]` : `[${source.id}]`).join(', ')
    let answer = sources.length
      ? `I found ${sources.length} indexed evidence record(s) matching your question. Sources: ${sourceRefs}. Excerpts may come from record metadata, native extraction or OCR; uploaded file content is indexed only after server-side verification. They are not, by themselves, proof of a conclusion. Compare the original files and surrounding context before drawing findings.`
      : 'No indexed evidence matched this question. Upload and process supported TXT, LOG, CSV, JSON, Markdown, XML, HTML, TSV, PDF, DOCX or XLSX files, or search using different terms. Scanned PDFs and images may require OCR. No conclusion can be established from the current index.'
    let mode = 'source-retrieval'
    let aiStatus = process.env.AI_GATEWAY_ENABLED === 'true' ? 'unavailable' : 'disabled'
    const model = process.env.AI_GATEWAY_MODEL
    const token = process.env.AI_GATEWAY_API_KEY || req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN
    if (sources.length && process.env.AI_GATEWAY_ENABLED === 'true' && model && token) {
      const allowed = await rateLimit(req, 'ai', auth.token).catch(() => null)
      if (allowed) {
        try {
          answer = await generateGroundedAnswer({ question, sources, token, model })
          mode = 'ai-grounded'
          aiStatus = 'enabled'
        } catch {
          aiStatus = 'unavailable'
        }
      } else {
        aiStatus = allowed === false ? 'rate-limited' : 'unavailable'
      }
    }
    return reply(res, 200, { question, answer, sources, mode, ai_status: aiStatus })
  } catch (error) {
    return reply(res, error.status || 503, safeError(error))
  }
}
