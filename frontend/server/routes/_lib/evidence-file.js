import { createHash } from 'node:crypto'
import { TextDecoder } from 'node:util'

export const MAX_EVIDENCE_BYTES = 6 * 1024 * 1024

const signatures = {
  '.pdf': bytes => bytes.subarray(0, 5).toString('ascii') === '%PDF-',
  '.png': bytes => bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  '.jpg': bytes => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  '.jpeg': bytes => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  '.webp': bytes => bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
  '.zip': bytes => bytes.length >= 4 && ['504b0304', '504b0506', '504b0708'].includes(bytes.subarray(0, 4).toString('hex')),
  '.docx': bytes => bytes.length >= 4 && ['504b0304', '504b0506', '504b0708'].includes(bytes.subarray(0, 4).toString('hex')),
  '.xlsx': bytes => bytes.length >= 4 && ['504b0304', '504b0506', '504b0708'].includes(bytes.subarray(0, 4).toString('hex')),
  '.mp3': bytes => bytes.length >= 3 && (bytes.toString('ascii', 0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)),
  '.wav': bytes => bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE',
  '.mp4': bytes => bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp',
}

const textExtensions = new Set(['.txt', '.log', '.csv', '.json', '.md', '.xml', '.html', '.tsv'])
const mimeByExtension = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.zip': 'application/zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.mp4': 'video/mp4', '.txt': 'text/plain', '.log': 'text/plain',
  '.csv': 'text/csv', '.json': 'application/json', '.md': 'text/markdown',
  '.xml': 'application/xml', '.html': 'text/html', '.tsv': 'text/tab-separated-values',
}

function validUtf8(bytes) {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return true
  } catch {
    return false
  }
}

// Read untrusted Storage responses incrementally; never buffer beyond the configured cap.
export async function readEvidenceResponse(response, maxBytes = MAX_EVIDENCE_BYTES) {
  if (!response?.body || !Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new Error('Evidence upload response is invalid.')
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new Error('Evidence file exceeds the 6 MiB limit.')
      }
      chunks.push(Buffer.from(value))
    }
  } finally {
    reader.releaseLock()
  }
  if (total < 1) throw new Error('Evidence file is empty.')
  return Buffer.concat(chunks, total)
}

export function inspectEvidenceBytes({ bytes, fileName, mimeType }) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_EVIDENCE_BYTES) {
    throw new Error('Evidence file must be between 1 byte and 6 MiB.')
  }
  if (typeof fileName !== 'string' || fileName.length > 255 || /[\/\\\u0000-\u001f\u007f]/.test(fileName)) {
    throw new Error('Invalid evidence filename.')
  }
  const extension = fileName.slice(fileName.lastIndexOf('.')).toLowerCase()
  if (!mimeByExtension[extension] || mimeByExtension[extension] !== String(mimeType).toLowerCase()) {
    throw new Error('File extension and MIME type do not match an allowed type.')
  }
  const valid = textExtensions.has(extension)
    ? validUtf8(bytes) && (extension !== '.json' || (() => { try { JSON.parse(bytes.toString('utf8')); return true } catch { return false } })())
    : signatures[extension](bytes)
  if (!valid) throw new Error('File content does not match its declared file type.')
  return {
    file_name: fileName,
    file_size: bytes.length,
    mime_type: mimeByExtension[extension],
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
}
