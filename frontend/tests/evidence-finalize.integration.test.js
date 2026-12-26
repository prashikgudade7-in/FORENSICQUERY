import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: handler } = await import('../server/routes/evidence/finalize.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const EVIDENCE_ID = '22222222-2222-4222-8222-222222222222'
const csrf = '9'.repeat(64)
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
const bytes = Buffer.from('2026-12-26T10:00:00Z evidence note')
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

test('finalize verifies file bytes, size and SHA-256 before marking evidence verified', async () => {
  const oldFetch = globalThis.fetch
  const calls = []
  const record = {
    id: EVIDENCE_ID, owner_id: USER_ID, file_name: 'notes.txt',
    file_size: bytes.length, mime_type: 'text/plain',
    storage_path: `${USER_ID}/unlinked/${EVIDENCE_ID}/notes.txt`,
    upload_status: 'upload_pending',
  }
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'GET') return json([record])
    if (String(url).includes('/storage/v1/object/authenticated/')) return new Response(bytes, { status: 200 })
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'PATCH') return json([{ ...record, ...JSON.parse(options.body) }])
    if (String(url).includes('/rest/v1/evidence_events')) return json([])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.evidence.upload_status, 'verified')
    assert.equal(res.body.evidence.integrity_label, 'Verified')
    assert.equal(res.body.evidence.sha256, createHash('sha256').update(bytes).digest('hex'))
    assert.ok(calls.some(call => call.url.includes('/rest/v1/evidence_events')))
  } finally { globalThis.fetch = oldFetch }
})

test('rejects malformed text bytes and attempts private object cleanup', async () => {
  const oldFetch = globalThis.fetch
  const calls = []
  const record = {
    id: EVIDENCE_ID, owner_id: USER_ID, file_name: 'notes.txt',
    file_size: 2, mime_type: 'text/plain',
    storage_path: `${USER_ID}/unlinked/${EVIDENCE_ID}/notes.txt`,
    upload_status: 'upload_pending',
  }
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'GET') return json([record])
    if (String(url).includes('/storage/v1/object/authenticated/')) return new Response(Buffer.from([0xff, 0xfe]), { status: 200 })
    if (String(url).includes('/storage/v1/object/forensic-evidence') && options.method === 'DELETE') return json({})
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'PATCH') return json([])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 422)
    assert.ok(calls.some(call => call.url.includes('/storage/v1/object/forensic-evidence') && call.options.method === 'DELETE'))
    const rejected = calls.find(call => call.url.includes('/rest/v1/evidence_records?') && call.options.method === 'PATCH')
    assert.equal(JSON.parse(rejected.options.body).upload_status, 'rejected')
  } finally { globalThis.fetch = oldFetch }
})
