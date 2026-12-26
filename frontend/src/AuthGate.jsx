import { useEffect, useRef, useState } from 'react'
import App from './App.jsx'
import {
  authConfigured, restoreSession, signIn, signOut, signUp,
  loadMfaStatus, enrollMfa, challengeMfa, verifyMfa,
} from './lib/auth.js'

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

  async function submit(event) {
    event.preventDefault()
    setError(''); setMessage(''); setBusy(true)
    try {
      const normalizedEmail = email.trim().toLowerCase()
      if (mode === 'signup') {
        const result = await signUp(normalizedEmail, password)
        if (result.session) setSession(await restoreSession())
        else setMessage('Account created. Check your email to confirm the address, then sign in.')
      } else {
        await signIn(normalizedEmail, password)
        setSession(await restoreSession())
      }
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
  if (session?.user && session.mfaRequired) {
    return <MfaGate setupRequired={session.mfaSetupRequired} onComplete={async () => setSession(await restoreSession())} />
  }
  if (session?.user) return <App user={session.user} onSignOut={handleSignOut} />

  return <main className="auth-screen">
    <section className="auth-card">
      <div className="auth-brand"><div className="auth-brand-mark">FQ</div><div><strong>FORENSICQUERY</strong><span>INVESTIGATION INTELLIGENCE</span></div></div>
      <div className="auth-kicker">SECURE WORKSPACE ACCESS</div>
      <h1>{mode === 'signin' ? 'Welcome back.' : 'Create your workspace.'}</h1>
      <p className="auth-intro">Sessions are stored in secure HttpOnly cookies. Workspace records are protected by database row-level security and multi-factor authentication.</p>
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

function MfaGate({ setupRequired, onComplete }) {
  const started = useRef(false)
  const [factorId, setFactorId] = useState('')
  const [challengeId, setChallengeId] = useState('')
  const [qrCode, setQrCode] = useState('')
  const [secret, setSecret] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (started.current) return
    started.current = true
    let active = true
    async function prepare() {
      try {
        const status = await loadMfaStatus()
        const verified = status.factors?.find(f => f.status === 'verified')
        let id = verified?.id
        if (!id) {
          const enrollment = await enrollMfa()
          id = enrollment.factorId
          if (active) { setQrCode(enrollment.qrCode || ''); setSecret(enrollment.secret || '') }
        }
        const challenge = await challengeMfa(id)
        if (active) { setFactorId(id); setChallengeId(challenge.challengeId) }
      } catch (err) {
        if (active) setError(err.message || 'Could not prepare multi-factor authentication.')
      } finally { if (active) setBusy(false) }
    }
    prepare()
    return () => { active = false }
  }, [])

  async function submit(event) {
    event.preventDefault()
    setError(''); setBusy(true)
    try {
      await verifyMfa(factorId, challengeId, code.trim())
      await onComplete()
    } catch (err) {
      setError(err.message || 'Authenticator verification failed.')
      try {
        const challenge = await challengeMfa(factorId)
        setChallengeId(challenge.challengeId)
      } catch {}
    } finally { setBusy(false) }
  }

  return <main className="auth-screen"><section className="auth-card">
    <div className="auth-brand"><div className="auth-brand-mark">FQ</div><div><strong>FORENSICQUERY</strong><span>ADDITIONAL VERIFICATION</span></div></div>
    <div className="auth-kicker">MULTI-FACTOR AUTHENTICATION</div>
    <h1>{setupRequired ? 'Secure your account.' : 'Verify it’s you.'}</h1>
    <p className="auth-intro">{setupRequired ? 'Scan this QR code with an authenticator app, then enter the current six-digit code.' : 'Enter the current code from your registered authenticator app to unlock the workspace.'}</p>
    {qrCode && <div className="mfa-qr"><img alt="Authenticator enrollment QR code" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrCode)}`}/><small>Can’t scan? Enter this setup key manually:</small><code>{secret}</code></div>}
    {error && <div className="auth-alert error" role="alert">{error}</div>}
    <form onSubmit={submit}>
      <label>Authenticator code<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" minLength="6" maxLength="8" required value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))} placeholder="6-digit code"/></label>
      <button className="auth-submit" disabled={busy || !factorId || !challengeId}>{busy ? 'Verifying…' : setupRequired ? 'Enable MFA and continue' : 'Verify and continue'}</button>
    </form>
    <div className="auth-footnote">Keep your authenticator recovery options safe. FORENSICQUERY never receives or stores your authenticator secret after enrollment.</div>
  </section></main>
}
