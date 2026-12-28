import { useEffect, useState } from 'react'
import { Fingerprint, ShieldCheck, ArrowRight, LockKeyhole, FileSearch, ScanSearch } from 'lucide-react'
import App from './App.jsx'
import { authConfigured, restoreSession, signIn, signOut, signUp, confirmEmail, completeMfaLogin } from './lib/auth.js'

function Brand({ compact = false }) {
  return <div className={compact ? 'auth-brand auth-brand-compact' : 'auth-brand'}>
    <div className="auth-brand-mark"><Fingerprint size={25} strokeWidth={1.8}/></div>
    <div className="auth-brand-copy"><strong>FORENSIC<span>QUERY</span></strong><small>INVESTIGATION INTELLIGENCE</small></div>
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
          <div className="auth-kicker"><span/> EVIDENCE. CONTEXT. CLARITY.</div>
          <h1>Every detail<br/>has a <em>place.</em></h1>
          <p className="auth-story-copy">A structured workspace for organising case materials, tracing evidence and reviewing what the records actually say.</p>
          <div className="auth-feature-list">
            <div><span className="auth-feature-icon"><FileSearch size={17}/></span><div><strong>Evidence, organised</strong><small>Keep case records and source files together.</small></div></div>
            <div><span className="auth-feature-icon"><ScanSearch size={17}/></span><div><strong>Source-led review</strong><small>Trace observations back to their original records.</small></div></div>
            <div><span className="auth-feature-icon"><ShieldCheck size={17}/></span><div><strong>Private by design</strong><small>Account-scoped access with database policies.</small></div></div>
          </div>
        </div>
        <div className="auth-story-footer"><span>FORENSICQUERY / SECURE ACCESS</span><span>BUILT FOR CAREFUL REVIEW</span></div>
      </aside>
      <section className="auth-panel">
        <div className="auth-panel-inner">
          <div className="auth-mobile-brand"><Brand/></div>
          <div className="auth-form-heading"><div className="auth-kicker">{mode==='signin'?'RETURNING INVESTIGATOR':'GET STARTED'}</div><h2>{mode==='signin'?'Welcome back.':'Create your account.'}</h2><p>{mode==='signin'?'Sign in to continue to your investigation workspace.':'Set up a secure account for your investigation workspace.'}</p></div>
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
