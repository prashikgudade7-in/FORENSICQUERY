import { authenticate, databaseRequest, enforceActionRateLimit, methodNotAllowed, reply, safeError } from './_lib/supabase.js'
import { rateLimit } from './_lib/security.js'
import { generateGroundedAnswer } from './_lib/ai-gateway.js'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SOURCE_STOP_WORDS = new Set(['the','and','for','with','from','this','that','was','were','has','have','had','into','what','when','where','which','who','how'])

function findSourceLine(text, snippet, question) {
  if (typeof text !== 'string' || !text) return { lineNumber: null, score: 0 }
  const highlighted = [...String(snippet || '').matchAll(/\[\[([^\]]+)\]\]/g)].map(match => match[1])
  const termSource = highlighted.length ? highlighted.join(' ') : String(snippet || '') + ' ' + question
  const terms = [...new Set((termSource.toLowerCase().match(/[a-z0-9]{3,}/g) || [])
    .filter(term => !SOURCE_STOP_WORDS.has(term)))].slice(0, 20)
  if (!terms.length) return { lineNumber: null, score: 0 }
  let bestScore = 0
  let lineNumber = null
  const lines = text.slice(0, 200000).split(/\r?\n/)
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].toLowerCase()
    const score = terms.reduce((total, term) => total + (line.includes(term) ? 1 : 0), 0)
    if (score > bestScore) {
      bestScore = score
      lineNumber = index + 1
    }
  }
  return { lineNumber, score: bestScore }
}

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
    const lineLookupIds = (results || [])
      .filter(row => !Number.isSafeInteger(Number(row.line_number)) || Number(row.line_number) < 1)
      .map(row => row.evidence_id)
      .filter(id => UUID_PATTERN.test(id || ''))
    let lineRecords = []
    if (lineLookupIds.length) {
      try {
        lineRecords = await databaseRequest(auth, 'evidence_records', {
          query: 'select=id,extracted_text,ocr_text,extraction_method&archived_at=is.null&id=in.(' + lineLookupIds.join(',') + ')',
        })
      } catch { /* Source IDs remain valid even when line-location lookup is unavailable. */ }
    }
    const lineRecordById = new Map((lineRecords || []).map(record => [record.id, record]))
    const sources = (results || []).map(row => {
      const detail = lineRecordById.get(row.evidence_id)
      const native = findSourceLine(detail?.extracted_text, row.snippet, question)
      const ocr = findSourceLine(detail?.ocr_text, row.snippet, question)
      const located = native.score >= ocr.score ? { ...native, method: 'native' } : { ...ocr, method: detail?.extraction_method || 'ocr' }
      const providedLine = Number.isSafeInteger(Number(row.line_number)) && Number(row.line_number) > 0 ? Number(row.line_number) : null
      return {
        id: row.evidence_id,
        name: row.evidence_name,
        fileName: row.file_name,
        type: row.evidence_type,
        sha256: row.sha256,
        excerpt: row.snippet,
        relevance: row.relevance,
        lineNumber: providedLine || located.lineNumber,
        extractionMethod: row.extraction_method || (providedLine ? 'indexed' : (located.lineNumber ? located.method : (detail?.extracted_text || detail?.ocr_text ? 'indexed-text' : 'metadata'))),
      }
    })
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
