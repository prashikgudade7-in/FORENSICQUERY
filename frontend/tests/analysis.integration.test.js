import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: timelineHandler } = await import('../server/routes/analysis/timeline.js')
const { default: contradictionHandler } = await import('../server/routes/analysis/contradictions.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const csrfToken = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
const records = [
  { id: '22222222-2222-4222-8222-222222222222', owner_id: USER_ID, name: 'Auth log A', file_name: 'auth-a.log', sha256: 'a'.repeat(64), extracted_text: '2026-12-26T10:00:00Z login successful for alice' },
  { id: '33333333-3333-4333-8333-333333333333', owner_id: USER_ID, name: 'Auth log B', file_name: 'auth-b.log', sha256: 'b'.repeat(64), extracted_text: '2026-12-26T10:05:00Z login failed for alice' },
]
function request() { return { method: 'GET', headers: { cookie: `fq_access=${csrfToken}` } } }
function response() { return { statusCode: 200, headers: {}, setHeader(k,v){this.headers[k]=v}, status(code){this.statusCode=code;return this}, json(body){this.body=body;return this} } }
const json = value => new Response(JSON.stringify(value), { status: 200 })

async function withMockedBackend(run) {
  const oldFetch = globalThis.fetch
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json(records)
    if (String(url).includes('/rest/v1/evidence_events') && options.method === 'POST') return json([])
    throw new Error('Unexpected fetch: ' + url)
  }
  try { await run() } finally { globalThis.fetch = oldFetch }
}

test('timeline API returns chronologically sorted source-line references', async () => {
  await withMockedBackend(async () => {
    const res = response()
    await timelineHandler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.events.length, 2)
    assert.equal(res.body.events[0].evidenceId, records[0].id)
    assert.equal(res.body.events[0].line, 1)
    assert.equal(res.body.audit_recorded, true)
  })
})

test('contradiction API returns candidates with both evidence references', async () => {
  await withMockedBackend(async () => {
    const res = response()
    await contradictionHandler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.candidates.length, 1)
    assert.equal(res.body.candidates[0].first.evidenceId, records[0].id)
    assert.equal(res.body.candidates[0].second.evidenceId, records[1].id)
    assert.match(res.body.candidates[0].reviewStatus, /manual review required/)
    assert.equal(res.body.audit_recorded, true)
  })
})
