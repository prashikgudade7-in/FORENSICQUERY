import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanName, validContent, MAX_BYTES, TYPES } from '../../api/evidence-file.js'

test('accepts safe filenames and rejects path traversal and control characters', () => {
  assert.equal(cleanName('case-notes.txt'), 'case-notes.txt')
  assert.equal(cleanName(encodeURIComponent('../secret.txt')), null)
  assert.equal(cleanName(encodeURIComponent('folder\\\\secret.txt')), null)
  assert.equal(cleanName('bad%ZZname.txt'), null)
})

test('validates file signatures instead of trusting extensions', () => {
  assert.equal(validContent(Buffer.from('%PDF-1.7 sample'), '.pdf'), true)
  assert.equal(validContent(Buffer.from('not a pdf'), '.pdf'), false)
  assert.equal(validContent(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), '.png'), true)
})

test('accepts valid UTF-8 text and rejects malformed JSON and binary payloads', () => {
  assert.equal(validContent(Buffer.from('line one\nline two'), '.txt'), true)
  assert.equal(validContent(Buffer.from('{"ok":true}'), '.json'), true)
  assert.equal(validContent(Buffer.from('{bad json}'), '.json'), false)
  assert.equal(validContent(Buffer.from([0x61,0x00,0x62]), '.txt'), false)
})

test('declares a bounded upload size and a fixed allowlist of MIME types', () => {
  assert.equal(MAX_BYTES, 25 * 1024 * 1024)
  assert.equal(TYPES['.pdf'], 'application/pdf')
  assert.equal(TYPES['.exe'], undefined)
})
