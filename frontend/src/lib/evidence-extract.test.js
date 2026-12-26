import test from 'node:test'
import assert from 'node:assert/strict'
import { extractEvidenceText } from '../../api/_lib/extract-text.js'

function zipStore(files) {
  const locals = [], centrals = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const filename = Buffer.from(name), data = Buffer.from(content)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4)
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(filename.length, 26)
    locals.push(local, filename, data)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6)
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(filename.length, 28); central.writeUInt32LE(offset, 42)
    centrals.push(central, filename)
    offset += local.length + filename.length + data.length
  }
  const centralSize = centrals.reduce((n, part) => n + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, ...centrals, end])
}

test('extracts readable UTF-8 text and reports unsupported formats', () => {
  assert.equal(extractEvidenceText(Buffer.from('Alpha\nBeta'), '.txt').text, 'Alpha\nBeta')
  assert.equal(extractEvidenceText(Buffer.from([0,1,2]), '.png').status, 'not_supported')
})

test('extracts basic PDF text operators from uncompressed content streams', () => {
  const pdf = Buffer.from('%PDF-1.4\n<< /Length 30 >>\nstream\nBT (Incident note) Tj ET\nendstream\n%%EOF')
  const result = extractEvidenceText(pdf, '.pdf')
  assert.equal(result.status, 'extracted')
  assert.match(result.text, /Incident note/)
})

test('extracts Word document paragraphs from DOCX package XML', () => {
  const file = zipStore({ 'word/document.xml': '<w:document><w:p><w:r><w:t>Case note</w:t></w:r></w:p><w:p><w:r><w:t>Second line</w:t></w:r></w:p></w:document>' })
  const result = extractEvidenceText(file, '.docx')
  assert.match(result.text, /Case note/)
  assert.match(result.text, /Second line/)
})

test('extracts shared-string and inline values from XLSX worksheets', () => {
  const file = zipStore({
    'xl/workbook.xml': '<workbook/>',
    'xl/sharedStrings.xml': '<sst><si><t>Evidence ID</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>42</v></c></row></sheetData></worksheet>',
  })
  const result = extractEvidenceText(file, '.xlsx')
  assert.match(result.text, /Evidence ID/)
  assert.match(result.text, /42/)
})

test('rejects malformed archives and unsafe archive paths, and bounds extracted text', () => {
  assert.throws(() => extractEvidenceText(Buffer.from('not a zip'), '.docx'))
  assert.throws(() => extractEvidenceText(zipStore({ '../outside.xml': '<x>bad</x>', 'word/document.xml': '<x>ok</x>' }), '.docx'), /Unsafe archive path/)
  const result = extractEvidenceText(Buffer.from('x'.repeat(210000)), '.txt')
  assert.equal(result.text.length, 200000)
})
