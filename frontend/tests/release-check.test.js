import test from 'node:test'
import assert from 'node:assert/strict'
import { collectReleaseStatus } from '../scripts/release-check.js'

test('static production release checks pass for the current repository', async () => {
  const status = await collectReleaseStatus()
  assert.deepEqual(status.errors, [])
  assert.ok(status.warnings.some(warning => warning.includes('20261226122249')))
  assert.ok(status.warnings.some(warning => warning.includes('Supabase CLI project configuration is absent')))
  assert.ok(status.warnings.some(warning => warning.includes('Live database schema')))
  assert.ok(status.warnings.some(warning => warning.includes('re-sequence these pending migrations')))
})
