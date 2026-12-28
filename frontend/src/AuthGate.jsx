import { useEffect, useState } from 'react'
import { ShieldCheck, ArrowRight, LockKeyhole, FileSearch, ScanSearch } from 'lucide-react'
import App from './App.jsx'
import { authConfigured, restoreSession, signIn, signOut, signUp, confirmEmail, completeMfaLogin } from './lib/auth.js'

function Brand({ compact = false }) {
  return <div className={compact ? 'auth-brand auth-brand-compact' : 'auth-brand'}>
    <img className="auth-brand-logo" src="/forensicquery-logo.webp" alt="FORENSICQUERY detective emblem and wordmark" />
  </div>
}

export default function AuthGate() {
  const [session,setSession]=useState(null)
  const [checking,setChecking]=useState(true)
  const [mode,setMode]=useState('signin')
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const [mfaLogin,setMfaLogin]=useState(null)
  const [mfaCode,setMfaCode]=useState('')

  useEffect(()=>{
    if (window.location.pathname !== '/auth/callback') return
    let active = true
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const accessToken = params.get('access_token')
    const refreshToken = params.get('refresh_token')
    const callbackError = params.get('error_description') || params.get('error')
    window.history.replaceState({}, document.title, '/auth/callback')
    if (callbackError) {
      setError(callbackError.replace(/\\+/g, ' '))
      setChecking(false)
      return () => { active = false }
    }
    if (!accessToken || !refreshToken) {
      setError('This confirmation link is incomplete or expired. Request a new confirmation email.')
      setChecking(false)
      return () => { active = false }
    }
    confirmEmail(accessToken, refreshToken)
      .then(value => { if (active) { setSession(value); setMessage('Email confirmed. Your account is ready.') } })
      .catch(err => { if (active) setError(err.message || 'Email confirmation failed.') })
      .finally(() => { if (active) setChecking(false) })
    return () => { active = false }
  }, [])

  useEffect(()=>{
    if (window.location.pathname === '/auth/callback') return
    let active=true
    restoreSession().then(value=>{if(active){if(value?.needsMfa){setMfaLogin(value);setSession(null)}else setSession(value)}}).catch(()=>{if(active)setSession(null)}).finally(()=>{if(active)setChecking(false)})
    return ()=>{active=false}
  },[])

  async function submit(event){
    event.preventDefault();setError('');setMessage('');setBusy(true)
    try{
      if(mode==='signup'){
        const result=await signUp(email,password)
        if(result.session)setSession(result.session)
        else setMessage('Account created. Check your email to confirm the address, then sign in.')
      }else { const result=await signIn(email,password); if(result.needsMfa){setMfaLogin(result);setMessage('Enter the current code from your authenticator app to finish signing in.')}else setSession(result) }
    }catch(err){setError(err.message||'Could not authenticate.')}
    finally{setBusy(false)}
  }
  async function verifyMfa(event){event.preventDefault();setError('');setBusy(true);try{setSession(await completeMfaLogin(mfaLogin.factorId,mfaLogin.challengeId,mfaCode));setMfaLogin(null);setMfaCode('')}catch(err){setError(err.message||'MFA verification failed.')}finally{setBusy(false)}}
  async function handleSignOut(){await signOut();setSession(null)}
  if(checking)return <div className="auth-loading"><Brand compact/><span>SECURE WORKSPACE</span><p>Restoring your session…</p></div>
  if(session?.user)return <App user={session.user} onSignOut={handleSignOut}/>
  return <main className="auth-screen">
    <section className="auth-layout">
      <aside className="auth-story">
        <div className="auth-story-top"><Brand/><span className="auth-classification"><i/> PRIVATE WORKSPACE</span></div>
        <div className="auth-story-main">
          <div className="auth-kicker"><span/> EVIDENCE INTELLIGENCE PLATFORM</div>
          <h1>See the evidence.<br/><em>Understand</em><br/>the story.</h1>
          <p className="auth-story-copy">One secure workspace to organise case material, trace every source, and examine what the records actually support.</p>
          <div className="auth-feature-list">
            <div><span className="auth-feature-icon"><FileSearch size={17}/></span><div><strong>A complete evidence vault</strong><small>Keep case records and source files connected.</small></div></div>
            <div><span className="auth-feature-icon"><ScanSearch size={17}/></span><div><strong>Answers with sources</strong><small>Review every answer against its original record.</small></div></div>
            <div><span className="auth-feature-icon"><ShieldCheck size={17}/></span><div><strong>Controlled workspace</strong><small>Account-scoped access and protected sessions.</small></div></div>
          </div>
        </div>
        <div className="auth-story-footer"><span>FORENSICQUERY / SECURE ACCESS</span><span>BUILT FOR CAREFUL REVIEW</span></div>
      </aside>
      <section className="auth-panel">
        <div className="auth-panel-inner">
          <div className="auth-mobile-brand"><Brand/></div>
          <div className="auth-form-heading"><div className="auth-kicker">{mode==='signin'?'SECURE WORKSPACE ACCESS':'CREATE YOUR WORKSPACE'}</div><h2>{mode==='signin'?'Welcome back.':'Start your workspace.'}</h2><p>{mode==='signin'?'Sign in to access your evidence workspace.':'Create an account to organise and review your case material.'}</p></div>
          {!authConfigured&&<div className="auth-config-warning"><strong>Authentication is not configured</strong><span>Set the required server-side Supabase environment variables before signing in.</span></div>}
          {error&&<div className="auth-alert error" role="alert">{error}</div>}
          {message&&<div className="auth-alert success" role="status">{message}</div>}
          {mfaLogin ? <form onSubmit={verifyMfa}><label>Authenticator code<input inputMode="numeric" autoComplete="one-time-code" maxLength="6" pattern="[0-9]{6}" required value={mfaCode} onChange={e=>setMfaCode(e.target.value)} placeholder="Enter current code"/></label><button className="auth-submit" disabled={busy||!mfaCode.trim()}>{busy?'Verifying…':'Verify and continue'}<ArrowRight size={16}/></button><button className="auth-switch" type="button" onClick={async()=>{await signOut();setMfaLogin(null);setMfaCode('');setMessage('')}}>Cancel sign-in</button></form> : <form onSubmit={submit}>
            <label>Email address<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/></label>
            <label>Password<input type="password" autoComplete={mode==='signin'?'current-password':'new-password'} minLength="12" maxLength="128" required value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password"/></label>
            <button className="auth-submit" disabled={busy||!authConfigured}>{busy?'Please wait…':mode==='signin'?'Sign in to workspace':'Create account'}<ArrowRight size={16}/></button>
          </form>}
          {!mfaLogin && <div className="auth-switch">{mode==='signin'?'New to FORENSICQUERY?':'Already have an account?'} <button type="button" onClick={()=>{setMode(mode==='signin'?'signup':'signin');setError('');setMessage('')}}>{mode==='signin'?'Create an account':'Sign in'}</button></div>}
          <div className="auth-security-note"><LockKeyhole size={15}/><span>Protected session · Secure, HttpOnly cookies · Account-isolated records</span></div>
          <p className="auth-footnote">Use synthetic case material for demonstrations. Review all evidence in its original context; this workspace does not establish facts or conclusions.</p>
        </div>
        <div className="auth-panel-bottom">© FORENSICQUERY <span>·</span> INVESTIGATION INTELLIGENCE</div>
      </section>
    </section>
  </main>
}
