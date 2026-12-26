import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { inspectEvidenceBytes, readEvidenceResponse, MAX_EVIDENCE_BYTES } from '../api/_lib/evidence-file.js'

test('inspects PDF bytes and computes the digest server-side', () => {
  const bytes = Buffer.from('%PDF-1.7 test')
  const result = inspectEvidenceBytes({ bytes, fileName: 'case.pdf', mimeType: 'application/pdf' })
  assert.equal(result.file_size, bytes.length)
  assert.equal(result.sha256, createHash('sha256').update(bytes).digest('hex'))
})

test('rejects extension and MIME mismatches', () => {
  assert.throws(() => inspectEvidenceBytes({
    bytes: Buffer.from('%PDF-1.7'), fileName: 'case.pdf', mimeType: 'text/plain',
  }), /do not match/)
})

test('rejects content that does not match the claimed type', () => {
  assert.throws(() => inspectEvidenceBytes({
    bytes: Buffer.from('not a real PDF'), fileName: 'case.pdf', mimeType: 'application/pdf',
  }), /content does not match/)
})

test('validates JSON syntax and UTF-8 text', () => {
  assert.doesNotThrow(() => inspectEvidenceBytes({
    bytes: Buffer.from('{"ok":true}'), fileName: 'metadata.json', mimeType: 'application/json',
  }))
  assert.throws(() => inspectEvidenceBytes({
    bytes: Buffer.from('{broken'), fileName: 'metadata.json', mimeType: 'application/json',
  }), /content does not match/)
  assert.throws(() => inspectEvidenceBytes({
    bytes: Buffer.from([0xff, 0xfe]), fileName: 'notes.txt', mimeType: 'text/plain',
  }), /content does not match/)
})

test('rejects empty, oversized, and path-like filenames', () => {
  assert.throws(() => inspectEvidenceBytes({ bytes: Buffer.alloc(0), fileName: 'a.txt', mimeType: 'text/plain' }), /between 1 byte/)
  assert.throws(() => inspectEvidenceBytes({ bytes: Buffer.alloc(MAX_EVIDENCE_BYTES + 1), fileName: 'a.txt', mimeType: 'text/plain' }), /between 1 byte/)
  assert.throws(() => inspectEvidenceBytes({ bytes: Buffer.from('ok'), fileName: '../a.txt', mimeType: 'text/plain' }), /filename/)
})


test('reads evidence streams without exceeding the configured byte cap', async () => {
  const response = new Response(new Uint8Array([1, 2, 3]))
  const bytes = await readEvidenceResponse(response, 3)
  assert.deepEqual([...bytes], [1, 2, 3])
  await assert.rejects(
    readEvidenceResponse(new Response(new Uint8Array([1, 2, 3, 4])), 3),
    /exceeds the 6 MiB limit/,
  )
  await assert.rejects(readEvidenceResponse(new Response(new Uint8Array([]))), /empty/)
})

test('accepts valid UTF-8 replacement characters while rejecting malformed byte sequences', () => {
  assert.doesNotThrow(() => inspectEvidenceBytes({
    bytes: Buffer.from('The original text contains the character �.'),
    fileName: 'notes.txt',
    mimeType: 'text/plain',
  }))
  assert.throws(() => inspectEvidenceBytes({
    bytes: Buffer.from([0xc3, 0x28]),
    fileName: 'invalid.txt',
    mimeType: 'text/plain',
  }), /content does not match/)
})

test('accepts Markdown XML HTML and TSV as validated UTF-8 text', () => {
  const cases = [
    ['notes.md', 'text/markdown', '# Case notes'],
    ['records.xml', 'application/xml', '<record>entry</record>'],
    ['page.html', 'text/html', '<p>entry</p>'],
    ['events.tsv', 'text/tab-separated-values', 'time\tactor\tevent'],
  ]
  for (const [fileName, mimeType, value] of cases) {
    assert.doesNotThrow(() => inspectEvidenceBytes({ bytes: Buffer.from(value), fileName, mimeType }))
  }
})


test('accepts Office Open XML files only when they have a ZIP container signature', () => {
  const bytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00])
  assert.doesNotThrow(() => inspectEvidenceBytes({
    bytes, fileName: 'case.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  }))
  assert.doesNotThrow(() => inspectEvidenceBytes({
    bytes, fileName: 'evidence.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }))
  assert.throws(() => inspectEvidenceBytes({
    bytes: Buffer.from('not zip'), fileName: 'case.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  }), /content does not match/)
})
