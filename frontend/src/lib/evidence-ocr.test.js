import test from 'node:test'
import assert from 'node:assert/strict'
import { formatOcrResults } from '../../api/_lib/ocr.js'

test('PDF OCR output includes page markers for stable page references', () => {
  const result = formatOcrResults([{ ParsedText: 'first page' }, { ParsedText: 'second page' }], 'application/pdf')
  assert.equal(result.pageCount, 2)
  assert.match(result.text, /\[Page 1\]\nfirst page/)
  assert.match(result.text, /\[Page 2\]\nsecond page/)
})

test('image OCR output is plain text without an invented page marker', () => {
  const result = formatOcrResults([{ ParsedText: 'visible label' }], 'image/png')
  assert.equal(result.text, 'visible label')
})

test('empty OCR pages are omitted and output is capped', () => {
  const result = formatOcrResults([{ ParsedText: '' }, { ParsedText: 'abcdef' }], 'application/pdf', 12)
  assert.equal(result.pageCount, 2)
  assert.equal(result.text.length, 12)
  assert.match(result.text, /^\[Page 2\]/)
})
