import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: handler } = await import('../server/routes/audit.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const csrf = 'c'.repeat(64)
const token = 'e30.' + Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url') + '.signature'

function request() {
  return {
    method: 'GET',
    headers: { cookie: 'fq_access=' + token + '; fq_csrf=' + csrf },
    query: {},
  }
}
function response() {
  return {
    statusCode: 200, headers: {},
    setHeader(k, v) { this.headers[k] = v },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}
const json = (value, status = 200) => new Response(JSON.stringify(value), { status })

test('audit API falls back to the base event projection when hash-chain columns are not migrated', async () => {
  const oldFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_events?') && String(url).includes('chain_sequence')) {
      return json({ code: 'PGRST204', message: 'column chain_sequence was not found in the schema cache' }, 400)
    }
    if (String(url).includes('/rest/v1/evidence_events?')) return json([{ id: 'event-1', event_type: 'registered', created_at: '2026-12-26T10:00:00Z' }])
    if (String(url).includes('/rest/v1/investigation_events?')) return json([])
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.events.length, 1)
    assert.equal(res.body.events[0].id, 'event-1')
    assert.equal(calls.filter(x => x.url.includes('/rest/v1/evidence_events?')).length, 2)
  } finally { globalThis.fetch = oldFetch }
})

test('audit API does not mask unrelated permission errors as a missing chain migration', async () => {
  const oldFetch = globalThis.fetch
  let evidenceRequests = 0
  globalThis.fetch = async (url) => {
    if (String(url).includes('/auth/v1/user')) return json({ id: USER_ID })
    if (String(url).includes('/rpc/consume_user_rate_limit')) return json(true)
    if (String(url).includes('/rest/v1/evidence_events?')) {
      evidenceRequests++
      return json({ code: '42501', message: 'permission denied' }, 403)
    }
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await handler(request(), res)
    assert.equal(res.statusCode, 403)
    assert.equal(evidenceRequests, 1)
  } finally { globalThis.fetch = oldFetch }
})
