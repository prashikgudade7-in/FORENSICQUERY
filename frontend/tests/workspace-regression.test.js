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
  assert.match(api, /select=id&investigation_id=eq\.\$\{input\.id\}&limit=1/)
  assert.doesNotMatch(api, /investigation_id=eq\.\$\{input\.id\}&archived_at=is\.null/)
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


test('audit API returns only authenticated owner-scoped event history', async () => {
  const api = await readFile(new URL('../api/audit.js', import.meta.url), 'utf8')
  assert.match(api, /const auth = await authenticate\(req\)/)
  assert.match(api, /select=id,evidence_id,actor_id,event_type,details,created_at/)
  assert.match(api, /limit=100/)
  assert.match(api, /idPattern\.test\(evidenceId\)/)
})

test('workspace loads audit events from the backend', async () => {
  const data = await readFile(new URL('../src/lib/data.js', import.meta.url), 'utf8')
  assert.match(data, /request\('\/api\/audit'\)/)
  assert.match(data, /audit\.events/)
})
