import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cookies, assertSameOrigin, verifyCsrf, checkBodySize, rateLimit, setSessionCookies, clearSessionCookies,
} from '../api/_lib/security.js'

function response() {
  const headers = new Map()
  return {
    setHeader(name, value) { headers.set(name.toLowerCase(), value) },
    getHeader(name) { return headers.get(name.toLowerCase()) },
    headers,
  }
}

test('cookie parser decodes values and tolerates malformed encoding', () => {
  const parsed = cookies({ headers: { cookie: 'a=hello%20world; b=%E0%A4%A; empty=; noequals' } })
  assert.equal(parsed.a, 'hello world')
  assert.equal(parsed.b, '')
  assert.equal(parsed.empty, '')
})

test('same-origin guard rejects missing and hostile origins', () => {
  process.env.APP_ORIGIN = 'https://app.example.test'
  assert.throws(() => assertSameOrigin({ headers: { origin: 'https://evil.example' } }), { status: 403 })
  assert.throws(() => assertSameOrigin({ headers: {} }), { status: 403 })
  assert.doesNotThrow(() => assertSameOrigin({ headers: { origin: 'https://app.example.test' } }))
  delete process.env.APP_ORIGIN
})

test('CSRF requires matching cookie and header from the configured origin', () => {
  process.env.APP_ORIGIN = 'https://app.example.test'
  const req = { headers: { origin: 'https://app.example.test', cookie: 'fq_csrf=' + 'a'.repeat(64), 'x-csrf-token': 'a'.repeat(64) } }
  assert.doesNotThrow(() => verifyCsrf(req))
  assert.throws(() => verifyCsrf({ headers: { ...req.headers, 'x-csrf-token': 'b'.repeat(64) } }), { status: 403 })
  delete process.env.APP_ORIGIN
})

test('request body limit rejects oversized declared and serialized bodies', () => {
  assert.throws(() => checkBodySize({ headers: { 'content-length': '70000' }, body: {} }), { status: 413 })
  assert.throws(() => checkBodySize({ headers: {}, body: { value: 'x'.repeat(66000) } }), { status: 413 })
  assert.doesNotThrow(() => checkBodySize({ headers: { 'content-length': '2' }, body: { ok: true } }))
})

test('rate limiter fails closed when Supabase configuration is missing', async () => {
  const oldUrl = process.env.SUPABASE_URL
  const oldKey = process.env.SUPABASE_PUBLISHABLE_KEY
  delete process.env.SUPABASE_URL
  delete process.env.SUPABASE_PUBLISHABLE_KEY
  assert.equal(await rateLimit({ headers: {} }, 'api'), false)
  if (oldUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = oldUrl
  if (oldKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY; else process.env.SUPABASE_PUBLISHABLE_KEY = oldKey
})

test('rate limiter calls the database RPC using the publishable API key', async () => {
  const oldFetch = globalThis.fetch
  process.env.SUPABASE_URL = 'https://project.example.test'
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'
  let request
  globalThis.fetch = async (url, options) => {
    request = { url, options }
    return { ok: true, json: async () => true }
  }
  try {
    const allowed = await rateLimit({ headers: {} }, 'api', 'user-access-token')
    assert.equal(allowed, true)
    assert.equal(request.url, 'https://project.example.test/rest/v1/rpc/consume_user_rate_limit')
    assert.equal(request.options.headers.apikey, 'sb_publishable_test')
    assert.equal(request.options.headers.Authorization, 'Bearer user-access-token')
    const body = JSON.parse(request.options.body)
    assert.deepEqual(body, { p_action: 'api' })
  } finally {
    globalThis.fetch = oldFetch
    delete process.env.SUPABASE_URL
    delete process.env.SUPABASE_PUBLISHABLE_KEY
  }
})

test('upload rate limit is stricter than general API traffic', async () => {
  const oldFetch = globalThis.fetch
  process.env.SUPABASE_URL = 'https://project.example.test'
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'
  let body
  globalThis.fetch = async (_url, options) => {
    body = JSON.parse(options.body)
    return { ok: true, json: async () => true }
  }
  try {
    assert.equal(await rateLimit({ headers: {} }, 'upload', 'user-access-token'), true)
    assert.deepEqual(body, { p_action: 'upload' })
  } finally {
    globalThis.fetch = oldFetch
    delete process.env.SUPABASE_URL
    delete process.env.SUPABASE_PUBLISHABLE_KEY
  }
})

test('session cookie rotation preserves a CSRF cookie already set on the response', () => {
  const res = response()
  res.setHeader('Set-Cookie', 'fq_csrf=' + 'c'.repeat(64) + '; Path=/; SameSite=Lax')
  setSessionCookies(res, { headers: {} }, { access_token: 'access', refresh_token: 'refresh', expires_in: 3600 })
  const cookies = res.getHeader('Set-Cookie')
  assert.equal(cookies.length, 3)
  assert.match(cookies[0], /^fq_csrf=/)
  assert.match(cookies[1], /^fq_access=/)
  assert.match(cookies[2], /^fq_refresh=/)
})

test('clearing session cookies preserves other response cookies', () => {
  const res = response()
  res.setHeader('Set-Cookie', 'fq_csrf=' + 'd'.repeat(64) + '; Path=/; SameSite=Lax')
  clearSessionCookies(res, { headers: {} })
  const cookies = res.getHeader('Set-Cookie')
  assert.equal(cookies.length, 3)
  assert.match(cookies[0], /^fq_csrf=/)
  assert.match(cookies[1], /^fq_access=/)
  assert.match(cookies[2], /^fq_refresh=/)
})

test('optional AI requests have a stricter per-user rate limit', async () => {
  const oldFetch = globalThis.fetch
  process.env.SUPABASE_URL = 'https://project.example.test'
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'
  let body
  globalThis.fetch = async (_url, options) => {
    body = JSON.parse(options.body)
    return { ok: true, json: async () => true }
  }
  try {
    assert.equal(await rateLimit({ headers: {} }, 'ai', 'user-access-token'), true)
    assert.deepEqual(body, { p_action: 'ai' })
  } finally {
    globalThis.fetch = oldFetch
    delete process.env.SUPABASE_URL
    delete process.env.SUPABASE_PUBLISHABLE_KEY
  }
})

test('expensive evidence operations have bounded per-user action limits', async () => {
  const oldFetch = globalThis.fetch
  process.env.SUPABASE_URL = 'https://project.example.test'
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'
  const calls = []
  globalThis.fetch = async (_url, options) => {
    calls.push(JSON.parse(options.body))
    return { ok: true, json: async () => true }
  }
  try {
    for (const action of ['process', 'download', 'search', 'report']) {
      assert.equal(await rateLimit({ headers: {} }, action, 'user-access-token'), true)
    }
    assert.deepEqual(calls.map(call => call.p_action), ['process', 'download', 'search', 'report'])
  } finally {
    globalThis.fetch = oldFetch
    delete process.env.SUPABASE_URL
    delete process.env.SUPABASE_PUBLISHABLE_KEY
  }
})

test('Vercel preview requests are restricted to the exact deployment origin', () => {
  const previous = {
    app: process.env.APP_ORIGIN,
    env: process.env.VERCEL_ENV,
    url: process.env.VERCEL_URL,
    node: process.env.NODE_ENV,
  }
  process.env.APP_ORIGIN = 'https://forensicquery.example'
  process.env.VERCEL_ENV = 'preview'
  process.env.VERCEL_URL = 'forensicquery-git-feature.vercel.app'
  try {
    assert.doesNotThrow(() => assertSameOrigin({ headers: { origin: 'https://forensicquery-git-feature.vercel.app' } }))
    assert.throws(() => assertSameOrigin({ headers: { origin: 'https://forensicquery.example' } }), { status: 403 })
    assert.throws(() => assertSameOrigin({ headers: { origin: 'https://attacker.example' } }), { status: 403 })
  } finally {
    if (previous.app === undefined) delete process.env.APP_ORIGIN; else process.env.APP_ORIGIN = previous.app
    if (previous.env === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = previous.env
    if (previous.url === undefined) delete process.env.VERCEL_URL; else process.env.VERCEL_URL = previous.url
    if (previous.node === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previous.node
  }
})

test('anonymous sign-in and sign-up do not call the public rate-limit RPC', async () => {
  const signin = await (await import('node:fs/promises')).readFile(new URL('../server/routes/auth/signin.js', import.meta.url), 'utf8')
  const signup = await (await import('node:fs/promises')).readFile(new URL('../server/routes/auth/signup.js', import.meta.url), 'utf8')
  assert.doesNotMatch(signin, /rateLimit\(/)
  assert.doesNotMatch(signup, /rateLimit\(/)
})
