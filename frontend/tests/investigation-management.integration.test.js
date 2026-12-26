import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: handler } = await import('../server/routes/investigations.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const INVESTIGATION_ID = '22222222-2222-4222-8222-222222222222'
const csrf = 'd'.repeat(64)
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
function request(method = 'DELETE', body = { id: INVESTIGATION_ID, title: 'Updated case', category: 'Digital forensics', status: 'Active', description: '' }) {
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

test('blocks investigation deletion while any linked evidence remains', async () => {
  const oldFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([{ id: 'linked-evidence' }])
    throw new Error('Investigation delete must not run when evidence remains.')
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 409)
    assert.match(res.body.error, /including archived records/)
    assert.equal(calls.some(call => call.url.includes('/rest/v1/investigations')), false)
  } finally { globalThis.fetch = oldFetch }
})

test('deletes only an owned investigation and records its audit event', async () => {
  const oldFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([])
    if (String(url).includes('/rest/v1/investigations?') && options.method === 'DELETE') return json([{ id: INVESTIGATION_ID, title: 'Test case' }])
    if (String(url).includes('/rest/v1/investigation_events')) return json([])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.success, true)
    assert.equal(res.body.audit_recorded, true)
    const audit = calls.find(call => call.url.includes('/rest/v1/investigation_events'))
    assert.equal(JSON.parse(audit.options.body).event_type, 'deleted')
    assert.equal(JSON.parse(audit.options.body).details.target_investigation_id, INVESTIGATION_ID)
  } finally { globalThis.fetch = oldFetch }
})

test('returns not found when RLS hides another account investigation', async () => {
  const oldFetch = globalThis.fetch
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([])
    if (String(url).includes('/rest/v1/investigations?') && options.method === 'DELETE') return json([])
    throw new Error('Audit must not be written for an absent record.')
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 404)
  } finally { globalThis.fetch = oldFetch }
})


test('returns not found when RLS hides an investigation update', async () => {
  const oldFetch = globalThis.fetch
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/investigations?') && options.method === 'PATCH') return json([])
    throw new Error('Audit must not be written for an absent record.')
  }
  try {
    const res = response()
    await handler(request('PATCH'), res)
    assert.equal(res.statusCode, 404)
    assert.match(res.body.error, /not found/i)
  } finally { globalThis.fetch = oldFetch }
})
