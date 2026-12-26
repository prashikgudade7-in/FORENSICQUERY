import { useEffect, useState } from 'react'
import App from './App.jsx'
import { authConfigured, refreshSession, restoreSession, signIn, signOut, signUp } from './lib/auth.js'

export default function AuthGate() {
  const [session, setSession] = useState(null)
  const [checking, setChecking] = useState(true)
  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true
    restoreSession().then(value => { if (active) setSession(value) })
      .catch(() => { if (active) setSession(null) })
      .finally(() => { if (active) setChecking(false) })
    const onStorage = event => {
      if (event.key === 'forensicquery-auth-v1') {
        try { setSession(event.newValue ? JSON.parse(event.newValue) : null) } catch { setSession(null) }
      }
    }
    window.addEventListener('storage', onStorage)
    return () => { active = false; window.removeEventListener('storage', onStorage) }
  }, [])

  useEffect(() => {
    if (!session?.refresh_token) return
    const delay = Math.max(15_000, session.expires_at * 1000 - Date.now() - 60_000)
    const timer = window.setTimeout(() => {
      refreshSession(session).then(setSession).catch(() => setSession(null))
    }, delay)
    return () => window.clearTimeout(timer)
  }, [session])

  async function submit(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const normalizedEmail = email.trim().toLowerCase()
      if (mode === 'signup') {
        const result = await signUp(normalizedEmail, password)
        if (result.session) setSession(result.session)
        else setMessage('Account created. Check your email to confirm the address, then sign in.')
      } else {
        setSession(await signIn(normalizedEmail, password))
      }
    } catch (err) {
      setError(err.message || 'Could not authenticate.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSignOut() {
    await signOut(session)
    setSession(null)
  }

  if (checking) return <div className="auth-loading"><div className="auth-brand-mark">FQ</div><span>SECURE WORKSPACE</span><p>Restoring your session…</p></div>
  if (session?.access_token) return <App user={session.user} onSignOut={handleSignOut} />

  return <main className="auth-screen">
    <section className="auth-card">
      <div className="auth-brand"><div className="auth-brand-mark">FQ</div><div><strong>FORENSICQUERY</strong><span>INVESTIGATION INTELLIGENCE</span></div></div>
      <div className="auth-kicker">SECURE WORKSPACE ACCESS</div>
      <h1>{mode === 'signin' ? 'Welcome back.' : 'Create your workspace.'}</h1>
      <p className="auth-intro">Sign in to access your investigation workspace. Each account is isolated by database-level row security.</p>
      {!authConfigured && <div className="auth-config-warning"><strong>Backend setup required</strong><span>Add the Supabase project URL and publishable/anon key to <code>frontend/.env.local</code>. Never use a service-role key in the browser.</span></div>}
      {error && <div className="auth-alert error" role="alert">{error}</div>}
      {message && <div className="auth-alert success" role="status">{message}</div>}
      <form onSubmit={submit}>
        <label>Email address<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label>
        <label>Password<input type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} minLength="8" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters"/></label>
        <button className="auth-submit" disabled={busy || !authConfigured}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign in securely' : 'Create account'}</button>
      </form>
      <div className="auth-switch">{mode === 'signin' ? 'New to FORENSICQUERY?' : 'Already have an account?'} <button onClick={()=>{setMode(mode==='signin'?'signup':'signin');setError('');setMessage('')}}>{mode === 'signin' ? 'Create account' : 'Sign in'}</button></div>
      <div className="auth-footnote">Use fictional or synthetic case material for demonstrations. Authentication does not certify evidence authenticity or chain of custody.</div>
    </section>
  </main>
}
