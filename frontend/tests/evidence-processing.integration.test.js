import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: handler } = await import('../server/routes/evidence/process.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const EVIDENCE_ID = '22222222-2222-4222-8222-222222222222'
const csrf = 'a'.repeat(64)
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`

function makeRequest(id = EVIDENCE_ID) {
  return {
    method: 'POST',
    headers: {
      origin: 'http://localhost:5173',
      cookie: `fq_access=${token}; fq_csrf=${csrf}`,
      'x-csrf-token': csrf,
      'content-length': '64',
    },
    body: { id },
  }
}
function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}
function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
}

test('processes verified UTF-8 text, stores extracted content and records audit event', async () => {
  const oldFetch = globalThis.fetch
  const calls = []
  const record = {
    id: EVIDENCE_ID, owner_id: USER_ID, file_name: 'access.log',
    mime_type: 'text/plain', storage_path: `${USER_ID}/unlinked/${EVIDENCE_ID}/access.log`,
    upload_status: 'verified', processing_status: 'not_processed',
    name: 'Access log', sha256: 'a'.repeat(64),
  }
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return jsonResponse({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return jsonResponse(true)
    if (String(url).includes('/storage/v1/object/authenticated/')) return new Response('2026-12-26T10:00:00Z login successful for alice', { status: 200 })
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'GET') return jsonResponse([record])
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'PATCH') {
      const body = JSON.parse(options.body)
      return jsonResponse([{ ...record, ...body }])
    }
    if (String(url).includes('/rest/v1/evidence_events')) return jsonResponse([])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = makeResponse()
    await handler(makeRequest(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.processing_status, 'processed')
    assert.equal(res.body.characters, 47)
    const update = calls.find(call => call.url.includes('/rest/v1/evidence_records?') && call.options.method === 'PATCH' && JSON.parse(call.options.body).extracted_text)
    assert.ok(update)
    assert.match(JSON.parse(update.options.body).extracted_text, /login successful for alice/)
    assert.ok(calls.some(call => call.url.includes('/rest/v1/evidence_events')))
  } finally {
    globalThis.fetch = oldFetch
  }
})

test('refuses another account evidence record before touching storage', async () => {
  const oldFetch = globalThis.fetch
  let storageRequested = false
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return jsonResponse({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return jsonResponse(true)
    if (String(url).includes('/rest/v1/evidence_records?')) return jsonResponse([])
    if (String(url).includes('/storage/')) storageRequested = true
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = makeResponse()
    await handler(makeRequest(), res)
    assert.equal(res.statusCode, 404)
    assert.equal(storageRequested, false)
  } finally {
    globalThis.fetch = oldFetch
  }
})

test('marks image formats unsupported by native text extraction without reading object bytes', async () => {
  const oldFetch = globalThis.fetch
  const record = {
    id: EVIDENCE_ID, owner_id: USER_ID, file_name: 'scan.png',
    mime_type: 'image/png', storage_path: `${USER_ID}/unlinked/${EVIDENCE_ID}/scan.png`,
    upload_status: 'verified', processing_status: 'not_processed',
    name: 'Scanned document', sha256: 'b'.repeat(64),
  }
  let storageRequested = false
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return jsonResponse({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return jsonResponse(true)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'GET') return jsonResponse([record])
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'PATCH') return jsonResponse([{ ...record, ...JSON.parse(options.body) }])
    if (String(url).includes('/storage/')) storageRequested = true
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = makeResponse()
    await handler(makeRequest(), res)
    assert.equal(res.statusCode, 415)
    assert.equal(storageRequested, false)
  } finally {
    globalThis.fetch = oldFetch
  }
})


test('rejects a duplicate processing claim before retrieving the object', async () => {
  const oldFetch = globalThis.fetch
  let storageRequested = false
  let claimQuery = ''
  const record = {
    id: EVIDENCE_ID, owner_id: USER_ID, file_name: 'access.log',
    mime_type: 'text/plain', storage_path: `${USER_ID}/unlinked/${EVIDENCE_ID}/access.log`,
    upload_status: 'verified', processing_status: 'not_processed',
    name: 'Access log', sha256: 'c'.repeat(64),
  }
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/auth/v1/user')) return jsonResponse({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return jsonResponse(true)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'GET') return jsonResponse([record])
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'PATCH') {
      claimQuery = String(url)
      return jsonResponse([])
    }
    if (String(url).includes('/storage/')) storageRequested = true
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = makeResponse()
    await handler(makeRequest(), res)
    assert.equal(res.statusCode, 409)
    assert.match(claimQuery, /processing_status=neq\.processing/)
    assert.equal(storageRequested, false)
  } finally {
    globalThis.fetch = oldFetch
  }
})


test('extracts embedded PDF text without external OCR', async () => {
  const oldFetch = globalThis.fetch
  const record = {
    id: EVIDENCE_ID, owner_id: USER_ID, file_name: 'report.pdf',
    mime_type: 'application/pdf', storage_path: `${USER_ID}/unlinked/${EVIDENCE_ID}/report.pdf`,
    upload_status: 'verified', processing_status: 'not_processed',
    name: 'Report', sha256: 'd'.repeat(64),
  }
  const pdf = Buffer.from('%PDF-1.4\\n1 0 obj << /Length 40 >> stream\\nBT (Login successful) Tj ET\\nendstream\\n%%EOF', 'latin1')
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return jsonResponse({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return jsonResponse(true)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'GET') return jsonResponse([record])
    if (String(url).includes('/storage/v1/object/authenticated/')) return new Response(pdf)
    if (String(url).includes('/rest/v1/evidence_records?') && options.method === 'PATCH') return jsonResponse([{ ...record, ...JSON.parse(options.body) }])
    if (String(url).includes('/rest/v1/evidence_events')) return jsonResponse([])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = makeResponse()
    await handler(makeRequest(), res)
    assert.equal(res.statusCode, 200)
    assert.match(JSON.parse(calls.find(call => call.options.method === 'PATCH' && call.options.body?.includes('extracted_text')).options.body).extracted_text, /Login successful/)
    assert.equal(res.body.format, '.pdf')
  } finally { globalThis.fetch = oldFetch }
})
