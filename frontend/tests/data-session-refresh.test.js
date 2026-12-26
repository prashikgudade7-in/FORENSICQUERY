import test from 'node:test'
import assert from 'node:assert/strict'
import { loadWorkspace } from '../src/lib/data.js'

const json = (value, status = 200) => new Response(JSON.stringify(value), { status })

test('concurrent workspace requests share one session refresh and retry once', async () => {
  const oldFetch = globalThis.fetch
  const calls = new Map()
  let refreshCalls = 0
  globalThis.fetch = async path => {
    const target = String(path)
    calls.set(target, (calls.get(target) || 0) + 1)
    if (target === '/api/auth/session') {
      refreshCalls++
      await new Promise(resolve => setTimeout(resolve, 10))
      return json({ user: { id: 'test-user' }, aal: 'aal2', csrfToken: 'c'.repeat(64) })
    }
    if (['/api/investigations', '/api/evidence', '/api/audit'].includes(target)) {
      if (calls.get(target) === 1) return json({ error: 'Session expired.' }, 401)
      if (target === '/api/investigations') return json({ investigations: [] })
      if (target === '/api/evidence') return json({ evidence: [] })
      return json({ events: [] })
    }
    throw new Error('Unexpected request: ' + target)
  }
  try {
    const workspace = await loadWorkspace()
    assert.deepEqual(workspace.cases, [])
    assert.deepEqual(workspace.evidence, [])
    assert.deepEqual(workspace.activity, [])
    assert.equal(refreshCalls, 1)
    for (const path of ['/api/investigations', '/api/evidence', '/api/audit']) assert.equal(calls.get(path), 2)
  } finally { globalThis.fetch = oldFetch }
})

test('workspace request preserves the original 401 when session refresh fails', async () => {
  const oldFetch = globalThis.fetch
  let refreshCalls = 0
  globalThis.fetch = async path => {
    const target = String(path)
    if (target === '/api/auth/session') {
      refreshCalls++
      return json({ error: 'Refresh token expired.' }, 401)
    }
    if (target === '/api/investigations') return json({ error: 'Session expired.' }, 401)
    if (target === '/api/evidence' || target === '/api/audit') return json({ error: 'Session expired.' }, 401)
    throw new Error('Unexpected request: ' + target)
  }
  try {
    await assert.rejects(loadWorkspace(), error => error.status === 401)
    assert.equal(refreshCalls, 1)
  } finally { globalThis.fetch = oldFetch }
})
