import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: handler } = await import('../server/routes/evidence.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const EVIDENCE_ID = '22222222-2222-4222-8222-222222222222'
const csrf = 'b'.repeat(64)
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
function request(method = 'PATCH', body = { id: EVIDENCE_ID, name: 'Evidence', evidence_type: 'Document', investigation_id: null }) {
  return { method, headers: {
    origin: 'http://localhost:5173', cookie: `fq_access=${token}; fq_csrf=${csrf}`,
    'x-csrf-token': csrf, 'content-length': String(JSON.stringify(body).length),
  }, body }
}
function response() {
  return { statusCode: 200, headers: {}, setHeader(k,v){this.headers[k]=v},
    status(code){this.statusCode=code;return this}, json(body){this.body=body;return this} }
}
const json = value => new Response(JSON.stringify(value), { status: 200 })

test('returns not found when RLS hides evidence metadata update', async () => {
  const oldFetch = globalThis.fetch
  let auditCalled = false
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'PATCH') return json([])
    if (String(url).includes('/rest/v1/evidence_events')) auditCalled = true
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 404)
    assert.match(res.body.error, /not found/i)
    assert.equal(auditCalled, false)
  } finally { globalThis.fetch = oldFetch }
})


test('registers metadata and its audit event through one transaction RPC', async () => {
  const oldFetch = globalThis.fetch
  let rpcBody
  let directInsert = false
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rpc/register_evidence_with_event')) {
      rpcBody = JSON.parse(options.body)
      return json([{ id: EVIDENCE_ID, owner_id: USER_ID, name: rpcBody.p_name }])
    }
    if (String(url).includes('/rest/v1/evidence_records') && options.method === 'POST') directInsert = true
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request('POST', { name: 'Evidence', evidence_type: 'Document', investigation_id: null }), res)
    assert.equal(res.statusCode, 201)
    assert.equal(res.body.audit_recorded, true)
    assert.equal(rpcBody.p_name, 'Evidence')
    assert.equal(rpcBody.p_investigation_id, null)
    assert.equal(directInsert, false)
  } finally { globalThis.fetch = oldFetch }
})
