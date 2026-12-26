import { useEffect, useMemo, useState } from 'react'
import { loadWorkspace, loadAuditEvents, saveInvestigation, deleteInvestigation, saveEvidence, archiveEvidence, uploadEvidenceFile, getEvidenceDownload, runEvidenceOcr, verifyEvidenceIntegrity, getMfaStatus, mfaAction, removeMfaFactor, verifyEvidenceChain } from './lib/data.js'
import { buildEvidenceTimeline, findPotentialConflicts } from './lib/evidence-analysis.js'
import { buildEvidenceGraph } from './lib/evidence-graph.js'
import {
  Activity, AlertTriangle, Archive, ArrowDownToLine, ArrowUpRight, Bell, BookOpen,
  BriefcaseBusiness, CalendarDays, Check, ChevronDown, Clock3, FileSearch, FileText,
  Fingerprint, FolderOpen, LayoutDashboard, LockKeyhole, Menu, Moon, MoreHorizontal,
  Plus, Search, Settings, ShieldCheck, Sun, Trash2, UploadCloud, Users, X, Download,
  MessageSquare, Filter, Eye, Pencil, Send, Sparkles, LogOut, ScanSearch
} from 'lucide-react'

const NAV = [
  { label: 'Overview', icon: LayoutDashboard },
  { label: 'Investigations', icon: BriefcaseBusiness },
  { label: 'Evidence vault', icon: Archive },
  { label: 'AI investigation', icon: FileSearch },
  { label: 'Analysis', icon: Activity },
  { label: 'Reports', icon: FileText },
]
const now = () => new Date().toISOString()
try { localStorage.removeItem('forensicquery-v1') } catch {}
function stamp() { return new Date().toLocaleString() }
async function sha256File(file) {
  if (!globalThis.crypto?.subtle) throw new Error('Secure browser cryptography is unavailable. Open the app over HTTPS or localhost.')
  const bytes = await file.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}
function analyseEvidenceText(text = '') {
  const rules = [
    { label: 'Authentication failure wording', pattern: /failed login|login failed|authentication failed|invalid password|unauthori[sz]ed login/i, severity: 'Review' },
    { label: 'Access-denied wording', pattern: /access denied|permission denied|forbidden|\b403\b/i, severity: 'Review' },
    { label: 'Error wording', pattern: /\berror\b|\bexception\b|\bfatal\b/i, severity: 'Informational' },
    { label: 'Warning wording', pattern: /\bwarning\b|\bdeprecated\b/i, severity: 'Informational' },
    { label: 'Successful authentication wording', pattern: /login successful|successful login|authenticated successfully|authentication succeeded/i, severity: 'Informational' },
  ]
  return text.split(/\r?\n/).map((line, index) => ({ line: index + 1, text: line.trim().slice(0, 500), matches: rules.filter(rule => rule.pattern.test(line)).map(rule => ({ label: rule.label, severity: rule.severity })) })).filter(row => row.matches.length && row.text)
}

const SEARCH_STOPWORDS = new Set(['the','and','for','with','from','that','this','what','which','where','when','who','does','did','was','were','are','is','have','has','about','into','onto','over','under','mention','mentions','show','find','list','tell','give','evidence','record','records','document','documents'])
function queryTerms(value = '') {
  return [...new Set((value.toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter(word => !SEARCH_STOPWORDS.has(word)))]
}
function retrieveEvidence(question, evidence) {
  const terms = queryTerms(question)
  if (!terms.length) return { terms, results: [] }
  const results = evidence.map(item => {
    const text = item.file?.extractedText || ''
    const metadata = [item.name, item.description, item.source, item.type].filter(Boolean).join(' ')
    const corpus = `${metadata}\n${text}`
    const lower = corpus.toLowerCase()
    const hits = terms.filter(term => lower.includes(term))
    if (!hits.length) return null
    const metadataHits = terms.filter(term => metadata.toLowerCase().includes(term))
    const lineHits = text.split(/\r?\n/).map((line, index) => ({ line: index + 1, text: line.trim().slice(0, 500), hits: terms.filter(term => line.toLowerCase().includes(term)) })).filter(row => row.hits.length)
    const frequency = hits.reduce((total, term) => total + Math.min(lower.split(term).length - 1, 4), 0)
    const score = hits.length * 3 + metadataHits.length * 2 + Math.min(frequency, 8) + (lower.includes(question.trim().toLowerCase()) ? 5 : 0)
    return { item, score, matchedTerms: hits, metadataOnly: !lineHits.length, excerpts: lineHits.slice(0, 3) }
  }).filter(Boolean).sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name)).slice(0, 5)
  return { terms, results }
}

function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
function App({ user, onSignOut }) {
  const [store, setStore] = useState(() => ({ cases: [], evidence: [], auditEvents: [], activity: [], conversations: [] }))
  const [theme, setTheme] = useState(() => localStorage.getItem('forensicquery-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
  const [active, setActive] = useState('Overview')
  const [query, setQuery] = useState('')
  const [modal, setModal] = useState(null)
  const [editing, setEditing] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [chat, setChat] = useState([])
  const [notice, setNotice] = useState('')
  const [backendHealth, setBackendHealth] = useState({ checked: false, online: false, databaseConfigured: false })
  const [preview, setPreview] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewBusy, setPreviewBusy] = useState(false)
  const [mfaState, setMfaState] = useState({ factors: [], currentLevel: 'aal1', nextLevel: 'aal1' })
  const [mfaSetup, setMfaSetup] = useState(null)
  const [mfaChallenge, setMfaChallenge] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  useEffect(() => {
    let live = true
    loadWorkspace().then(data => {
      if (!live) return
      setStore({ ...data, activity: [], conversations: [] })
    }).catch(error => { if (live) setNotice('Database connection failed: ' + error.message) })
    return () => { live = false }
  }, [])
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('forensicquery-theme', theme) }, [theme])
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 3000); return () => clearTimeout(t) }, [notice])
  useEffect(() => { if (active !== 'Settings') return; let live = true; getMfaStatus().then(data => { if (live) setMfaState(data) }).catch(error => { if (live) setNotice('MFA status unavailable: ' + error.message) }); return () => { live = false } }, [active])
  useEffect(() => { let live = true; fetch('/api/health').then(r => r.ok ? r.json() : Promise.reject(new Error('API unavailable'))).then(data => { if (live) setBackendHealth({ checked: true, online: data.status === 'online', databaseConfigured: Boolean(data.databaseConfigured) }) }).catch(() => { if (live) setBackendHealth({ checked: true, online: false, databaseConfigured: false }) }); return () => { live = false } }, [])
  const log = (title, detail) => setStore(s => ({ ...s, activity: [{ id: uid(), title, detail, time: now() }, ...s.activity].slice(0, 30) }))
  const addCase = async (data) => {
    try {
      const item = await saveInvestigation(data, editing && editing.id)
      setStore(s => ({ ...s, cases: editing ? s.cases.map(c => c.id === editing.id ? item : c) : [item, ...s.cases] }))
      log(editing ? 'Investigation updated' : 'Investigation created', item.title)
      setModal(null); setEditing(null); setNotice('Investigation saved to database')
    } catch (error) { setNotice('Save failed: ' + error.message) }
  }
  const deleteCase = async (item) => {
    if (!confirm('Delete "' + item.title + '"? Linked evidence will be retained and unlinked.')) return
    try {
      await deleteInvestigation(item.id)
      setStore(s => ({ ...s, cases: s.cases.filter(c => c.id !== item.id), evidence: s.evidence.map(e => e.caseId === item.id ? { ...e, caseId: '' } : e) }))
      log('Investigation deleted', item.title); setNotice('Investigation deleted from database')
    } catch (error) { setNotice('Delete failed: ' + error.message) }
  }
  const addEvidence = async (data) => {
    try {
      if (editing?.file?.storagePath && data.uploadFile) throw new Error('This record already has a stored file. Register a new evidence record to preserve the original file version.')
      const item = await saveEvidence(data, editing && editing.id)
      item.file = data.file || (editing && editing.file) || item.file
      if (data.uploadFile) {
        const uploaded = await uploadEvidenceFile(item.id, data.uploadFile)
        item.file = { ...(data.file || {}), ...uploaded, extractedText: uploaded.extractedText || '', extractionStatus: uploaded.extractionStatus || 'not_supported', hashedAt: now() }
      }
      setStore(s => ({ ...s, evidence: editing ? s.evidence.map(e => e.id === editing.id ? item : e) : [item, ...s.evidence] }))
      const auditEvents = await loadAuditEvents().catch(() => [])
      setStore(s => ({ ...s, auditEvents }))
      log(editing ? 'Evidence metadata updated' : 'Evidence metadata registered', item.name)
      setModal(null); setEditing(null); setNotice(data.uploadFile ? (item.file?.extractionStatus === 'extracted' ? 'Private file uploaded; searchable text extracted' : 'Private file uploaded; no readable text was extracted') : 'Evidence metadata saved')
    } catch (error) { setNotice('Evidence save failed: ' + error.message) }
  }
  const downloadEvidence = async (item) => {
    try {
      const result = await getEvidenceDownload(item.id)
      const link = document.createElement('a'); link.href = result.url; link.rel = 'noopener noreferrer'; link.target = '_blank'; link.download = result.fileName || item.file?.name || 'evidence-file'; document.body.appendChild(link); link.click(); link.remove()
    } catch (error) { setNotice('Download failed: ' + error.message) }
  }
  const startMfaEnrollment = async () => {
    try { const result = await mfaAction('enroll'); const factor = result.factor; setMfaSetup(factor);
      const challenge = await mfaAction('challenge', { factorId: factor.id }); setMfaChallenge(challenge.challenge.id); setNotice('Scan the QR code with an authenticator app, then enter its current code.')
    } catch (error) { setNotice('MFA enrollment failed: ' + error.message) }
  }
  const verifyMfaEnrollment = async () => {
    try { await mfaAction('verify', { factorId: mfaSetup.id, challengeId: mfaChallenge, code: mfaCode }); setMfaSetup(null); setMfaChallenge(''); setMfaCode(''); setMfaState(await getMfaStatus()); setNotice('Authenticator MFA enabled.') }
    catch (error) { setNotice('MFA verification failed: ' + error.message) }
  }
  const verifyCustodyChain = async () => {
    try {
      setChainStatus('checking')
      const result = await verifyEvidenceChain()
      setChainStatus(result.verified ? 'verified' : 'mismatch')
      setNotice(result.verified ? 'Custody event hash chain verified.' : 'Custody event hash chain verification failed. Review the event history.')
    } catch (error) {
      setChainStatus('unavailable')
      setNotice('Custody chain check unavailable: ' + error.message)
    }
  }
  const disableMfaFactor = async (factorId) => {
    if (!confirm('Remove this authenticator factor from the account?')) return
    try { await removeMfaFactor(factorId); setMfaState(await getMfaStatus()); setNotice('Authenticator factor removed.') }
    catch (error) { setNotice('Could not remove MFA factor: ' + error.message) }
  }
  const previewEvidence = async (item) => {
    if (!item.file?.storagePath) return
    setPreview(item); setPreviewUrl(''); setPreviewBusy(true)
    try { const result = await getEvidenceDownload(item.id); setPreviewUrl(result.url) }
    catch (error) { setNotice('Preview failed: ' + error.message); setPreview(null) }
    finally { setPreviewBusy(false) }
  }
  const runOcr = async (item) => {
    if (!confirm('OCR sends a copy of this evidence file to OCR.space for processing. Do not submit confidential or sensitive material unless you are authorised to share it with this provider. Continue?')) return
    try {
      setNotice('Running OCR securely on the server…')
      const result = await runEvidenceOcr(item.id)
      setStore(s => ({ ...s, evidence: s.evidence.map(e => e.id === item.id ? { ...e, file: { ...e.file, extractedText: result.text, ocrStatus: result.status, extractionMethod: result.method } } : e) }))
      const auditEvents = await loadAuditEvents().catch(() => [])
      setStore(s => ({ ...s, auditEvents }))
      setNotice(result.status === 'ocr_completed' ? 'OCR completed. Review every transcription against the source.' : 'OCR completed; no readable text was returned.')
    } catch (error) { setNotice('OCR failed: ' + error.message) }
  }
  const verifyIntegrity = async (item) => {
    try {
      setNotice('Recalculating SHA-256 from the private stored file…')
      const result = await verifyEvidenceIntegrity(item.id)
      const auditEvents = await loadAuditEvents().catch(() => [])
      setStore(s => ({ ...s, auditEvents }))
      setStore(s => ({ ...s, evidence: s.evidence.map(e => e.id === item.id ? { ...e, integrity: result.verified ? 'Verified' : 'Mismatch' } : e) }))
      setNotice(result.verified ? 'Integrity check passed: stored bytes match the recorded SHA-256.' : 'INTEGRITY MISMATCH: stored bytes differ from the recorded SHA-256.')
    } catch (error) { setNotice('Integrity check failed: ' + error.message) }
  }
  const removeEvidence = async (item) => {
    if (!confirm('Archive evidence record "' + item.name + '"? Its audit history will be retained.')) return
    try {
      await archiveEvidence(item.id)
      setStore(s => ({ ...s, evidence: s.evidence.filter(e => e.id !== item.id) }))
      const auditEvents = await loadAuditEvents().catch(() => [])
      setStore(s => ({ ...s, auditEvents }))
      log('Evidence record archived', item.name); setNotice('Evidence archived; audit history retained')
    } catch (error) { setNotice('Archive failed: ' + error.message) }
  }
  const ask = () => {
    const q = question.trim()
    if (!q) return
    const { terms, results } = retrieveEvidence(q, store.evidence)
    let answer
    if (!terms.length) {
      answer = 'I could not identify searchable keywords in that question. Try using a specific name, event term, date, identifier, or phrase from the evidence.'
    } else if (!results.length) {
      answer = `No matching evidence was found for: ${terms.join(', ')}. This is a search result, not proof that the event or information is absent. Check spelling, alternate terms, and the original materials.`
    } else {
      const count = results.length
      answer = `Found ${count} potentially relevant evidence record${count === 1 ? '' : 's'} matching ${terms.join(', ')}. The records below are ranked by keyword overlap. Review each cited excerpt in its original context; keyword matches do not establish that an event occurred or who was responsible.`
    }
    setChat(c => [...c, { role: 'user', text: q }, { role: 'assistant', text: answer, sources: results }])
    setQuestion('')
    log('Evidence retrieval query', q.slice(0, 70))
  }
  const filteredCases = store.cases.filter(c => `${c.id} ${c.title} ${c.type} ${c.status}`.toLowerCase().includes(query.toLowerCase()))
  const filteredEvidence = store.evidence.filter(e => `${e.id} ${e.name} ${e.type} ${e.source}`.toLowerCase().includes(query.toLowerCase()))
  const evidenceTimeline = buildEvidenceTimeline(store.evidence)
  const potentialConflicts = findPotentialConflicts(store.evidence)
  const metrics = [{ icon: BriefcaseBusiness, label: 'Investigations', value: store.cases.length }, { icon: Archive, label: 'Evidence records', value: store.evidence.length }, { icon: FileSearch, label: 'AI queries this session', value: chat.filter(m => m.role === 'user').length }, { icon: AlertTriangle, label: 'Unverified records', value: store.evidence.filter(e => e.integrity !== 'Verified').length }]
  const heading = { Overview: 'Investigation overview', Investigations: 'Investigations', 'Evidence vault': 'Evidence vault', 'AI investigation': 'AI investigation', Analysis: 'Evidence analysis', Reports: 'Investigation reports', Settings: 'Workspace settings' }[active]
  const exportData = () => {
    const blob = new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'forensicquery-workspace-export.json'; a.click(); URL.revokeObjectURL(url)
  }
  return <div className="app-shell">
    <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark"><Fingerprint size={23}/></div><div><div className="brand-name">FORENSIC<span>QUERY</span></div><div className="brand-caption">INVESTIGATION INTELLIGENCE</div></div><button className="icon-btn mobile-close" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={18}/></button></div>
      <div className="workspace-switch"><div className="workspace-icon">N</div><div className="workspace-copy"><strong>Northstar Lab</strong><span>Database workspace</span></div><ChevronDown size={15} className="muted-icon"/></div>
      <div className="nav-label">WORKSPACE</div><nav className="nav-list">{NAV.map(item => { const Icon = item.icon; return <button key={item.label} className={`nav-item ${active === item.label ? 'active' : ''}`} onClick={() => { setActive(item.label); setQuery(''); setMenuOpen(false) }}><Icon size={18}/><span>{item.label}</span>{item.label === 'Investigations' && <small>{String(store.cases.length).padStart(2,'0')}</small>}</button> })}</nav>
      <div className="nav-label tools-label">PREFERENCES</div><button className={`nav-item ${active === 'Settings' ? 'active' : ''}`} onClick={() => setActive('Settings')}><Settings size={18}/><span>Settings</span></button>
      <div className="sidebar-bottom"><div className="secure-card"><div className="secure-icon"><LockKeyhole size={16}/></div><div><strong>Database workspace</strong><span>Account-scoped PostgreSQL data</span></div><span className="secure-dot"/></div><div className="profile-row"><div className="avatar">PG</div><div className="profile-copy"><strong>Investigator</strong><span>Demo account</span></div><MoreHorizontal size={18} className="muted-icon"/></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="icon-btn mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Menu size={20}/></button><div className="breadcrumb">Workspace <span>/</span><strong>{active}</strong></div></div><div className="topbar-actions"><div className="environment-pill"><span/> {backendHealth.online ? (backendHealth.databaseConfigured ? "API + DB CONFIGURED" : "API ONLINE · DB SETUP") : (backendHealth.checked ? "LOCAL DEMO" : "CHECKING API")}</div><button className="icon-btn theme-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Toggle theme">{theme === 'dark' ? <Sun size={18}/> : <Moon size={18}/>}</button><button className="icon-btn" onClick={() => setActive('Settings')} aria-label="Settings"><Bell size={18}/></button><div className="top-avatar" title={user?.email || "Signed in"}>{(user?.email || "FQ").slice(0,2).toUpperCase()}</div><button className="icon-btn" onClick={onSignOut} aria-label="Sign out" title="Sign out"><LogOut size={17}/></button></div></header>
      <div className="page-content">
        <section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-line"/>{active === 'Overview' ? 'INVESTIGATION OVERVIEW' : 'WORKSPACE MODULE'}</div><h1>{active === 'Overview' ? 'Good morning, Investigator.' : heading}</h1><p className="welcome-sub">{active === 'Overview' ? 'A clear view of your active cases, evidence, and recent intelligence.' : 'Organise fictional case materials and document evidence-led observations.'}</p></div>{['Overview','Investigations'].includes(active) && <button className="primary-btn" onClick={() => { setEditing(null); setModal('case') }}><Plus size={17}/> New investigation</button>}{active === 'Evidence vault' && <button className="primary-btn" onClick={() => { setEditing(null); setModal('evidence') }}><Plus size={17}/> Add evidence</button>}</section>
        {active === 'Overview' && <>
          <section className="metric-grid">{metrics.map(m => <Metric key={m.label} {...m}/>)}</section>
          <section className="content-grid"><div className="panel investigations-panel"><PanelHeading kicker="CASE MANAGEMENT" title="Recent investigations" action="View all" onAction={() => setActive('Investigations')}/><div className="case-list">{store.cases.slice(0,4).map(c => <CaseRow key={c.id} item={c} onOpen={() => {setActive('Investigations');setQuery(c.id)}}/>)}{!store.cases.length && <Empty text="No investigations yet. Create one to get started."/>}</div><div className="panel-foot"><span>{store.cases.length} investigations in this workspace</span><button onClick={() => setActive('Investigations')}>Open case directory <ArrowUpRight size={14}/></button></div></div>
          <div className="panel assistant-panel"><div className="assistant-heading"><div className="assistant-mark"><BookOpen size={19}/></div><div><div className="section-kicker">EVIDENCE-LED WORKFLOW</div><h2>Investigation assistant</h2></div><span className="online-indicator">DEMO</span></div><p className="assistant-copy">Explore evidence records and securely stored files saved to your account. The assistant is a clearly labelled prototype; no live AI model is connected.</p><div className="prompt-label">TRY ASKING</div><button className="prompt-chip" onClick={() => setActive('AI investigation')}>“ Find evidence mentioning access <ArrowUpRight size={14}/></button><button className="prompt-chip" onClick={() => setActive('AI investigation')}>“ Summarise the evidence register <ArrowUpRight size={14}/></button><div className="assistant-divider"/><div className="assistant-note"><ShieldCheck size={16}/><span>AI output is not a finding. Verify all observations against original materials.</span></div><button className="assistant-cta" onClick={() => setActive('AI investigation')}>Open investigation assistant <ArrowUpRight size={15}/></button></div></section>
          <section className="panel activity-panel"><PanelHeading kicker="WORKSPACE PULSE" title="Recent activity"/><ActivityList items={store.activity.slice(0,5)}/></section>
        </>}
        {active === 'Investigations' && <><div className="toolbar-row"><SearchBox value={query} onChange={setQuery} placeholder="Search investigations..."/><span className="result-count">{filteredCases.length} results</span></div><div className="panel data-panel"><div className="data-table-head"><span>INVESTIGATION</span><span>TYPE</span><span>STATUS</span><span>UPDATED</span><span>ACTIONS</span></div>{filteredCases.map(c => <div className="data-row" key={c.id}><div><strong>{c.title}</strong><small>{c.id} · {c.description}</small></div><span>{c.type}</span><span><Status value={c.status}/></span><span>{new Date(c.updatedAt).toLocaleDateString()}</span><div className="row-actions"><button className="icon-btn" title="Edit" onClick={() => {setEditing(c);setModal('case')}}><Pencil size={15}/></button><button className="icon-btn danger" title="Delete" onClick={() => deleteCase(c)}><Trash2 size={15}/></button></div></div>)}{!filteredCases.length && <Empty text="No matching investigations. Create a new investigation to begin."/>}</div></>}
        {active === 'Evidence vault' && <><div className="toolbar-row"><SearchBox value={query} onChange={setQuery} placeholder="Search evidence records..."/><span className="result-count">{filteredEvidence.length} records</span></div><div className="panel data-panel"><div className="data-table-head evidence-head"><span>EVIDENCE ITEM</span><span>TYPE</span><span>INVESTIGATION</span><span>INTEGRITY</span><span>ACTIONS</span></div>{filteredEvidence.map(e => <div className="data-row evidence-row" key={e.id}><div><strong>{e.name}</strong><small>{e.id} · {e.source || 'Source not specified'}{e.file ? ` · ${formatBytes(e.file.size)} · SHA-256 ${e.file.sha256.slice(0, 16)}…` : ''}</small></div><span>{e.type}</span><span>{store.cases.find(c => c.id === e.caseId)?.title || 'Unlinked'}</span><span><Status value={e.integrity}/></span><div className="row-actions">{e.file?.storagePath && <><button className="icon-btn" title="Preview evidence" onClick={() => previewEvidence(e)}><Eye size={15}/></button><button className="icon-btn" title="Verify SHA-256 integrity" onClick={() => verifyIntegrity(e)}><ShieldCheck size={15}/></button>{['application/pdf','image/jpeg','image/png','image/webp'].includes(e.file.type) && <button className="icon-btn" title="Run OCR" onClick={() => runOcr(e)}><ScanSearch size={15}/></button>}<button className="icon-btn" title="Download private file" onClick={() => downloadEvidence(e)}><Download size={15}/></button></>}<button className="icon-btn" title="Edit" onClick={() => {setEditing(e);setModal('evidence')}}><Pencil size={15}/></button><button className="icon-btn danger" title="Delete" onClick={() => removeEvidence(e)}><Trash2 size={15}/></button></div></div>)}{!filteredEvidence.length && <Empty text="No evidence records yet. Add a record or upload a file to begin."/>}</div><p className="safety-hint"><ShieldCheck size={15}/> Private storage, server-recalculated SHA-256, short-lived previews and audit-linked OCR. OCR uses OCR.space Engine 2 via a server-side API key; files are transmitted to that provider for processing. Review every transcription against the original.</p></>}
        {active === 'AI investigation' && <div className="panel chat-panel"><div className="chat-intro"><div className="assistant-mark"><Sparkles size={20}/></div><div><h2>Evidence question workspace</h2><p>Search indexed evidence metadata and locally extracted text. This is deterministic retrieval, not a live AI model.</p></div></div><div className="chat-messages">{!chat.length && <Empty text="Start with a question about your evidence register. Example: Which records mention access?"/>}{chat.map((m,i) => <div className={`chat-message ${m.role}`} key={i}><div className="chat-role">{m.role === 'user' ? 'YOU' : 'DEMO ASSISTANT'}</div><p>{m.text}</p>{m.sources?.length > 0 && <div className="source-list"><strong>Retrieved source records · ranked by keyword overlap</strong>{m.sources.map((result, sourceIndex) => <div className="retrieval-source" key={result.item.id}><div className="retrieval-source-head"><FileText size={14}/><span>{sourceIndex + 1}. {result.item.name}</span><small>{result.item.id}</small></div><div className="retrieval-tags">{result.matchedTerms.map(term => <span key={term}>{term}</span>)}</div>{result.excerpts.length ? result.excerpts.map((excerpt, index) => <blockquote key={index}><code>{result.item.id} · {result.item.file?.name || 'record'} · L{excerpt.line}</code>{excerpt.text}</blockquote>) : <p className="retrieval-metadata">Metadata match only: {result.item.description || result.item.source || result.item.type || 'No further description provided.'}</p>}</div>)}</div>}</div>)}</div><form className="chat-compose" onSubmit={e => {e.preventDefault();ask()}}><input value={question} onChange={e => setQuestion(e.target.value)} placeholder="Ask a question about your evidence records..."/><button className="primary-btn" type="submit"><Send size={15}/> Ask</button></form><p className="safety-hint"><AlertTriangle size={15}/> Search matches include record IDs and source-line excerpts when locally extracted text is available. Verify every excerpt against the original file.</p></div>}
        {active === 'Analysis' && <><section className="metric-grid">{[{icon:FolderOpen,label:'Investigations',value:store.cases.length},{icon:Archive,label:'Evidence records',value:store.evidence.length},{icon:ShieldCheck,label:'Marked verified',value:store.evidence.filter(e=>e.integrity==='Verified').length},{icon:AlertTriangle,label:'Needs review',value:store.evidence.filter(e=>e.integrity!=='Verified').length}].map(m=><Metric key={m.label} {...m}/>)}</section><div className="panel analysis-panel"><PanelHeading kicker="RECORD BREAKDOWN" title="Evidence by category"/>{['Document','Image','Log','Audio','Video','Other'].map(type=>{const n=store.evidence.filter(e=>e.type===type).length;return <div className="bar-row" key={type}><span>{type}</span><div className="bar-track"><i style={{width:`${store.evidence.length ? n/store.evidence.length*100 : 0}%`}}/></div><strong>{n}</strong></div>})}</div><div className="panel analysis-panel"><PanelHeading kicker="LOCAL TEXT INSPECTION" title="Evidence observations"/><p className="analysis-help">Deterministic keyword scan of locally extracted TXT, LOG, CSV and JSON text. Each match points to a source line; wording is not proof of an event.</p>{store.evidence.filter(e=>e.file?.extractedText).map(e=>{const rows=analyseEvidenceText(e.file.extractedText);return <div className="analysis-evidence" key={e.id}><div className="analysis-evidence-title"><strong>{e.name}</strong><span>{e.id} · {e.file.name} · SHA-256 {e.file.sha256?.slice(0,16)}…</span></div>{rows.length?<div className="observation-list">{rows.slice(0,80).map((row,i)=><div className="observation-row" key={i}><span className={row.matches.some(m=>m.severity==='Review')?'observation-review':'observation-info'}>{row.matches.map(m=>m.label).join(', ')}</span><code>Line {row.line}</code><p>{row.text}</p></div>)}</div>:<p className="analysis-empty">No configured keyword patterns matched this text. This does not establish that the file is benign.</p>}</div>})}{!store.evidence.some(e=>e.file?.extractedText)&&<Empty text="No supported text-based evidence has been added. Add a TXT, LOG, CSV or JSON file to inspect its text locally."/>}<div className="analysis-disclaimer"><AlertTriangle size={17}/><span>Automated keyword indicators are triage aids only. They can produce false positives and false negatives, do not establish intent or attribution, and must be checked against the original file.</span></div></div>
          <div className="panel analysis-panel"><PanelHeading kicker="CROSS-DOCUMENT REVIEW" title="Potentially conflicting statements"/><p className="analysis-help">Pairs of source lines with opposing wording and shared topic terms, limited to records in the same investigation. These are review leads—not proof of a contradiction.</p>{potentialConflicts.length ? <div className="conflict-list">{potentialConflicts.map((item,index)=><article className="conflict-card" key={index}><div className="conflict-card-top"><span className="conflict-label"><AlertTriangle size={13}/>{item.category}</span><span>{item.sharedTerms.join(' · ')}</span></div><div className="conflict-pair"><div><strong>{item.left.name}</strong><small>{item.left.id} · Line {item.left.line}{item.left.date ? ` · ${item.left.date}` : ''}</small><p>{item.left.excerpt}</p></div><div><strong>{item.right.name}</strong><small>{item.right.id} · Line {item.right.line}{item.right.date ? ` · ${item.right.date}` : ''}</small><p>{item.right.excerpt}</p></div></div></article>)}</div> : <Empty text="No potential conflicting statement pairs found in the currently available extracted text."/>}</div>
          <div className="panel analysis-panel"><PanelHeading kicker="SOURCE-DATED EVENTS" title="Evidence timeline"/><p className="analysis-help">Dates are extracted from supported text files and tied to their original line numbers. Undated records and ambiguous date formats are not guessed.</p>{evidenceTimeline.length ? <div className="timeline-list">{evidenceTimeline.map((event,index)=><article className="timeline-row" key={`${event.evidenceId}-${event.line}-${index}`}><div className="timeline-date"><CalendarDays size={14}/><strong>{event.date}</strong></div><div className="timeline-entry"><strong>{event.evidenceName}</strong><small>{event.evidenceId} · {event.evidenceName} · Line {event.line}</small><p>{event.excerpt}</p></div></article>)}</div> : <Empty text="No supported dates found. Add a TXT, LOG, CSV or JSON file containing dates such as 2026-04-13 or 13/04/2026."/>}<p className="timeline-limit">Timeline entries are source references, not independently verified event timestamps.</p></div></>}
        {active === 'Analysis' && <><EvidenceRelationshipGraph cases={store.cases} evidence={store.evidence}/><EvidenceAuditTrail events={store.auditEvents} evidence={store.evidence} onVerifyChain={verifyCustodyChain} chainStatus={chainStatus}/></>}
        {active === 'Reports' && <div className="panel report-panel"><div className="report-toolbar"><div><div className="section-kicker">REPORT BUILDER</div><h2>Workspace evidence register</h2><p>Generated from database-backed workspace records.</p></div><button className="primary-btn" onClick={() => window.print()}><Download size={15}/> Print / Save PDF</button></div><div className="report-document"><div className="report-brand">FORENSICQUERY <span>· INVESTIGATION INTELLIGENCE</span></div><h1>Investigation Register Report</h1><p className="report-date">Generated {stamp()} · Fictional demo workspace</p><h3>Summary</h3><p>This report lists investigation and evidence metadata returned by the FORENSICQUERY API. It does not authenticate source files or make forensic findings.</p><h3>Investigations ({store.cases.length})</h3>{store.cases.map(c=><div className="report-item" key={c.id}><strong>{c.id} — {c.title}</strong><p>{c.type} · {c.status}</p><p>{c.description}</p></div>)}<h3>Evidence register ({store.evidence.length})</h3>{store.evidence.map(e=><div className="report-item" key={e.id}><strong>{e.id} — {e.name}</strong><p>Type: {e.type} · Integrity label: {e.integrity}</p><p>Source: {e.source || 'Not specified'} · Description: {e.description || 'Not provided'}</p>{e.file && <><p>File: {e.file.name} · {formatBytes(e.file.size)} · MIME: {e.file.type || 'unknown'} · SHA-256: {e.file.sha256} · OCR: {e.file.ocrStatus || 'not run'} · Method: {e.file.extractionMethod || 'native'} · Hash recorded: {new Date(e.file.hashedAt).toLocaleString()}</p>{e.file.extractedText && <div className="report-source-lines"><strong>Extracted source references (first 30 lines)</strong>{e.file.extractedText.split(/\r?\n/).slice(0,30).map((line,index)=><p key={index}><code>{e.id} · {e.file.name} · L{index+1}</code>{line.slice(0,500)}</p>)}</div>}</>}</div>)}{!store.cases.length&&!store.evidence.length&&<Empty text="No records available to include in the report."/>}<h3>Source-linked timeline ({evidenceTimeline.length})</h3>{evidenceTimeline.slice(0,250).map((event,index)=><div className="report-item" key={index}><strong>{event.date} — {event.evidenceName}</strong><p>{event.evidenceId} · {event.evidenceName} · Line {event.line}</p><p>{event.excerpt}</p></div>)}<h3>Potential conflicts for human review ({potentialConflicts.length})</h3>{potentialConflicts.slice(0,100).map((item,index)=><div className="report-item" key={index}><strong>{item.category}</strong><p>{item.left.name} · {item.left.id} · Line {item.left.line}: {item.left.excerpt}</p><p>{item.right.name} · {item.right.id} · Line {item.right.line}: {item.right.excerpt}</p></div>)}<h3>Recent custody events ({store.auditEvents.length})</h3>{store.auditEvents.slice(0,100).map(event=><div className="report-item" key={event.id}><strong>{event.type} · {event.createdAt}</strong><p>Evidence: {event.evidenceId || 'Workspace event'} · Chain sequence: {event.chainSequence ?? 'Legacy / not chained'}</p><p>Event hash: {event.eventHash || 'Not available'}</p></div>)}<p className="report-warning">LIMITATION: This report compiles account data and extracted text. OCR may be inaccurate; source excerpts are locators, not proof. Hash checks compare current stored bytes with a previously recorded digest. The application-level event chain is not an external trusted timestamp or forensic certification. Do not draw conclusions about guilt, innocence, or real-world events from this report.</p></div></div>}
        {active === 'Settings' && <div className="settings-grid"><div className="panel setting-card"><div className="setting-icon"><Sun size={19}/></div><h2>Appearance</h2><p>Choose the workspace colour theme.</p><div className="setting-actions"><button className={`secondary-btn ${theme==='light'?'selected':''}`} onClick={()=>setTheme('light')}>Light theme</button><button className={`secondary-btn ${theme==='dark'?'selected':''}`} onClick={()=>setTheme('dark')}>Dark theme</button></div></div><div className="panel setting-card"><div className="setting-icon"><ArrowDownToLine size={19}/></div><h2>Export workspace</h2><p>Download investigations, evidence metadata and activity as JSON.</p><button className="secondary-btn" onClick={exportData}>Export data <Download size={14}/></button></div><div className="panel setting-card"><div className="setting-icon"><AlertTriangle size={19}/></div><h2>Reset demo data</h2><p>Clear this browser's cached activity and analysis state. Database records are not deleted.</p><button className="secondary-btn danger-btn" onClick={()=>{if(confirm('Clear local activity and analysis cache? This will not delete database records.')){setStore(s=>({...s,activity:[],conversations:[]}));setChat([]);setNotice('Local cache cleared; database records unchanged')}}}>Reset workspace</button></div><div className="panel setting-card mfa-setting-card"><div className="setting-icon"><LockKeyhole size={19}/></div><h2>Multi-factor authentication</h2><p>Protect sign-ins with a time-based authenticator code. Your current session assurance level is <strong>{mfaState.currentLevel || 'aal1'}</strong>.</p>{mfaState.factors?.filter(f => f.factor_type === 'totp' && f.status === 'verified').map(f => <div className="mfa-factor-row" key={f.id}><span><strong>Authenticator enabled</strong><small>{f.friendly_name || 'TOTP factor'} · {f.created_at ? new Date(f.created_at).toLocaleDateString() : 'Active'}</small></span><button className="secondary-btn danger-btn" onClick={() => disableMfaFactor(f.id)}>Remove</button></div>)}{mfaState.factors?.filter(f => f.factor_type === 'totp' && f.status !== 'verified').map(f => <div className="mfa-factor-row" key={f.id}><span><strong>Unverified authenticator setup</strong><small>Finish verification or discard this setup.</small></span><button className="secondary-btn danger-btn" onClick={() => disableMfaFactor(f.id)}>Discard</button></div>)}{!mfaState.factors?.some(f => f.factor_type === 'totp' && f.status === 'verified') && !mfaSetup && <button className="secondary-btn" onClick={startMfaEnrollment}>Set up authenticator MFA</button>}{mfaSetup && <div className="mfa-enrollment"><p>Scan this QR code using an authenticator app. Keep the secret private.</p>{mfaSetup.totp?.qr_code && <img alt="Authenticator setup QR code" src={mfaSetup.totp.qr_code.startsWith('data:') ? mfaSetup.totp.qr_code : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(mfaSetup.totp.qr_code)}/>}<label>Manual setup key<input readOnly value={mfaSetup.totp?.secret || ''}/></label><label>Authenticator code<input inputMode="numeric" autoComplete="one-time-code" maxLength="6" pattern="[0-9]{6}" value={mfaCode} onChange={e => setMfaCode(e.target.value)}/></label><div className="setting-actions"><button className="secondary-btn" onClick={() => {setMfaSetup(null);setMfaChallenge('');setMfaCode('')}}>Cancel</button><button className="primary-btn" onClick={verifyMfaEnrollment} disabled={!mfaCode.trim() || !mfaChallenge}>Verify and enable</button></div></div>}<p className="mfa-security-note">MFA setup is available, but requiring AAL2 for every sensitive API operation remains an explicit deployment setting. Configure FQ_REQUIRE_MFA=true only after enrolling and testing a recovery process.</p></div><div className="panel setting-card"><div className="setting-icon"><ShieldCheck size={19}/></div><h2>About this prototype</h2><p>FORENSICQUERY is a fictional-case investigation workspace. Investigation and evidence metadata are stored in the dedicated Supabase database. Evidence files are stored in a private bucket; text extraction supports PDF, DOCX, XLSX, TXT, LOG, CSV and JSON where readable text is present. PDF text extraction is best-effort; scanned PDFs and images can be sent to OCR.space Engine 2 for text recognition after a user confirmation. OCR is third-party processing and may be inaccurate. Search and analysis remain deterministic prototypes, not forensic conclusions.</p></div></div>}
        <footer className="page-footer"><span>FORENSICQUERY <i>·</i> Evidence first. Clarity always.</span><span><ShieldCheck size={14}/> Fictional demo data only</span></footer>
      </div>
    </main>
    {modal && <Modal title={modal==='case'?(editing?'Edit investigation':'New investigation'):(editing?'Edit evidence record':'Add evidence record')} onClose={()=>{setModal(null);setEditing(null)}}><RecordForm type={modal} initial={editing} cases={store.cases} onCancel={()=>{setModal(null);setEditing(null)}} onSave={modal==='case'?addCase:addEvidence} onFile={file=>setNotice(`Selected ${file.name}; file bytes are not uploaded in this local prototype.`)}/></Modal>}
    {preview && <div className="preview-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) { setPreview(null); setPreviewUrl('') } }}>
      <section className="preview-dialog" role="dialog" aria-modal="true" aria-label={'Evidence preview: ' + preview.name}>
        <header><div><strong>{preview.name}</strong><small>{preview.file?.name} · {preview.id}</small></div><button className="icon-btn" onClick={() => {setPreview(null);setPreviewUrl('')}} aria-label="Close preview"><X size={18}/></button></header>
        <div className="preview-content">{previewBusy ? <p>Opening private preview…</p> : previewUrl && preview.file?.type === 'application/pdf' ? <iframe title={preview.name} src={previewUrl} sandbox="allow-same-origin"/> : previewUrl && preview.file?.type?.startsWith('image/') ? <img src={previewUrl} alt={preview.name}/> : previewUrl && preview.file?.type?.startsWith('audio/') ? <audio controls src={previewUrl}/> : previewUrl && preview.file?.type === 'video/mp4' ? <video controls src={previewUrl}/> : preview.file?.extractedText ? <pre>{preview.file.extractedText}</pre> : <p>No safe in-app preview is available for this format. Download the original file to inspect it.</p>}</div>
        <footer><span>Private, short-lived signed URL · check the original before relying on extracted content</span><button className="secondary-btn" onClick={() => downloadEvidence(preview)}><Download size={14}/> Download original</button></footer>
      </section>
    </div>}
    {notice && <div className="toast"><Check size={16}/>{notice}</div>}
  </div>
}

function EvidenceAuditTrail({ events, evidence, onVerifyChain, chainStatus }) {
  const evidenceNames = new Map(evidence.map(item => [item.id, item.name]))
  const labels = {
    registered: 'Evidence record registered',
    ocr_completed: 'OCR transcription completed',
    ocr_no_text: 'OCR returned no readable text',
    integrity_check_passed: 'File integrity check passed',
    integrity_check_failed: 'File integrity mismatch',
    metadata_updated: 'Evidence metadata updated',
    file_uploaded: 'Evidence file uploaded',
    file_accessed: 'Private evidence file accessed',
    archived: 'Evidence record archived',
  }
  return <section className="panel analysis-panel audit-panel">
    <PanelHeading kicker="RECORD HISTORY" title="Evidence audit trail"/>
    <p className="analysis-help">Latest account-scoped evidence events, ordered by database timestamp. New events are linked by SHA-256 hashes and protected against application-level updates/deletes. This is not an external trusted timestamp or forensic certification.</p><div className="custody-chain-toolbar"><button className="secondary-btn" onClick={onVerifyChain} disabled={chainStatus === 'checking'}>{chainStatus === 'checking' ? 'Verifying chain…' : 'Verify custody hash chain'}</button><span className={'custody-chain-status ' + (chainStatus || '')}>{chainStatus === 'verified' ? 'Chain verified' : chainStatus === 'mismatch' ? 'Chain mismatch' : chainStatus === 'unavailable' ? 'Migration required / unavailable' : 'Verification not run'}</span></div>
    {events.length ? <div className="audit-list">{events.slice(0,100).map(event => {
      const detail = event.details || {}
      const title = labels[event.type] || 'Evidence event'
      const name = evidenceNames.get(event.evidenceId) || detail.file_name || 'Evidence record'
      const description = event.type === 'file_uploaded'
        ? [detail.file_name, Number.isFinite(detail.file_size) ? formatBytes(detail.file_size) : null, detail.mime_type, detail.extraction_status === 'extracted' ? `Text extracted: ${detail.extracted_characters || 0} characters` : detail.extraction_status === 'no_text_found' ? 'No readable text found' : detail.extraction_status === 'extraction_failed' ? 'Text extraction failed' : null].filter(Boolean).join(' · ')
        : typeof detail.note === 'string' ? detail.note : detail.access_method ? 'Private signed URL issued for ' + (detail.file_name || 'stored evidence') + ' (60-second expiry).' : detail.method ? 'OCR provider: ' + detail.provider + ' · ' + (detail.characters || 0) + ' extracted characters.' : detail.checked_at ? 'SHA-256 rechecked at ' + detail.checked_at + '.' : event.type === 'metadata_updated' ? 'Record fields were changed.' : ''
      return <article className="audit-row" key={event.id}>
        <span className="audit-marker"><Activity size={14}/></span>
        <div className="audit-copy"><strong>{title}</strong><span>{name}{event.evidenceId ? ` · ${event.evidenceId}` : ''}</span>{description && <small>{description}</small>}{event.chainSequence != null && <small>Chain #{event.chainSequence} · SHA-256 {event.eventHash ? event.eventHash.slice(0,24) + '…' : 'pending'}</small>}</div>
        <time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString()}</time>
      </article>
    })}</div> : <Empty text="No evidence activity has been recorded yet. Register an evidence record to begin its history."/>}
    <p className="timeline-limit">Showing up to the latest 100 events. Access is restricted by the evidence_events owner policy.</p>
  </section>
}
function EvidenceRelationshipGraph({ cases, evidence }) {
  const [caseFilter, setCaseFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const graph = buildEvidenceGraph(cases, evidence)
  const visibleEvidence = graph.nodes.filter(node => node.kind === 'evidence')
    .filter(node => caseFilter === 'all' || (caseFilter === 'unlinked' ? !cases.some(item => item.id === node.caseId) : node.caseId === caseFilter))
    .filter(node => typeFilter === 'all' || node.type === typeFilter)
  const visibleCaseIds = new Set(visibleEvidence.map(node => node.caseId).filter(id => cases.some(item => item.id === id)))
  const visibleCases = cases.filter(item => visibleCaseIds.has(item.id))
  const rows = visibleEvidence.map((node, index) => ({ node, y: 62 + index * 82 }))
  const caseY = new Map(visibleCases.map(item => {
    const linked = rows.filter(row => row.node.caseId === item.id)
    return [item.id, linked.length ? linked.reduce((sum, row) => sum + row.y, 0) / linked.length : 62]
  }))
  const height = Math.max(180, 100 + rows.length * 82)
  const types = [...new Set(evidence.map(item => item.type || 'Other'))].sort()
  return <div className="panel analysis-panel relationship-panel">
    <PanelHeading kicker="EVIDENCE RELATIONSHIPS" title="Investigation relationship graph"/>
    <p className="analysis-help">This graph shows only explicit investigation-to-evidence links saved in the database. It does not infer people, events, causation, or semantic relationships.</p>
    <div className="relationship-controls">
      <label>Investigation <select value={caseFilter} onChange={event => setCaseFilter(event.target.value)}><option value="all">All investigations</option><option value="unlinked">Unlinked evidence</option>{cases.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <label>Evidence type <select value={typeFilter} onChange={event => setTypeFilter(event.target.value)}><option value="all">All types</option>{types.map(type => <option key={type}>{type}</option>)}</select></label>
    </div>
    <div className="relationship-summary"><span><strong>{visibleCases.length}</strong> investigations</span><span><strong>{visibleEvidence.length}</strong> evidence records</span><span><strong>{visibleEvidence.filter(item => cases.some(c => c.id === item.caseId)).length}</strong> linked records</span></div>
    {visibleEvidence.length ? <div className="relationship-canvas" style={{height}}>
      <svg className="relationship-lines" viewBox={`0 0 1000 ${height}`} preserveAspectRatio="none" role="img" aria-label="Lines connect each evidence record to its explicitly linked investigation">
        {rows.map(({node,y}) => {
          const linked = cases.some(item => item.id === node.caseId)
          const startY = linked ? (caseY.get(node.caseId) || y) : y
          return <g key={node.id}><path d={`M 360 ${startY} C 470 ${startY}, 530 ${y}, 640 ${y}`} className={linked ? 'relationship-line' : 'relationship-line unlinked'}/></g>
        })}
      </svg>
      <div className="relationship-column case-column"><div className="relationship-column-label">INVESTIGATIONS</div>{visibleCases.map(item => <div className="relationship-node case-node" key={item.id} style={{top:caseY.get(item.id)-25}}><span className="relationship-node-kind">CASE</span><strong>{item.title}</strong><small>{item.id}</small></div>)}{visibleEvidence.some(item => !cases.some(c => c.id === item.caseId)) && <div className="relationship-node unlinked-node" style={{top:rows.find(row => !cases.some(c => c.id === row.node.caseId))?.y-25 || 37}}><span className="relationship-node-kind">UNLINKED</span><strong>Not assigned</strong><small>No case relationship recorded</small></div>}</div>
      <div className="relationship-column evidence-column"><div className="relationship-column-label">EVIDENCE RECORDS</div>{rows.map(({node,y})=><div className="relationship-node evidence-node" key={node.id} style={{top:y-25}}><span className="relationship-node-kind">{node.type.toUpperCase()}</span><strong>{node.label}</strong><small>{node.id} · {node.source || 'Source not specified'}</small></div>)}</div>
    </div> : <Empty text="No evidence records match these filters. Add evidence and link it to an investigation to build the graph."/>}
    <p className="timeline-limit">A line means only that the evidence record is assigned to that investigation. It is not an assessment of authenticity or relevance.</p>
  </div>
}
function Metric({icon:Icon,label,value}){return <div className="metric-card"><div className="metric-top"><div className="metric-icon"><Icon size={18}/></div><span className="metric-context">WORKSPACE TOTAL</span></div><div className="metric-label">{label}</div><div className="metric-value-row"><strong>{String(value).padStart(2,'0')}</strong></div><div className="metric-foot">Current database records</div></div>}
function PanelHeading({kicker,title,action,onAction}){return <div className="panel-heading"><div><div className="section-kicker">{kicker}</div><h2>{title}</h2></div>{action&&<button className="text-btn" onClick={onAction}>{action} <ArrowUpRight size={15}/></button>}</div>}
function CaseRow({item,onOpen}){return <button className="case-row case-row-button" onClick={onOpen}><div className="case-symbol blue"><FolderOpen size={19}/></div><div className="case-main"><strong>{item.title}</strong><span>{item.id} <i>·</i> {item.type}</span></div><Status value={item.status}/><ArrowUpRight size={15}/></button>}
function Status({value}){const tone=/mismatch|failed/i.test(value)?'red':/active|verified|complete/i.test(value)?'green':/review|pending|unverified/i.test(value)?'amber':'blue';return <span className={`status-pill ${tone}`}>{value}</span>}
function Empty({text}){return <div className="empty-state"><FolderOpen size={23}/><span>{text}</span></div>}
function ActivityList({items}){return <div className="activity-list">{items.map(a=><div className="activity-row" key={a.id}><div className="activity-icon blue"><Clock3 size={16}/></div><div className="activity-copy"><strong>{a.title}</strong><span>{a.detail}</span></div><div className="activity-time">{new Date(a.time).toLocaleString()}</div></div>)}{!items.length&&<Empty text="No activity recorded yet."/>}</div>}
function SearchBox({value,onChange,placeholder}){return <div className="search-box"><Search size={16}/><input value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}/></div>}
function Modal({title,onClose,children}){return <div className="modal-backdrop" onMouseDown={onClose}><div className="modal record-modal" onMouseDown={e=>e.stopPropagation()}><div className="modal-top"><div><div className="section-kicker">WORKSPACE RECORD</div><h2>{title}</h2></div><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18}/></button></div>{children}</div></div>}
function RecordForm({type,initial,cases,onSave,onCancel}) {
  const [form,setForm]=useState(initial||{title:'',type:type==='case'?'Digital forensics':'Document',status:'Active',description:'',name:'',source:'',integrity:'Unverified',caseId:''})
  const [selectedFile,setSelectedFile]=useState(null)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const set=(k,v)=>setForm(f=>({...f,[k]:v}))
  const submit=async event=>{
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      let fileMetadata=initial?.file || null
      if(type==='evidence' && selectedFile) {
        if(selectedFile.size > 25 * 1024 * 1024) throw new Error('Please choose a file smaller than 25 MB for this browser-based hashing step.')
        const supportedText = /\\.(txt|log|csv|json)$/i.test(selectedFile.name) || /text\\/|json/i.test(selectedFile.type); const extractedText = supportedText ? (await selectedFile.text()).slice(0, 200000) : ''; fileMetadata={name:selectedFile.name,size:selectedFile.size,type:selectedFile.type,lastModified:selectedFile.lastModified,sha256:await sha256File(selectedFile),hashedAt:now(),extractedText}
      }
      onSave(type==='case'
        ? {title:form.title.trim(),type:form.type,status:form.status,description:form.description.trim()}
        : {name:form.name.trim(),type:form.type,source:form.source.trim(),description:form.description.trim(),integrity:form.integrity,caseId:form.caseId,file:fileMetadata,uploadFile:selectedFile})
    } catch(err) {
      setError(err.message || 'Could not calculate the file hash.')
    } finally {
      setSaving(false)
    }
  }
  return <form onSubmit={submit}>{type==='case'?<><label>Investigation name<input required maxLength="100" value={form.title} onChange={e=>set('title',e.target.value)} placeholder="e.g. Project Northbridge"/></label><label>Category<select value={form.type} onChange={e=>set('type',e.target.value)}>{['Digital forensics','Document analysis','Timeline analysis','Incident review','Other'].map(v=><option key={v}>{v}</option>)}</select></label><label>Status<select value={form.status} onChange={e=>set('status',e.target.value)}>{['Active','In review','Evidence pending','Closed'].map(v=><option key={v}>{v}</option>)}</select></label><label>Description<textarea value={form.description} onChange={e=>set('description',e.target.value)} rows="3" maxLength="600"/></label></>:<><label>Evidence name<input required maxLength="120" value={form.name} onChange={e=>set('name',e.target.value)} placeholder="e.g. Access log extract"/></label><label>Evidence type<select value={form.type} onChange={e=>set('type',e.target.value)}>{['Document','Image','Log','Audio','Video','Other'].map(v=><option key={v}>{v}</option>)}</select></label><label>Related investigation<select value={form.caseId} onChange={e=>set('caseId',e.target.value)}><option value="">Unlinked</option>{cases.map(c=><option value={c.id} key={c.id}>{c.id} — {c.title}</option>)}</select></label><label>Source / origin<input value={form.source} onChange={e=>set('source',e.target.value)} maxLength="200" placeholder="Describe where this item came from"/></label><label>Integrity review label<select value={form.integrity} onChange={e=>set('integrity',e.target.value)}><option>Unverified</option><option>Pending review</option>{form.integrity === 'Verified' && <option disabled>Verified (automated hash check)</option>}{form.integrity === 'Mismatch' && <option disabled>Mismatch (automated hash check)</option>}</select></label><label>Description<textarea value={form.description} onChange={e=>set('description',e.target.value)} rows="3" maxLength="600"/></label><label>Upload evidence file to private storage<input type="file" accept=".pdf,.txt,.log,.csv,.json,.jpg,.jpeg,.png,.webp,.wav,.mp3,.mp4,.zip,.docx,.xlsx" onChange={e=>{setSelectedFile(e.target.files?.[0]||null);setError('')}}/><small>Maximum 25 MB. The server validates the file, recalculates SHA-256 and stores it privately. TXT, LOG, CSV and JSON text is retained for evidence analysis. {initial?.file && !selectedFile ? `Existing hash: ${initial.file.sha256.slice(0,20)}…` : selectedFile ? `Selected: ${selectedFile.name} (${formatBytes(selectedFile.size)})` : 'No file selected.'}</small></label></>}<p className="form-error" role="alert">{error}</p><div className="modal-actions"><button type="button" className="secondary-btn" onClick={onCancel}>Cancel</button><button className="primary-btn" type="submit" disabled={saving}>{saving ? 'Calculating hash…' : <><Check size={15}/> Save record</>}</button></div></form>}
export default App
