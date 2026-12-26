import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: handler } = await import('../server/routes/evidence/upload-intent.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const EVIDENCE_ID = '22222222-2222-4222-8222-222222222222'
const csrf = 'c'.repeat(64)
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`

function request(body) {
  return { method: 'POST', headers: {
    origin: 'http://localhost:5173',
    cookie: `fq_access=${token}; fq_csrf=${csrf}`,
    'x-csrf-token': csrf,
    'content-length': String(JSON.stringify(body).length),
  }, body }
}
function response() {
  return { statusCode: 200, headers: {}, setHeader(k,v){this.headers[k]=v},
    status(code){this.statusCode=code;return this}, json(body){this.body=body;return this} }
}
const json = (value,status=200) => new Response(JSON.stringify(value),{status})

test('creates owner-scoped upload intent and canonicalizes browser MIME aliases', async () => {
  const oldFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records') && options.method === 'POST') {
      const body = JSON.parse(options.body)
      return json([{ ...body, id: EVIDENCE_ID }])
    }
    if (String(url).includes('/rest/v1/evidence_events') && options.method === 'POST') return json([{ id: 'registration-event' }])
    if (String(url).includes('/storage/v1/object/upload/sign/')) return json({ token: 'signed-upload-token' })
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const body = { name: 'Markdown notes', file_name: 'notes.md', file_size: 42, mime_type: 'text/plain', evidence_type: 'Document', investigation_id: null }
    const res = response()
    await handler(request(body), res)
    assert.equal(res.statusCode, 201)
    assert.equal(res.body.evidence.mime_type, 'text/markdown')
    assert.equal(res.body.audit_recorded, true)
    assert.match(res.body.upload.url, /token=signed-upload-token/)
    const insert = calls.find(call => call.url.includes('/rest/v1/evidence_records') && call.options.method === 'POST')
    assert.equal(JSON.parse(insert.options.body).owner_id, USER_ID)
    assert.equal(JSON.parse(insert.options.body).mime_type, 'text/markdown')
  } finally { globalThis.fetch = oldFetch }
})

test('rejects a MIME type that conflicts with the filename extension', async () => {
  const oldFetch = globalThis.fetch
  globalThis.fetch = async url => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    throw new Error('Database or storage must not be called for invalid metadata.')
  }
  try {
    const res = response()
    await handler(request({ name: 'Notes', file_name: 'notes.md', file_size: 42, mime_type: 'application/pdf' }), res)
    assert.equal(res.statusCode, 400)
  } finally { globalThis.fetch = oldFetch }
})
