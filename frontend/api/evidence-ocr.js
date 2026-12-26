import { authenticate, consumeRateLimit, databaseRequest, methodNotAllowed, reply, safeError, requireAal2 } from './_lib/supabase.js'

const MAX_BYTES = 25 * 1024 * 1024
const MAX_TEXT = 200000
const BUCKET = 'forensic-evidence'
const SUPPORTED = new Set(['application/pdf','image/jpeg','image/png','image/webp'])

async function fetchStoredEvidence(auth, path) {
  if (!path.startsWith(`${auth.user.id}/`) || path.split('/').includes('..')) throw Object.assign(new Error('Evidence file not found.'), { status: 404 })
  const url = `${auth.url}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`
  const response = await fetch(url, { headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}` } })
  if (!response.ok) throw Object.assign(new Error('Could not read the private evidence file.'), { status: response.status >= 500 ? 503 : 404 })
  const buffer = Buffer.from(await response.arrayBuffer())
  if (!buffer.length || buffer.length > MAX_BYTES) throw Object.assign(new Error('Evidence file exceeds the OCR processing limit.'), { status: 413 })
  return buffer
}

async function runOcr(buffer, mime, fileName) {
  const apiKey = process.env.OCR_SPACE_API_KEY
  if (!apiKey) throw Object.assign(new Error('OCR is not configured. Add OCR_SPACE_API_KEY to the server environment.'), { status: 503 })
  const form = new FormData()
  form.append('file', new Blob([buffer], { type: mime }), fileName)
  form.append('language', 'eng')
  form.append('isOverlayRequired', 'false')
  form.append('detectOrientation', 'true')
  form.append('scale', 'true')
  form.append('OCREngine', '2')
  const response = await fetch('https://api.ocr.space/parse/image', {
    method: 'POST', headers: { apikey: apiKey }, body: form, signal: AbortSignal.timeout(60000),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.IsErroredOnProcessing) throw Object.assign(new Error('The OCR provider could not process this document.'), { status: response.status >= 500 ? 503 : 422 })
  const pages = (data.ParsedResults || []).map((page, index) => {
    const pageText = String(page.ParsedText || '').trim()
    return pageText ? (mime === 'application/pdf' ? `[Page ${index + 1}]\\n${pageText}` : pageText) : ''
  }).filter(Boolean)
  return { text: pages.join('\\n\\n').slice(0, MAX_TEXT), method: 'ocr-space-engine-2', pageCount: (data.ParsedResults || []).length }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  try {
    if (!(await consumeRateLimit(auth, 'evidence'))) { res.setHeader('Retry-After', '60'); return reply(res, 429, { error: 'Too many requests. Please wait one minute.' }) }
    if (!(await requireAal2(auth))) return reply(res, 403, { error: 'AAL2 multi-factor authentication is required for this operation.' })
    const id = String(req.body?.id || '')
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return reply(res, 400, { error: 'A valid evidence id is required.' })
    const rows = await databaseRequest(auth, 'evidence_records', { query: `select=id,storage_path,file_name,mime_type,sha256&id=eq.${encodeURIComponent(id)}&archived_at=is.null` })
    const record = rows?.[0]
    if (!record?.storage_path || !record.file_name) return reply(res, 404, { error: 'Stored evidence file not found.' })
    if (!SUPPORTED.has(record.mime_type)) return reply(res, 415, { error: 'OCR supports PDF, JPEG, PNG and WebP files only.' })
    const buffer = await fetchStoredEvidence(auth, record.storage_path)
    const result = await runOcr(buffer, record.mime_type, record.file_name)
    const cleanText = result.text.replace(/\\u0000/g, '').slice(0, MAX_TEXT)
    const status = cleanText ? 'ocr_completed' : 'ocr_no_text'
    await databaseRequest(auth, 'evidence_records', { method: 'PATCH', query: `id=eq.${encodeURIComponent(id)}&archived_at=is.null`, body: { ocr_text: cleanText, ocr_status: status, extraction_method: result.method, extraction_completed_at: new Date().toISOString() } })
    await databaseRequest(auth, 'evidence_events', { method: 'POST', body: { owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: id, event_type: status, details: { method: result.method, characters: cleanText.length, pages: result.pageCount, source_sha256: record.sha256 || null, provider: 'OCR.space Engine 2' } } })
    return reply(res, 200, { text: cleanText, status, method: result.method, pages: result.pageCount, characters: cleanText.length })
  } catch (error) { return reply(res, error.status || 500, safeError(error)) }
}
