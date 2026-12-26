try { localStorage.removeItem('forensicquery-auth-v1') } catch {}
let currentUser = null
const CSRF_HEADER = { 'X-FQ-CSRF': '1' }

async function api(path, body) {
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    headers: { ...CSRF_HEADER, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || 'Authentication request failed.')
  return data
}
export const authConfigured = true
export async function restoreSession() {
  const data = await api('/api/auth')
  currentUser = data.user || null
  return currentUser ? { user: currentUser } : null
}
export async function signIn(email, password) {
  const data = await api('/api/auth', { action: 'signin', email: email.trim().toLowerCase(), password })
  currentUser = data.user || null
  if (!currentUser) throw new Error('The server did not return an authenticated user.')
  return { user: currentUser }
}
export async function signUp(email, password) {
  const data = await api('/api/auth', { action: 'signup', email: email.trim().toLowerCase(), password })
  currentUser = data.user || null
  return { session: currentUser ? { user: currentUser } : null, user: currentUser, needsEmailConfirmation: data.needsEmailConfirmation }
}
export async function signOut() {
  try { await api('/api/auth', { action: 'logout' }) } finally { currentUser = null }
}
export async function refreshSession() {
  const data = await api('/api/auth', { action: 'refresh' })
  currentUser = data.user || null
  return currentUser ? { user: currentUser } : null
}
export function getCurrentUser() { return currentUser }
