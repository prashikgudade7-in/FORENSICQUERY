import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'
process.env.OCR_SPACE_API_KEY = 'test-ocr-key'

const { default: handler } = await import('../server/routes/evidence/ocr.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const EVIDENCE_ID = '22222222-2222-4222-8222-222222222222'
const csrf = 'f'.repeat(64)
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
function request() {
  const body = { id: EVIDENCE_ID, external_processing_consent: true }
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
const record = (fileSize = 512) => ({
  id: EVIDENCE_ID, owner_id: USER_ID, storage_path: `${USER_ID}/unlinked/${EVIDENCE_ID}/scan.pdf`,
  file_name: 'scan.pdf', file_size: fileSize, mime_type: 'application/pdf',
  sha256: 'a'.repeat(64), upload_status: 'verified',
})

test('rejects files above the OCR provider limit before fetching or transmitting bytes', async () => {
  const oldFetch = globalThis.fetch
  let storageCalled = false
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([record(1048577)])
    if (String(url).includes('/storage/')) storageCalled = true
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 413)
    assert.equal(storageCalled, false)
  } finally { globalThis.fetch = oldFetch }
})

test('sends only verified owner evidence to the OCR provider and stores the result', async () => {
  const oldFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'GET') return json([record()])
    if (String(url).includes('/storage/v1/object/authenticated/')) return new Response(Buffer.from('%PDF-1.7 test'))
    if (String(url).includes('api.ocr.space/parse/image')) {
      assert.ok(options.body instanceof FormData)
      return json({ ParsedResults: [{ ParsedText: 'Page evidence transcript' }] })
    }
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'PATCH') return json([{ id: EVIDENCE_ID }])
    if (String(url).includes('/rest/v1/evidence_events') && options.method === 'POST') return json([{ id: 'audit-id' }])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.match(res.body.text, /Page evidence transcript/)
    assert.equal(res.body.status, 'ocr_completed')
    const eventCall = calls.find(x => x.url.includes('/rest/v1/evidence_events'))
    assert.equal(JSON.parse(eventCall.options.body).event_type, 'ocr_completed')
  } finally { globalThis.fetch = oldFetch }
})


test('requires explicit external-processing consent before reading the private file', async () => {
  const oldFetch = globalThis.fetch
  let evidenceRead = false
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) evidenceRead = true
    throw new Error('No evidence or external provider request should occur without consent.')
  }
  try {
    const req = request()
    req.body = { id: EVIDENCE_ID }
    req.headers['content-length'] = String(JSON.stringify(req.body).length)
    const res = response()
    await handler(req, res)
    assert.equal(res.statusCode, 400)
    assert.match(res.body.error, /explicit consent/i)
    assert.equal(evidenceRead, false)
  } finally { globalThis.fetch = oldFetch }
})


test('rejects oversized OCR provider responses before storing extracted text', async () => {
  const oldFetch = globalThis.fetch
  let databaseUpdate = false
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'GET') return json([record()])
    if (String(url).includes('/storage/v1/object/authenticated/')) return new Response(Buffer.from('%PDF-1.7 test'))
    if (String(url).includes('api.ocr.space/parse/image')) return new Response('x'.repeat(2 * 1024 * 1024 + 1))
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'PATCH') databaseUpdate = true
    throw new Error('Oversized OCR response must not be stored.')
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 503)
    assert.match(res.body.error, /oversized response/i)
    assert.equal(databaseUpdate, false)
  } finally { globalThis.fetch = oldFetch }
})
