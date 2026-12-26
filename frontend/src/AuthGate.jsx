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
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!session?.user) return
    const timer = window.setInterval(() => {
      refreshSession().then(value => { if (value?.user) setSession(value) }).catch(() => setSession(null))
    }, 10 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [session])

  async function submit(event) {
    event.preventDefault()
    setError(''); setMessage(''); setBusy(true)
    try {
      const normalizedEmail = email.trim().toLowerCase()
      if (mode === 'signup') {
        const result = await signUp(normalizedEmail, password)
        if (result.session) setSession(result.session)
        else setMessage('Account created. Check your email to confirm the address, then sign in.')
      } else setSession(await signIn(normalizedEmail, password))
      setPassword('')
    } catch (err) {
      setError(err.message || 'Could not authenticate.')
    } finally { setBusy(false) }
  }

  async function handleSignOut() {
    await signOut()
    setSession(null)
  }

  if (checking) return <div className="auth-loading"><div className="auth-brand-mark">FQ</div><span>SECURE WORKSPACE</span><p>Restoring your session…</p></div>
  if (session?.user) return <App user={session.user} onSignOut={handleSignOut} />

  return <main className="auth-screen">
    <section className="auth-card">
      <div className="auth-brand"><div className="auth-brand-mark">FQ</div><div><strong>FORENSICQUERY</strong><span>INVESTIGATION INTELLIGENCE</span></div></div>
      <div className="auth-kicker">SECURE WORKSPACE ACCESS</div>
      <h1>{mode === 'signin' ? 'Welcome back.' : 'Create your workspace.'}</h1>
      <p className="auth-intro">Sign in to access your investigation workspace. Sessions are held in secure, HttpOnly cookies and records are isolated by database row-level security.</p>
      {error && <div className="auth-alert error" role="alert">{error}</div>}
      {message && <div className="auth-alert success" role="status">{message}</div>}
      <form onSubmit={submit}>
        <label>Email address<input type="email" autoComplete="email" required maxLength="254" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label>
        <label>Password<input type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} minLength={mode === 'signup' ? 12 : 1} maxLength="128" required value={password} onChange={e=>setPassword(e.target.value)} placeholder={mode === 'signup' ? 'At least 12 characters' : 'Your password'}/></label>
        <button className="auth-submit" disabled={busy || !authConfigured}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign in securely' : 'Create account'}</button>
      </form>
      <div className="auth-switch">{mode === 'signin' ? 'New to FORENSICQUERY?' : 'Already have an account?'} <button onClick={()=>{setMode(mode==='signin'?'signup':'signin');setError('');setMessage('')}}>{mode === 'signin' ? 'Create account' : 'Sign in'}</button></div>
      <div className="auth-footnote">Use fictional or synthetic case material for demonstrations. Authentication does not certify evidence authenticity or chain of custody.</div>
    </section>
  </main>
}
