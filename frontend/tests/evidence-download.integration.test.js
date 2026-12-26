import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'
const { default: handler } = await import('../server/routes/evidence/download.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const EVIDENCE_ID = '22222222-2222-4222-8222-222222222222'
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
const csrf = 'b'.repeat(64)
function request(purpose = 'download') { const body = { id: EVIDENCE_ID, purpose }; return { method: 'POST', headers: { origin: 'http://localhost:5173', cookie: `fq_access=${token}; fq_csrf=${csrf}`, 'x-csrf-token': csrf, 'content-length': String(JSON.stringify(body).length) }, body } }
function response() { return { statusCode: 200, headers: {}, setHeader(k,v){this.headers[k]=v}, status(c){this.statusCode=c;return this}, json(body){this.body=body;return this} } }
const json = value => new Response(JSON.stringify(value), { status: 200 })

test('issues short-lived signed URL only for verified owner evidence and audits export', async () => {
  const oldFetch = globalThis.fetch
  const calls = []
  const record = { id: EVIDENCE_ID, owner_id: USER_ID, storage_path: `${USER_ID}/unlinked/${EVIDENCE_ID}/notes.txt`, upload_status: 'verified' }
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([record])
    if (String(url).includes('/storage/v1/object/sign/')) return json({ signedURL: '/object/sign/forensic-evidence/notes.txt?token=temporary' })
    if (String(url).includes('/rest/v1/evidence_events')) return json([])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.expires_in, 60)
    assert.equal(new URL(res.body.download_url).origin, process.env.SUPABASE_URL)
    const audit = calls.find(call => call.url.includes('/rest/v1/evidence_events'))
    assert.equal(JSON.parse(audit.options.body).event_type, 'exported')
  } finally { globalThis.fetch = oldFetch }
})

test('refuses downloads for records that are not verified', async () => {
  const oldFetch = globalThis.fetch
  let signedRequested = false
  globalThis.fetch = async url => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([{ id: EVIDENCE_ID, owner_id: USER_ID, storage_path: 'private/path', upload_status: 'upload_pending' }])
    if (String(url).includes('/storage/v1/object/sign/')) signedRequested = true
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 409)
    assert.equal(signedRequested, false)
  } finally { globalThis.fetch = oldFetch }
})


test('records preview access as viewed rather than exported', async () => {
  const oldFetch = globalThis.fetch
  let eventBody
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([{ id: EVIDENCE_ID, owner_id: USER_ID, storage_path: `${USER_ID}/unlinked/${EVIDENCE_ID}/notes.txt`, upload_status: 'verified' }])
    if (String(url).includes('/storage/v1/object/sign/')) return json({ signedURL: '/object/sign/forensic-evidence/notes.txt?token=temporary' })
    if (String(url).includes('/rest/v1/evidence_events')) { eventBody = JSON.parse(options.body); return json([]) }
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request('preview'), res)
    assert.equal(res.statusCode, 200)
    assert.equal(eventBody.event_type, 'viewed')
    assert.equal(eventBody.details.access_method, 'preview')
  } finally { globalThis.fetch = oldFetch }
})
