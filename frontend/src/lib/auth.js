let csrfToken = ''
let refreshPromise = null

export const authConfigured = true

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin', cache: 'no-store', ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) },
  })
  const data = await response.json().catch(() => ({}))
  if (data.csrfToken) csrfToken = data.csrfToken
  if (!response.ok) throw new Error(data.error || 'Authentication request failed.')
  return data
}

function csrfHeaders() { return { 'X-CSRF-Token': csrfToken } }

export async function signIn(email, password) {
  const data = await api('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email, password }) })
  if (!data.user) throw new Error('Sign-in did not return an authenticated user.')
  return { user: data.user }
}
export async function signUp(email, password) {
  const data = await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email, password }) })
  return { session: data.user ? { user: data.user } : null, user: data.user || null, confirmationRequired: data.confirmationRequired }
}
export async function restoreSession() {
  const data = await api('/api/auth/session')
  return data.user ? { user: data.user, aal: data.aal, mfaRequired: data.mfaRequired, mfaSetupRequired: data.mfaSetupRequired } : null
}
export async function refreshSession() {
  if (!refreshPromise) refreshPromise = restoreSession().finally(() => { refreshPromise = null })
  return refreshPromise
}
export async function signOut() {
  try {
    await getCsrfToken()
    await api('/api/auth/signout', { method: 'POST', headers: csrfHeaders() })
  } finally { csrfToken = '' }
}
export async function getCsrfToken() {
  if (!csrfToken) await restoreSession()
  if (!csrfToken) throw new Error('Could not establish a secure request token. Refresh and retry.')
  return csrfToken
}
export async function loadMfaStatus() { return api('/api/auth/mfa') }
export async function enrollMfa() {
  await getCsrfToken()
  return api('/api/auth/mfa', { method: 'POST', headers: csrfHeaders(), body: JSON.stringify({ action: 'enroll' }) })
}
export async function challengeMfa(factorId) {
  await getCsrfToken()
  return api('/api/auth/mfa', { method: 'POST', headers: csrfHeaders(), body: JSON.stringify({ action: 'challenge', factorId }) })
}
export async function verifyMfa(factorId, challengeId, code) {
  await getCsrfToken()
  return api('/api/auth/mfa', { method: 'POST', headers: csrfHeaders(), body: JSON.stringify({ action: 'verify', factorId, challengeId, code }) })
}
