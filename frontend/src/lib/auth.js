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
  if (!currentUser) return null
  const assurance = await api('/api/mfa')
  if (assurance.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2') {
    const factor = (assurance.factors || []).find(item => item.factor_type === 'totp' && item.status === 'verified')
    if (!factor) return { user: currentUser }
    const challenge = await api('/api/mfa', { action: 'challenge', factorId: factor.id })
    return { user: currentUser, needsMfa: true, factorId: factor.id, challengeId: challenge.challenge.id }
  }
  return { user: currentUser }
}
export async function signIn(email, password) {
  const data = await api('/api/auth', { action: 'signin', email: email.trim().toLowerCase(), password })
  currentUser = data.user || null
  if (!currentUser) throw new Error('The server did not return an authenticated user.')
  const assurance = await api('/api/mfa')
  if (assurance.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2') {
    const factor = (assurance.factors || []).find(item => item.factor_type === 'totp' && item.status === 'verified')
    if (!factor) throw new Error('MFA is required but no verified authenticator factor is available.')
    const challenge = await api('/api/mfa', { action: 'challenge', factorId: factor.id })
    return { user: currentUser, needsMfa: true, factorId: factor.id, challengeId: challenge.challenge.id }
  }
  return { user: currentUser }
}
export async function signUp(email, password) {
  const data = await api('/api/auth', { action: 'signup', email: email.trim().toLowerCase(), password })
  currentUser = data.user || null
  return { session: currentUser ? { user: currentUser } : null, user: currentUser, needsEmailConfirmation: data.needsEmailConfirmation }
}
export async function confirmEmail(accessToken, refreshToken) {
  const data = await api('/api/auth', { action: 'confirm', access_token: accessToken, refresh_token: refreshToken })
  currentUser = data.user || null
  if (!currentUser) throw new Error('Email confirmation did not create a valid session.')
  return { user: currentUser }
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

export async function completeMfaLogin(factorId, challengeId, code) {
  const result = await api('/api/mfa', { action: 'verify', factorId, challengeId, code })
  if (!result.verified || result.currentLevel !== 'aal2') throw new Error('The authenticator challenge did not establish AAL2.')
  return { user: currentUser }
}
