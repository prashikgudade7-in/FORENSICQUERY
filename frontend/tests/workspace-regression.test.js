import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('evidence upload tracks the pending record before storage upload', async () => {
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
  const start = app.indexOf('const addEvidence = async')
  const end = app.indexOf('const removeEvidence', start)
  const flow = app.slice(start, end)
  assert.match(flow, /let pendingUploadId = null/)
  assert.match(flow, /pendingUploadId = intent\.evidence\.id/)
  assert.match(flow, /if \(pendingUploadId\) await archiveEvidence/)
})

test('investigation deletion checks archived and active linked evidence', async () => {
  const api = await readFile(new URL('../api/investigations.js', import.meta.url), 'utf8')
  const query = api.match(/select=id&investigation_id=eq\.\$\{input\.id\}[^'`]* /)
  assert.equal(query, null, 'deletion check must not filter out archived records')
  assert.match(api, /select=id&investigation_id=eq\.\$\{input\.id\}&limit=1/)
})

test('evidence archive reports missing records instead of false success', async () => {
  const api = await readFile(new URL('../api/evidence.js', import.meta.url), 'utf8')
  assert.match(api, /if \(!archived\) return reply\(res, 404/)
})

test('rejected upload does not overwrite investigator-authored description', async () => {
  const api = await readFile(new URL('../api/evidence/finalize.js', import.meta.url), 'utf8')
  assert.match(api, /body: \{ upload_status: 'rejected', integrity_label: 'Unverified' \}/)
  assert.doesNotMatch(api, /description: reason\.slice/)
})
