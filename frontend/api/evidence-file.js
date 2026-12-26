import { createHash, randomUUID } from 'node:crypto'
import { extractEvidenceText } from './_lib/extract-text.js'
import { authenticate, consumeRateLimit, databaseRequest, methodNotAllowed, reply, safeError, requireAal2 } from './_lib/supabase.js'

export const config = { api: { bodyParser: false } }
const BUCKET = 'forensic-evidence'
export const MAX_BYTES = 25 * 1024 * 1024
export const TYPES = {
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.log': 'text/plain', '.csv': 'text/csv',
  '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4', '.zip': 'application/zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}
function originAllowed(req) {
  const origin = req.headers.origin, host = req.headers.host
  const proto = req.headers['x-forwarded-proto'] || (host?.startsWith('localhost') ? 'http' : 'https')
  return Boolean(origin && host && origin === `${proto}://${host}`)
}
export function cleanName(value) {
  try { value = decodeURIComponent(String(value || '')) } catch { return null }
  if (typeof value !== 'string' || !value || value.length > 180 || value === '.' || value === '..' ||
      /[\\/\\\\\x00-\x1f\x7f]/.test(value)) return null
  return value.normalize('NFKC').replace(/[^a-zA-Z0-9._ -]/g, '_')
}
async function readLimited(req) {
  const chunks = []; let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BYTES) throw Object.assign(new Error('File exceeds the 25 MB limit.'), { status: 413 })
    chunks.push(chunk)
  }
  if (!size) throw Object.assign(new Error('Empty files cannot be uploaded.'), { status: 400 })
  return Buffer.concat(chunks, size)
}
export function validContent(buffer, ext) {
  const starts = (...bytes) => bytes.every((byte, i) => buffer[i] === byte)
  if (ext === '.pdf') return buffer.subarray(0, 5).toString() === '%PDF-'
  if (ext === '.png') return starts(0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a)
  if (ext === '.jpg' || ext === '.jpeg') return starts(0xff,0xd8,0xff)
  if (ext === '.webp') return buffer.subarray(0,4).toString() === 'RIFF' && buffer.subarray(8,12).toString() === 'WEBP'
  if (ext === '.wav') return buffer.subarray(0,4).toString() === 'RIFF' && buffer.subarray(8,12).toString() === 'WAVE'
  if (ext === '.mp3') return buffer.subarray(0,3).toString() === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
  if (ext === '.mp4') return buffer.subarray(4,8).toString() === 'ftyp'
  if (['.zip','.docx','.xlsx'].includes(ext)) return starts(0x50,0x4b,0x03,0x04) || starts(0x50,0x4b,0x05,0x06) || starts(0x50,0x4b,0x07,0x08)
  if (['.txt','.log','.csv','.json'].includes(ext)) {
    if (buffer.includes(0)) return false
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
      if (ext === '.json') JSON.parse(text)
      return true
    } catch { return false }
  }
  return false
}
async function storageRequest(auth, path, options = {}) {
  const response = await fetch(`${auth.url}/storage/v1/${path}`, {
    ...options,
    headers: { apikey: auth.key, Authorization: `Bearer ${auth.token}`, ...(options.headers || {}) },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error('Private evidence storage rejected the request.'), { status: response.status >= 500 ? 503 : response.status })
  return data
}
export default async function handler(req, res) {
  if (!['POST'].includes(req.method)) return methodNotAllowed(res, ['POST'])
  if (!originAllowed(req) || req.headers['x-fq-csrf'] !== '1') return reply(res, 403, { error: 'Request origin or CSRF check failed.' })
  const auth = await authenticate(req)
  if (auth.error) return reply(res, auth.status, { error: auth.error })
  try {
    if (!(await consumeRateLimit(auth, 'evidence'))) {
      res.setHeader('Retry-After', '60')
      return reply(res, 429, { error: 'Too many requests. Please wait one minute and try again.' })
    }
    if (!(await requireAal2(auth))) return reply(res, 403, { error: 'AAL2 multi-factor authentication is required for this operation.' })
    const id = String(req.headers['x-fq-evidence-id'] || '')
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return reply(res, 400, { error: 'A valid evidence record is required.' })
    const rows = await databaseRequest(auth, 'evidence_records', { query: `select=id,storage_path& id=eq.${encodeURIComponent(id)}&archived_at=is.null`.replace('& ', '&') })
    if (!rows?.[0]) return reply(res, 404, { error: 'Evidence record not found.' })
    if (rows[0].storage_path) return reply(res, 409, { error: 'This record already has a stored file. Create a new evidence version instead.' })
    const fileName = cleanName(req.headers['x-fq-file-name'])
    if (!fileName) return reply(res, 400, { error: 'Invalid file name.' })
    const ext = fileName.slice(fileName.lastIndexOf('.')).toLowerCase()
    if (!Object.hasOwn(TYPES, ext)) return reply(res, 400, { error: 'Unsupported file extension.' })
    const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
    if (mime !== TYPES[ext]) return reply(res, 400, { error: 'File type does not match its extension.' })
    const buffer = await readLimited(req)
    if (!validContent(buffer, ext)) return reply(res, 415, { error: 'File content does not match the declared file type or is not valid UTF-8 text.' })
    const sha256 = createHash('sha256').update(buffer).digest('hex')
    let extraction = { text: '', status: 'not_supported', format: ext }
    try { extraction = extractEvidenceText(buffer, ext) } catch { extraction = { text: '', status: 'extraction_failed', format: ext } }
    const path = `${auth.user.id}/${id}/${randomUUID()}-${fileName}`
    await storageRequest(auth, `object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST',
      headers: { 'Content-Type': mime, 'x-upsert': 'false' },
      body: buffer,
    })
    const updated = await databaseRequest(auth, 'evidence_records', {
      method: 'PATCH',
      query: `id=eq.${encodeURIComponent(id)}&archived_at=is.null`,
      body: { storage_path: path, sha256, file_name: fileName, file_size: buffer.length, mime_type: mime, extracted_text: extraction.text || null, updated_at: new Date().toISOString() },
    })
    if (!updated?.[0]) {
      await storageRequest(auth, `object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE' }).catch(() => {})
      return reply(res, 409, { error: 'Evidence metadata changed during upload. The file was not attached.' })
    }
    await databaseRequest(auth, 'evidence_events', { method: 'POST', body: {
      owner_id: auth.user.id, actor_id: auth.user.id, evidence_id: id, event_type: 'file_uploaded',
      details: { file_name: fileName, file_size: buffer.length, mime_type: mime, sha256, extraction_status: extraction.status, extracted_characters: extraction.text.length },
    } })
    return reply(res, 201, { file: { name: fileName, size: buffer.length, type: mime, sha256, storagePath: path, extractedText: extraction.text, extractionStatus: extraction.status, extractedCharacters: extraction.text.length } })
  } catch (error) {
    return reply(res, error.status || 500, safeError(error))
  }
}
