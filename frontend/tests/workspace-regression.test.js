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
  const api = await readFile(new URL('../server/routes/investigations.js', import.meta.url), 'utf8')
  assert.match(api, /select=id&investigation_id=eq\.\$\{input\.id\}&limit=1/)
  assert.doesNotMatch(api, /investigation_id=eq\.\$\{input\.id\}&archived_at=is\.null/)
})

test('evidence archive reports missing records instead of false success', async () => {
  const api = await readFile(new URL('../server/routes/evidence.js', import.meta.url), 'utf8')
  assert.match(api, /if \(!archived\) return reply\(res, 404/)
})

test('rejected upload does not overwrite investigator-authored description', async () => {
  const api = await readFile(new URL('../server/routes/evidence/finalize.js', import.meta.url), 'utf8')
  assert.match(api, /body: \{ upload_status: 'rejected', integrity_label: 'Unverified' \}/)
  assert.doesNotMatch(api, /description: reason\.slice/)
})


test('audit API returns only authenticated owner-scoped event history', async () => {
  const api = await readFile(new URL('../server/routes/audit.js', import.meta.url), 'utf8')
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

test('document search SQL enforces owner scope and excludes archived evidence', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/20261226000500_document_search.sql', import.meta.url), 'utf8')
  assert.match(sql, /using gin \(search_vector\)/i)
  assert.match(sql, /e\.owner_id = auth\.uid\(\)/i)
  assert.match(sql, /e\.archived_at is null/i)
  assert.match(sql, /security invoker/i)
})

test('document processing accepts only verified owned evidence and bounded text formats', async () => {
  const api = await readFile(new URL('../server/routes/evidence/process.js', import.meta.url), 'utf8')
  assert.match(api, /evidence\.owner_id !== auth\.user\.id/)
  assert.match(api, /evidence\.upload_status !== 'verified'/)
  assert.match(api, /new Set\(\['\.txt', '\.log', '\.csv', '\.json', '\.md', '\.xml', '\.html', '\.tsv', '\.pdf', '\.docx', '\.xlsx'\]\)/)
  assert.match(api, /readEvidenceResponse\(response, MAX_EVIDENCE_BYTES\)/)
  assert.match(api, /extractEvidenceText\(bytes, extension\)/)
})

test('Q&A returns evidence source metadata rather than unsupported conclusions', async () => {
  const api = await readFile(new URL('../server/routes/ask.js', import.meta.url), 'utf8')
  assert.match(api, /rpc\/search_evidence/)
  assert.match(api, /sources/)
  assert.match(api, /not, by themselves, proof of a conclusion/)
})

test('investigation audit migration is owner-scoped and append-only', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/20261226000600_investigation_audit.sql', import.meta.url), 'utf8')
  assert.match(sql, /enable row level security/i)
  assert.match(sql, /owner_id = \(select auth\.uid\(\)\)/i)
  assert.match(sql, /actor_id = \(select auth\.uid\(\)\)/i)
  assert.match(sql, /auth\.jwt\(\)->>'aal'\) = 'aal2'/i)
  assert.match(sql, /revoke update, delete on public\.investigation_events/i)
})

test('investigation API records create, update and delete lifecycle events', async () => {
  const api = await readFile(new URL('../server/routes/investigations.js', import.meta.url), 'utf8')
  assert.match(api, /recordInvestigationEvent\(auth, rows\[0\]\.id, 'created'/)
  assert.match(api, /recordInvestigationEvent\(auth, rows\[0\]\.id, 'updated'/)
  assert.match(api, /recordInvestigationEvent\(auth, null, 'deleted'/)
})

test('audit API merges evidence and investigation events chronologically', async () => {
  const api = await readFile(new URL('../server/routes/audit.js', import.meta.url), 'utf8')
  assert.match(api, /databaseRequest\(auth, 'evidence_events'/)
  assert.match(api, /databaseRequest\(auth, 'investigation_events'/)
  assert.match(api, /new Date\(b\.created_at\) - new Date\(a\.created_at\)/)
})

test('indexed search endpoint delegates parameterized query to owner-scoped RPC', async () => {
  const api = await readFile(new URL('../server/routes/evidence/search.js', import.meta.url), 'utf8')
  assert.match(api, /query\.length < 2 \|\| query\.length > 300/)
  assert.match(api, /databaseRequest\(auth, 'rpc\/search_evidence'/)
  assert.match(api, /p_query: query/)
})

test('evidence vault connects its search input to the indexed search endpoint', async () => {
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
  assert.match(app, /searchEvidence\(query\.trim\(\)\)/)
  assert.match(app, /INDEXED DOCUMENT SEARCH/)
  assert.match(app, /result\.snippet/)
})

test('processing and download actions emit append-only evidence audit events', async () => {
  const processApi = await readFile(new URL('../server/routes/evidence/process.js', import.meta.url), 'utf8')
  const downloadApi = await readFile(new URL('../server/routes/evidence/download.js', import.meta.url), 'utf8')
  assert.match(processApi, /event_type: 'processed'/)
  assert.match(downloadApi, /const purpose = req\.body\?\.purpose === 'preview' \? 'preview' : 'download'/)
  assert.match(downloadApi, /event_type: purpose === 'preview' \? 'viewed' : 'exported'/)
  assert.match(downloadApi, /audit_recorded: auditRecorded/)
})

test('audit event migration permits processed evidence events', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/20261226000700_audit_event_types.sql', import.meta.url), 'utf8')
  assert.match(sql, /'processed'/)
  assert.match(sql, /'exported'/)
  assert.match(sql, /'viewed'/)
})

test('report generation API stores bounded counts in the owner-scoped audit log', async () => {
  const api = await readFile(new URL('../server/routes/reports/audit.js', import.meta.url), 'utf8')
  assert.match(api, /authenticate\(req\)/)
  assert.match(api, /event_type: 'report_generated'/)
  assert.match(api, /Number\.isSafeInteger/)
  assert.match(api, /investigation_count/)
})

test('report generation audit migration permits report_generated events', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/20261226000800_report_audit.sql', import.meta.url), 'utf8')
  assert.match(sql, /'report_generated'/)
  assert.match(sql, /investigation_events_event_type_check/)
})

test('rate-limit RPC is authenticated and binds keys to auth.uid', async () => {
  const sql = await readFile(new URL('../../supabase/migrations/20261226000900_user_scoped_rate_limits.sql', import.meta.url), 'utf8')
  assert.match(sql, /drop function if exists public\.consume_auth_rate_limit/)
  assert.match(sql, /v_user_id uuid := auth\.uid\(\)/)
  assert.match(sql, /create or replace function public\.consume_user_rate_limit/)
  assert.match(sql, /revoke all on function public\.consume_user_rate_limit\(text\) from anon/i)
  assert.match(sql, /grant execute on function public\.consume_user_rate_limit\(text\) to authenticated/i)
  assert.match(sql, /'upload'.*v_limit := 10/s)
  assert.match(sql, /'ai'.*v_limit := 5/s)
})

test('authenticated rate-limit requests send the user JWT and action only', async () => {
  const security = await readFile(new URL('../api/_lib/security.js', import.meta.url), 'utf8')
  assert.match(security, /consume_user_rate_limit/)
  assert.match(security, /Authorization:/)
  assert.match(security, /JSON\.stringify\(\{ p_action: action \}\)/)
  assert.doesNotMatch(security, /consume_auth_rate_limit/)
})

test('upload and MFA throttles use authenticated session tokens', async () => {
  const upload = await readFile(new URL('../server/routes/evidence/upload-intent.js', import.meta.url), 'utf8')
  const mfa = await readFile(new URL('../server/routes/auth/mfa.js', import.meta.url), 'utf8')
  assert.match(upload, /rateLimit\(req, 'upload', auth\.token\)/)
  assert.match(mfa, /rateLimit\(req, 'mfa', token\)/)
})


test('Vercel serverless functions are configured near the Supabase ap-south-1 database', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'))
  assert.deepEqual(config.regions, ['bom1'])
})
