const SESSION_KEY = 'forensicquery-auth-v1'
const API_URL = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '')
const API_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY

export const authConfigured = Boolean(API_URL && API_KEY)

function saveSession(session) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  else localStorage.removeItem(SESSION_KEY)
}

function readSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') } catch { return null }
}

async function request(path, body, token) {
  if (!authConfigured) throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to frontend/.env.local.')
  const response = await fetch(`${API_URL}/auth/v1/${path}`, {
    method: 'POST',
    headers: {
      apikey: API_KEY,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = data.msg || data.message || data.error_description || data.error || 'Authentication request failed.'
    throw new Error(message)
  }
  return data
}

function normalizeSession(data) {
  if (!data?.access_token || !data?.refresh_token) return null
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
    user: data.user || null,
  }
}

export async function signIn(email, password) {
  const data = await request('token?grant_type=password', { email, password })
  const session = normalizeSession(data)
  if (!session) throw new Error('Supabase did not return a valid session.')
  saveSession(session)
  return session
}

export async function signUp(email, password) {
  const data = await request('signup', { email, password })
  const session = normalizeSession(data)
  if (session) saveSession(session)
  return { session, user: data.user || null }
}

export async function refreshSession(session = readSession()) {
  if (!session?.refresh_token) return null
  try {
    const data = await request('token?grant_type=refresh_token', { refresh_token: session.refresh_token })
    const next = normalizeSession(data)
    if (!next) throw new Error('Session refresh returned no session.')
    saveSession(next)
    return next
  } catch (error) {
    saveSession(null)
    throw error
  }
}

export async function restoreSession() {
  const session = readSession()
  if (!session) return null
  if (session.expires_at * 1000 < Date.now() + 60_000) return refreshSession(session)
  return session
}

export async function signOut(session = readSession()) {
  try {
    if (session?.access_token && authConfigured) {
      await fetch(`${API_URL}/auth/v1/logout`, {
        method: 'POST',
        headers: { apikey: API_KEY, Authorization: `Bearer ${session.access_token}` },
      })
    }
  } finally {
    saveSession(null)
  }
}

export function getStoredSession() { return readSession() }
