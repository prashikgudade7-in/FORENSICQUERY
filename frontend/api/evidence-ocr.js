import { authenticate, consumeRateLimit, databaseRequest, methodNotAllowed, reply, safeError } from './_lib/supabase.js'

const MAX_BYTES = 25 * 1024 * 1024
const MAX_TEXT = 200000
const BUCKET = 'forensic-evidence'
const IMAGE_TYPES = new Set(['image/jpeg','image/png','image/webp'])
const PDF_TYPE = 'application/pdf'

async function fetchStoredEvidence(auth, path) {
  if (!path.startsWith(`${auth.user.id}/`) || path.includes('..')) throw Object.assign(new Error('Evidence file not found.'), { status: 404 })
  const url = `${auth.url}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`
  const response = await fetch(url, { headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}` } })
  if (!response.ok) throw Object.assign(new Error('Could not read the private evidence file.'), { status: response.status >= 500 ? 503 : 404 })
  const buffer = Buffer.from(await response.arrayBuffer())
  if (!buffer.length || buffer.length > MAX_BYTES) throw Object.assign(new Error('Evidence file exceeds the OCR processing limit.'), { status: 413 })
  return buffer
}

async function cloudflareRequest(path, options) {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID
  const token = process.env.CLOUDFLARE_API_TOKEN
  if (!account || !token) throw Object.assign(new Error('OCR is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to the server environment.'), { status: 503 })
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/${path}`, {
    ...options, signal: AbortSignal.timeout(60000),
    headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.success === false) throw Object.assign(new Error('The OCR provider could not process this file.'), { status: response.status >= 500 ? 503 : 422 })
  return data
}

async function extractWithCloudflare(buffer, mime, fileName) {
  if (mime === PDF_TYPE) {
    const form = new FormData()
    form.append('files', new Blob([buffer], { type: mime }), fileName)
    form.append('conversionOptions', JSON.stringify({ output: { format: 'text' }, pdf: { metadata: false } }))
    const data = await cloudflareRequest('tomarkdown', { method: 'POST', body: form })
    const result = data.result?.[0]
    if (!result || result.format === 'error') throw Object.assign(new Error('PDF OCR or text conversion failed.'), { status: 422 })
    return { text: String(result.data || '').slice(0, MAX_TEXT), method: 'cloudflare-pdf-conversion' }
  }
  if (!IMAGE_TYPES.has(mime)) throw Object.assign(new Error('OCR supports PDF, JPEG, PNG and WebP files.'), { status: 415 })
  const data = await cloudflareRequest('run/@cf/google/gemma-4-26b-a4b-it', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      image: buffer.toString('base64'),
      prompt: 'Transcribe all visible text in this image exactly. Preserve reading order, line breaks, punctuation, numbers and labels. Do not summarize, interpret, infer missing words, or describe the image. Mark unreadable portions as [illegible]. If there is no visible text, return exactly: [NO TEXT FOUND].',
      max_tokens: 4096, temperature: 0,
    }),
  })
  const response = data.result?.response || data.result?.choices?.[0]?.message?.content || ''
  return { text: String(response).trim().slice(0, MAX_TEXT), method: 'cloudflare-gemma-4-vision-ocr' }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST'])
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  try {
    if (!(await consumeRateLimit(auth, 'evidence'))) { res.setHeader('Retry-After', '60'); return reply(res, 429, { error: 'Too many requests. Please wait one minute.' }) }
    const id = String(req.body?.id || '')
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return reply(res, 400, { error: 'A valid evidence id is required.' })
    const rows = await databaseRequest(auth, 'evidence_records', { query: `select=id,storage_path,file_name,mime_type,sha256&id=eq.${encodeURIComponent(id)}&archived_at=is.null` })
    const record = rows?.[0]
    if (!record?.storage_path || !record.file_name) return reply(res, 404, { error: 'Stored evidence file not found.' })
    if (record.mime_type !== PDF_TYPE && !IMAGE_TYPES.has(record.mime_type)) return reply(res, 415, { error: 'OCR supports PDF, JPEG, PNG and WebP files only.' })
    const buffer = await fetchStoredEvidence(auth, record.storage_path)
    const { text, method } = await extractWithCloudflare(buffer, record.mime_type, record.file_name)
    const cleanText = text.replace(/\u0000/g, '').slice(0, MAX_TEXT)
    const status = cleanText && cleanText !== '[NO TEXT FOUND]' ? 'ocr_completed' : 'ocr_no_text'
    await databaseRequest(auth, 'evidence_records', { method: 'PATCH', query: `id=eq.${encodeURIComponent(id)}&archived_at=is.null`, body: { ocr_text: cleanText, ocr_status: status, extraction_method: method, extraction_completed_at: new Date().toISOString() } })
    await databaseRequest(auth, 'evidence_events', { method: 'POST', body: { owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: id, event_type: status, details: { method, characters: cleanText.length, source_sha256: record.sha256 || null, provider: 'Cloudflare Workers AI' } } })
    return reply(res, 200, { text: cleanText, status, method, characters: cleanText.length })
  } catch (error) { return reply(res, error.status || 500, safeError(error)) }
}
