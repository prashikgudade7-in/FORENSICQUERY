import { inflateRawSync, inflateSync } from 'node:zlib'

const MAX_EXTRACTED = 200000
const MAX_ARCHIVE_OUTPUT = 20 * 1024 * 1024
const MAX_ENTRIES = 1000
const decoder = new TextDecoder('utf-8', { fatal: false })

function xmlText(value = '') {
  return value.replace(/<w:tab\b[^>]*\/>/g, '\t').replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p\s*>/g, '\n').replace(/<\/row\s*>/g, '\n')
    .replace(/<\/t\s*>/g, '\t').replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n))))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(0x10ffff, parseInt(n, 16))))
    .replace(/[ \t]+/g, ' ').replace(/\n[ \t]+/g, '\n').trim()
}

function zipEntries(buffer) {
  let eocd = -1
  const min = Math.max(0, buffer.length - 65557)
  for (let i = buffer.length - 22; i >= min; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('Archive directory is missing.')
  const count = buffer.readUInt16LE(eocd + 10)
  const centralOffset = buffer.readUInt32LE(eocd + 16)
  if (count > MAX_ENTRIES || centralOffset >= buffer.length) throw new Error('Archive limits exceeded.')
  const entries = new Map()
  let offset = centralOffset, expanded = 0
  for (let i = 0; i < count; i++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('Invalid archive directory.')
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const size = buffer.readUInt32LE(offset + 24)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = decoder.decode(buffer.subarray(offset + 46, offset + 46 + nameLength))
    if (!name || name.startsWith('/') || name.includes('\\') || name.split('/').includes('..')) throw new Error('Unsafe archive path.')
    expanded += size
    if (expanded > MAX_ARCHIVE_OUTPUT || size > MAX_ARCHIVE_OUTPUT) throw new Error('Archive expands beyond the extraction limit.')
    entries.set(name, { method, compressedSize, size, localOffset })
    offset += 46 + nameLength + extraLength + commentLength
  }
  return { entries, read(name) {
    const entry = entries.get(name)
    if (!entry) return null
    const p = entry.localOffset
    if (p + 30 > buffer.length || buffer.readUInt32LE(p) !== 0x04034b50) throw new Error('Invalid archive entry.')
    const start = p + 30 + buffer.readUInt16LE(p + 26) + buffer.readUInt16LE(p + 28)
    const end = start + entry.compressedSize
    if (end > buffer.length) throw new Error('Truncated archive entry.')
    const data = buffer.subarray(start, end)
    let output
    if (entry.method === 0) output = Buffer.from(data)
    else if (entry.method === 8) output = inflateRawSync(data, { maxOutputLength: MAX_ARCHIVE_OUTPUT })
    else throw new Error('Unsupported archive compression.')
    if (output.length !== entry.size) throw new Error('Archive entry size mismatch.')
    return output
  } }
}

function extractOffice(buffer, ext) {
  const zip = zipEntries(buffer)
  if (ext === '.docx') {
    const document = zip.read('word/document.xml')
    if (!document) throw new Error('Word document content is missing.')
    return xmlText(decoder.decode(document)).slice(0, MAX_EXTRACTED)
  }
  const workbook = zip.read('xl/workbook.xml')
  if (!workbook) throw new Error('Spreadsheet workbook content is missing.')
  const sharedXml = zip.read('xl/sharedStrings.xml')
  const shared = sharedXml ? [...decoder.decode(sharedXml).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(match => xmlText(match[1])) : []
  const sheetNames = [...zip.entries.keys()].filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort()
  const lines = []
  for (const name of sheetNames.slice(0, 100)) {
    const xml = decoder.decode(zip.read(name) || Buffer.alloc(0))
    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = []
      for (const cell of row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const type = /\bt="([^"]+)"/.exec(cell[1])?.[1]
        const value = /<v>([\s\S]*?)<\/v>/.exec(cell[2])?.[1]
        const inline = /<is>([\s\S]*?)<\/is>/.exec(cell[2])?.[1]
        if (type === 's' && value != null) cells.push(shared[Number(value)] ?? '')
        else if (inline != null) cells.push(xmlText(inline))
        else if (value != null) cells.push(xmlText(value))
      }
      if (cells.length) lines.push(cells.join(' | '))
      if (lines.join('\n').length >= MAX_EXTRACTED) break
    }
    if (lines.join('\n').length >= MAX_EXTRACTED) break
  }
  return lines.join('\n').slice(0, MAX_EXTRACTED)
}

function pdfString(value) {
  return value.replace(/\\([nrtbf()\\])/g, (_, c) => ({ n:'\n', r:'\r', t:'\t', b:'\b', f:'\f' }[c] ?? c))
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
    .replace(/\\\r?\n/g, '')
}
function extractPdf(buffer) {
  const source = buffer.toString('latin1')
  const chunks = []
  let expandedBytes = 0
  const streamPattern = /<<(.*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g
  for (const match of source.matchAll(streamPattern)) {
    const dictionary = match[1]
    let bytes = Buffer.from(match[2], 'latin1')
    const remainingBudget = MAX_ARCHIVE_OUTPUT - expandedBytes
    if (remainingBudget <= 0) break
    if (/\/FlateDecode/.test(dictionary)) {
      try { bytes = inflateSync(bytes, { maxOutputLength: remainingBudget }) } catch { continue }
    } else if (/\/Filter\b/.test(dictionary)) continue
    if (bytes.length > remainingBudget) break
    expandedBytes += bytes.length
    const content = bytes.toString('latin1')
    for (const text of content.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) chunks.push(pdfString(text[1]))
    for (const array of content.matchAll(/\[((?:.|\r|\n)*?)\]\s*TJ/g)) {
      for (const text of array[1].matchAll(/\(((?:\\.|[^\\)])*)\)/g)) chunks.push(pdfString(text[1]))
    }
    if (chunks.join(' ').length >= MAX_EXTRACTED) break
  }
  return chunks.join(' ').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, MAX_EXTRACTED)
}

export function extractEvidenceText(buffer, ext) {
  if (!Buffer.isBuffer(buffer)) throw new TypeError('Evidence content must be a Buffer.')
  let text = ''
  if (['.txt', '.log', '.csv', '.json', '.md', '.xml', '.html', '.tsv'].includes(ext)) text = decoder.decode(buffer)
  else if (ext === '.docx' || ext === '.xlsx') text = extractOffice(buffer, ext)
  else if (ext === '.pdf') text = extractPdf(buffer)
  else return { text: '', status: 'not_supported', format: ext }
  text = text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').slice(0, MAX_EXTRACTED)
  return { text, status: text.trim() ? 'extracted' : 'no_text_found', format: ext, truncated: false }
}
