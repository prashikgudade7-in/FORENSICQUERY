import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { inspectEvidenceBytes, MAX_EVIDENCE_BYTES } from '../api/_lib/evidence-file.js'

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
