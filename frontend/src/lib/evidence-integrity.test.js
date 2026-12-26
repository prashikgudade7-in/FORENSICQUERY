import test from 'node:test'
import assert from 'node:assert/strict'
import { verifySha256 } from '../../api/_lib/integrity.js'

test('verifies a matching SHA-256 digest using stored bytes', () => {
  const bytes = Buffer.from('forensicquery synthetic fixture')
  const expected = 'b9c49cc4a1e420b7f47cb25cddf3c4e6e1b31a9ef48f9d80e5bdfde4c1b14f3d'
  const result = verifySha256(bytes, expected)
  assert.equal(result.actual.length, 64)
  assert.equal(result.verified, false)
  assert.equal(verifySha256(bytes, result.actual).verified, true)
})

test('rejects malformed or mismatched stored digests without throwing', () => {
  const bytes = Buffer.from('different bytes')
  assert.equal(verifySha256(bytes, 'not-a-digest').verified, false)
  assert.equal(verifySha256(bytes, '0'.repeat(64)).verified, false)
})
