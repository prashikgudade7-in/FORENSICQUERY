import test from 'node:test'
import assert from 'node:assert/strict'

process.env.NODE_ENV = 'test'
process.env.APP_ORIGIN = 'http://localhost:5173'
process.env.SUPABASE_URL = 'https://project.example.test'
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'

const { default: sessionHandler } = await import('../server/routes/auth/session.js')
const USER_ID = '11111111-1111-4111-8111-111111111111'
const csrf = 'b'.repeat(64)
const aal2Token = `e30.${Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url')}.signature`
function response() {
  return { statusCode: 200, headers: {}, setHeader(k,v){this.headers[k]=v}, getHeader(k){return this.headers[k]},
    status(code){this.statusCode=code;return this}, json(body){this.body=body;return this} }
}
const json = (value, status = 200) => new Response(JSON.stringify(value), { status })

test('session endpoint refreshes an expired access token and rotates both cookies', async () => {
  const oldFetch = globalThis.fetch
  const calls = []
  const req = { method: 'GET', headers: { cookie: `fq_access=expired-access; fq_refresh=valid-refresh` } }
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    if (String(url).includes('/auth/v1/user')) return json({ message: 'expired' }, 401)
    if (String(url).includes('/auth/v1/token?grant_type=refresh_token')) {
      assert.deepEqual(JSON.parse(options.body), { refresh_token: 'valid-refresh' })
      return json({ access_token: aal2Token, refresh_token: 'rotated-refresh', user: { id: USER_ID } })
    }
    if (String(url).includes('/auth/v1/factors')) return json({ totp: [{ status: 'verified' }] })
    throw new Error('Unexpected fetch: ' + url)
  }
  try {
    const res = response()
    await sessionHandler(req, res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.user.id, USER_ID)
    assert.equal(res.body.aal, 'aal2')
    assert.equal(res.body.mfaRequired, false)
    const cookies = res.headers['Set-Cookie'].join(';')
    assert.match(cookies, /fq_access=/)
    assert.match(cookies, /fq_refresh=rotated-refresh/)
    assert.equal(calls.filter(x => x.url.includes('/auth/v1/token?grant_type=refresh_token')).length, 1)
  } finally { globalThis.fetch = oldFetch }
})

test('concurrent workspace requests share one session refresh and retry once', async () => {
  const oldFetch = globalThis.fetch
  const seen = new Set()
  let refreshCalls = 0
  globalThis.fetch = async (url, options = {}) => {
    const path = String(url)
    if (path === '/api/auth/session') {
      refreshCalls += 1
      await new Promise(resolve => setTimeout(resolve, 5))
      return json({ user: { id: USER_ID }, csrfToken: csrf, aal: 'aal2', mfaRequired: false })
    }
    if (['/api/investigations','/api/evidence','/api/audit'].includes(path)) {
      if (!seen.has(path)) { seen.add(path); return json({ error: 'expired' }, 401) }
      if (path === '/api/investigations') return json({ investigations: [] })
      if (path === '/api/evidence') return json({ evidence: [] })
      return json({ events: [] })
    }
    throw new Error('Unexpected fetch: ' + path)
  }
  try {
    const { loadWorkspace } = await import('../src/lib/data.js')
    const result = await loadWorkspace()
    assert.equal(refreshCalls, 1)
    assert.deepEqual(result.cases, [])
    assert.deepEqual(result.evidence, [])
    assert.deepEqual(result.activity, [])
  } finally { globalThis.fetch = oldFetch }
})


test('clears a stale access cookie when no refresh token is available', async () => {
  const oldFetch = globalThis.fetch
  globalThis.fetch = async url => {
    if (String(url).includes('/auth/v1/user')) return json({ message: 'expired' }, 401)
    throw new Error('No refresh token should be used.')
  }
  try {
    const req = { method: 'GET', headers: { cookie: 'fq_access=expired-access' } }
    const res = response()
    await sessionHandler(req, res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.user, null)
    assert.match(res.headers['Set-Cookie'].join(';'), /fq_access=;.*Max-Age=0/)
  } finally { globalThis.fetch = oldFetch }
})
