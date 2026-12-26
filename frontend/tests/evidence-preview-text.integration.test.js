import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: handler } = await import('../server/routes/evidence/preview-text.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const EVIDENCE_ID = '22222222-2222-4222-8222-222222222222'
const csrf = 'c'.repeat(64)
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
function request() {
  return { method: 'GET', query: { id: EVIDENCE_ID }, headers: {
    cookie: `fq_access=${token}; fq_csrf=${csrf}`,
  } }
}
function response() {
  return { statusCode: 200, headers: {}, setHeader(k,v){this.headers[k]=v}, getHeader(k){return this.headers[k]},
    status(code){this.statusCode=code;return this}, json(body){this.body=body;return this} }
}
const json = (value, status = 200) => new Response(JSON.stringify(value), { status })

test('returns bounded native extracted text and records a viewed event', async () => {
  const oldFetch = globalThis.fetch
  let eventBody
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([{
      id: EVIDENCE_ID, owner_id: USER_ID, file_name: 'report.docx', upload_status: 'verified',
      extracted_text: 'First line\nSecond line', ocr_text: 'OCR fallback text',
    }])
    if (String(url).includes('/rest/v1/evidence_events') && options.method === 'POST') { eventBody = JSON.parse(options.body); return json([]) }
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.extraction_method, 'native')
    assert.equal(res.body.line_count, 2)
    assert.match(res.body.text, /Second line/)
    assert.equal(res.body.audit_recorded, true)
    assert.equal(eventBody.event_type, 'viewed')
    assert.equal(eventBody.details.preview_source, 'native')
  } finally { globalThis.fetch = oldFetch }
})

test('uses OCR text when no native extraction exists', async () => {
  const oldFetch = globalThis.fetch
  globalThis.fetch = async url => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([{
      id: EVIDENCE_ID, owner_id: USER_ID, file_name: 'scan.pdf', upload_status: 'verified',
      extracted_text: '', ocr_text: 'Recognized text',
    }])
    if (String(url).includes('/rest/v1/evidence_events')) return json([])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.extraction_method, 'ocr')
    assert.equal(res.body.text, 'Recognized text')
  } finally { globalThis.fetch = oldFetch }
})

test('does not return indexed text for unverified evidence', async () => {
  const oldFetch = globalThis.fetch
  globalThis.fetch = async url => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([{
      id: EVIDENCE_ID, owner_id: USER_ID, upload_status: 'upload_pending', extracted_text: 'pending',
    }])
    throw new Error('Audit must not be written for unverified evidence.')
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 409)
  } finally { globalThis.fetch = oldFetch }
})


test('does not disclose indexed text when the evidence owner differs', async () => {
  const oldFetch = globalThis.fetch
  let auditAttempted = false
  globalThis.fetch = async url => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([{
      id: EVIDENCE_ID, owner_id: '33333333-3333-4333-8333-333333333333',
      upload_status: 'verified', extracted_text: 'private text',
    }])
    if (String(url).includes('/rest/v1/evidence_events')) auditAttempted = true
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 404)
    assert.equal(auditAttempted, false)
    assert.equal(res.body.text, undefined)
  } finally { globalThis.fetch = oldFetch }
})

test('falls back to native text when optional OCR columns are not deployed', async () => {
  const oldFetch = globalThis.fetch
  let evidenceReads = 0
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) {
      evidenceReads += 1
      if (evidenceReads === 1) return json({ code: '42703', message: 'column ocr_text does not exist' }, 400)
      return json([{
        id: EVIDENCE_ID, owner_id: USER_ID, file_name: 'notes.txt',
        upload_status: 'verified', extracted_text: 'legacy native extraction',
      }])
    }
    if (String(url).includes('/rest/v1/evidence_events') && options.method === 'POST') return json([])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(evidenceReads, 2)
    assert.equal(res.body.text, 'legacy native extraction')
    assert.equal(res.body.extraction_method, 'native')
  } finally { globalThis.fetch = oldFetch }
})

test('caps long extracted-text previews', async () => {
  const oldFetch = globalThis.fetch
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return json([{
      id: EVIDENCE_ID, owner_id: USER_ID, file_name: 'long.txt',
      upload_status: 'verified', extracted_text: 'x'.repeat(50001),
    }])
    if (String(url).includes('/rest/v1/evidence_events') && options.method === 'POST') return json([])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.text.length, 50000)
    assert.equal(res.body.truncated, true)
  } finally { globalThis.fetch = oldFetch }
})
