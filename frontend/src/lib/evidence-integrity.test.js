import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { verifySha256 } from '../../api/_lib/integrity.js'

test('verifies a matching SHA-256 digest using stored bytes', () => {
  const bytes = Buffer.from('forensicquery synthetic fixture')
  const expected = createHash('sha256').update(bytes).digest('hex')
  const result = verifySha256(bytes, expected)
  assert.equal(result.actual, expected)
  assert.equal(result.verified, true)
})

test('rejects malformed or mismatched stored digests without throwing', () => {
  const bytes = Buffer.from('different bytes')
  assert.equal(verifySha256(bytes, 'not-a-digest').verified, false)
  assert.equal(verifySha256(bytes, '0'.repeat(64)).verified, false)
})
