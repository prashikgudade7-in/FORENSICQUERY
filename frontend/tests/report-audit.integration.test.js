import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: handler } = await import('../server/routes/reports/audit.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const csrf = 'e'.repeat(64)
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
function request(body) {
  return { method: 'POST', headers: {
    origin: 'http://localhost:5173', cookie: `fq_access=${token}; fq_csrf=${csrf}`,
    'x-csrf-token': csrf, 'content-length': String(JSON.stringify(body).length),
  }, body }
}
function response() {
  return { statusCode: 200, headers: {}, setHeader(k,v){this.headers[k]=v},
    status(code){this.statusCode=code;return this}, json(body){this.body=body;return this} }
}
const json = value => new Response(JSON.stringify(value), { status: 200 })

test('records bounded report counts without including evidence contents', async () => {
  const oldFetch = globalThis.fetch
  let auditBody
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/investigation_events') && options.method === 'POST') {
      auditBody = JSON.parse(options.body)
      return json([{ id: 'report-event-id', ...auditBody }])
    }
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request({ investigation_count: 2, evidence_count: 5, timeline_count: 7, contradiction_count: 1 }), res)
    assert.equal(res.statusCode, 201)
    assert.equal(auditBody.event_type, 'report_generated')
    assert.equal(auditBody.owner_id, USER_ID)
    assert.deepEqual(auditBody.details, { investigation_count: 2, evidence_count: 5, timeline_count: 7, contradiction_count: 1, report_type: 'print' })
  } finally { globalThis.fetch = oldFetch }
})

test('rejects invalid report counts before inserting audit data', async () => {
  const oldFetch = globalThis.fetch
  let inserted = false
  globalThis.fetch = async url => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/investigation_events')) inserted = true
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request({ investigation_count: -1, evidence_count: 5, timeline_count: 7, contradiction_count: 1 }), res)
    assert.equal(res.statusCode, 400)
    assert.equal(inserted, false)
  } finally { globalThis.fetch = oldFetch }
})


test('stores a validated JSON report digest in the audit event', async () => {
  const oldFetch = globalThis.fetch
  let auditBody
  const reportSha = 'a'.repeat(64)
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/investigation_events') && options.method === 'POST') {
      auditBody = JSON.parse(options.body)
      return json([{ id: 'report-event-id', ...auditBody }])
    }
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request({ investigation_count: 1, evidence_count: 2, timeline_count: 3, contradiction_count: 4, report_type: 'json', report_sha256: reportSha }), res)
    assert.equal(res.statusCode, 201)
    assert.equal(auditBody.details.report_sha256, reportSha)
    assert.equal(auditBody.details.report_type, 'json')
  } finally { globalThis.fetch = oldFetch }
})

test('rejects malformed report digests', async () => {
  const oldFetch = globalThis.fetch
  let inserted = false
  globalThis.fetch = async url => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/investigation_events')) inserted = true
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request({ investigation_count: 1, evidence_count: 2, timeline_count: 3, contradiction_count: 4, report_type: 'json', report_sha256: 'bad' }), res)
    assert.equal(res.statusCode, 400)
    assert.equal(inserted, false)
  } finally { globalThis.fetch = oldFetch }
})
