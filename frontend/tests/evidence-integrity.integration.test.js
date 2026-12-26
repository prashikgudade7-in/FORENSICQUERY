import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: verifyHandler } = await import('../server/routes/evidence/verify.js')
const { default: chainHandler } = await import('../server/routes/evidence/chain-verify.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const EVIDENCE_ID = '22222222-2222-4222-8222-222222222222'
const csrf = 'a'.repeat(64)
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
const bytes = Buffer.from('verified forensic evidence bytes')
const digest = createHash('sha256').update(bytes).digest('hex')
function request() {
  const body = { id: EVIDENCE_ID }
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
const record = expected => ({
  id: EVIDENCE_ID, owner_id: USER_ID, storage_path: `${USER_ID}/unlinked/${EVIDENCE_ID}/evidence.txt`,
  file_name: 'evidence.txt', sha256: expected, upload_status: 'verified',
})

test('re-verifies stored bytes and records a successful integrity event', async () => {
  const oldFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'GET') return json([record(digest)])
    if (String(url).includes('/storage/v1/object/authenticated/')) return new Response(bytes)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'PATCH') return json([{ id: EVIDENCE_ID }])
    if (String(url).includes('/rest/v1/evidence_events') && options.method === 'POST') return json([{ id: 'event-id' }])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await verifyHandler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.verified, true)
    assert.equal(res.body.actual_sha256, digest)
    const patch = calls.find(x => x.url.includes('/rest/v1/evidence_records?') && x.options.method === 'PATCH')
    assert.equal(JSON.parse(patch.options.body).integrity_label, 'Verified')
    const event = calls.find(x => x.url.includes('/rest/v1/evidence_events'))
    assert.equal(JSON.parse(event.options.body).event_type, 'integrity_check_passed')
  } finally { globalThis.fetch = oldFetch }
})

test('flags a digest mismatch without changing the stored digest', async () => {
  const oldFetch = globalThis.fetch
  let patchBody
  let eventBody
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'GET') return json([record('0'.repeat(64))])
    if (String(url).includes('/storage/v1/object/authenticated/')) return new Response(bytes)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'PATCH') { patchBody = JSON.parse(options.body); return json([{ id: EVIDENCE_ID }]) }
    if (String(url).includes('/rest/v1/evidence_events') && options.method === 'POST') { eventBody = JSON.parse(options.body); return json([{ id: 'event-id' }]) }
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await verifyHandler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.verified, false)
    assert.equal(patchBody.integrity_label, 'Mismatch')
    assert.equal(patchBody.sha256, undefined)
    assert.equal(eventBody.event_type, 'integrity_check_failed')
  } finally { globalThis.fetch = oldFetch }
})

test('verifies the authenticated owner event chain through the RPC', async () => {
  const oldFetch = globalThis.fetch
  let called = false
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/rpc/verify_evidence_event_chain')) { called = true; return json(true) }
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await chainHandler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.verified, true)
    assert.equal(called, true)
  } finally { globalThis.fetch = oldFetch }
})
