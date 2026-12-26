import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'
const { default: handler } = await import('../server/routes/evidence/search.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
const result = { evidence_id: '22222222-2222-4222-8222-222222222222', evidence_name: 'Access log', file_name: 'access.log', snippet: 'login [[failed]] for alice', relevance: 0.9, line_number: 12, extraction_method: 'native' }
function request(q) { return { method: 'GET', headers: { cookie: `fq_access=${token}` }, query: { q } } }
function response() { return { statusCode: 200, headers: {}, setHeader(k,v){this.headers[k]=v}, status(c){this.statusCode=c;return this}, json(body){this.body=body;return this} } }
const json = value => new Response(JSON.stringify(value), { status: 200 })

test('full-text search returns indexed excerpts and writes batched access audit', async () => {
  const oldFetch = globalThis.fetch
  let auditRows
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/rpc/search_evidence')) return json([result])
    if (String(url).includes('/rest/v1/evidence_events')) { auditRows = JSON.parse(options.body); return json([]) }
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request('login failed'), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.results[0].evidence_id, result.evidence_id)
    assert.equal(res.body.results[0].line_number, 12)
    assert.equal(res.body.results[0].extraction_method, 'native')
    assert.equal(auditRows.length, 1)
    assert.equal(auditRows[0].event_type, 'viewed')
    assert.equal(auditRows[0].details.query_length, 'login failed'.length)
  } finally { globalThis.fetch = oldFetch }
})

test('rejects short search terms before calling the search RPC', async () => {
  const oldFetch = globalThis.fetch
  let searched = false
  globalThis.fetch = async url => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/rpc/search_evidence')) searched = true
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request('x'), res)
    assert.equal(res.statusCode, 400)
    assert.equal(searched, false)
  } finally { globalThis.fetch = oldFetch }
})
