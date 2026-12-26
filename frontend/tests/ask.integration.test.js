import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: handler } = await import('../server/routes/ask.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const EVIDENCE_ID = '22222222-2222-4222-8222-222222222222'
const csrf = 'f'.repeat(64)
const token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
const records = [{
  evidence_id: EVIDENCE_ID, evidence_name: 'Authentication log', file_name: 'auth.log',
  evidence_type: 'Log', sha256: 'a'.repeat(64),
  snippet: 'login successful for alice', relevance: 0.82,
}]
function request() {
  const body = { question: 'What happened to Alice?' }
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

async function withBackend(aiAnswer, run) {
  const oldFetch = globalThis.fetch
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url)
    if (target.includes('/auth/v1/user')) return json({ id: USER_ID })
    if (target.includes('/rpc/consume_user_rate_limit')) return json(true)
    if (target.includes('/rest/v1/rpc/search_evidence')) return json(records)
    if (target.includes('/rest/v1/evidence_records?')) return json([{
      id: EVIDENCE_ID,
      extracted_text: Array.from({ length: 11 }, (_, index) => 'unrelated event ' + (index + 1)).concat('2026-12-26T10:00:00Z login successful for alice').join('\n'),
      ocr_text: null,
      extraction_method: 'native',
    }])
    if (target.includes('/rest/v1/evidence_events')) return json([])
    if (target === 'https://ai-gateway.vercel.sh/v1/chat/completions') {
      return json({ choices: [{ message: { content: aiAnswer } }] })
    }
    throw new Error('Unexpected fetch: ' + target)
  }
  try { await run() } finally { globalThis.fetch = oldFetch }
}

test('Q&A returns indexed excerpts and source identifiers when AI is disabled', async () => {
  delete process.env.AI_GATEWAY_ENABLED
  delete process.env.AI_GATEWAY_MODEL
  delete process.env.AI_GATEWAY_API_KEY
  await withBackend('', async () => {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.mode, 'source-retrieval')
    assert.equal(res.body.sources[0].id, EVIDENCE_ID)
    assert.equal(res.body.sources[0].lineNumber, 12)
    assert.match(res.body.answer, new RegExp(EVIDENCE_ID + ':L12'))
    assert.match(res.body.answer, /indexed evidence record/)
  })
})

test('optional AI answer must cite an ID in the retrieved source set', async () => {
  process.env.AI_GATEWAY_ENABLED = 'true'
  process.env.AI_GATEWAY_MODEL = 'provider/model'
  process.env.AI_GATEWAY_API_KEY = 'gateway-test-token'
  await withBackend(`The log records a successful login for Alice [${EVIDENCE_ID}:L12].`, async () => {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.mode, 'ai-grounded')
    assert.match(res.body.answer, new RegExp(EVIDENCE_ID))
    assert.equal(res.body.sources[0].id, EVIDENCE_ID)
  })
})

test('invalid AI citations safely fall back to retrieval-only response', async () => {
  process.env.AI_GATEWAY_ENABLED = 'true'
  process.env.AI_GATEWAY_MODEL = 'provider/model'
  process.env.AI_GATEWAY_API_KEY = 'gateway-test-token'
  await withBackend('A claim with an invented source [33333333-3333-4333-8333-333333333333].', async () => {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.mode, 'source-retrieval')
    assert.equal(res.body.ai_status, 'unavailable')
    assert.match(res.body.answer, /indexed evidence record/)
  })
})
