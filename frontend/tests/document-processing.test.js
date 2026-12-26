import test from 'node:test'
import assert from 'node:assert/strict'
import { extractEvidenceText } from '../server/routes/_lib/extract-text.js'
import { formatOcrResults } from '../server/routes/_lib/ocr.js'
import { verifySha256 } from '../server/routes/_lib/integrity.js'
import { createHash } from 'node:crypto'

test('extracts bounded plain-text and best-effort PDF text', () => {
  const text = extractEvidenceText(Buffer.from('alpha\\nbeta', 'utf8'), '.txt')
  assert.equal(text.status, 'extracted')
  assert.match(text.text, /alpha/)
  const pdf = Buffer.from('%PDF-1.4\\n1 0 obj << /Length 40 >> stream\\nBT (Hello from PDF) Tj ET\\nendstream\\n%%EOF', 'latin1')
  const parsed = extractEvidenceText(pdf, '.pdf')
  assert.match(parsed.text, /Hello from PDF/)
})

test('labels OCR page boundaries and enforces output cap', () => {
  const result = formatOcrResults([{ ParsedText: 'Page one' }, { ParsedText: 'Page two' }], 'application/pdf', 100)
  assert.equal(result.pageCount, 2)
  assert.match(result.text, /Page 1/)
  assert.match(result.text, /Page 2/)
  assert.ok(formatOcrResults([{ ParsedText: 'x'.repeat(100) }], 'image/png', 10).text.length <= 10)
})

test('verifies SHA-256 digests with constant-time comparison', () => {
  const bytes = Buffer.from('forensicquery integrity sample')
  const digest = createHash('sha256').update(bytes).digest('hex')
  assert.equal(verifySha256(bytes, digest).verified, true)
  assert.equal(verifySha256(bytes, '0'.repeat(64)).verified, false)
})
