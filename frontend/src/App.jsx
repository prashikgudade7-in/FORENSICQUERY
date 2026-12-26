import { useEffect, useMemo, useState } from 'react'
import { loadWorkspace, saveInvestigation, deleteInvestigation, saveEvidence, archiveEvidence, createEvidenceUpload, finalizeEvidenceUpload, getEvidenceDownload, getEvidenceTextPreview, processEvidence, askEvidence, loadTimeline, loadContradictions, searchEvidence, recordReportGeneration, runEvidenceOcr, verifyEvidenceIntegrity, verifyEvidenceChain } from './lib/data.js'
import {
  Activity, AlertTriangle, Archive, ArrowDownToLine, ArrowUpRight, Bell, BookOpen,
  BriefcaseBusiness, CalendarDays, Check, ChevronDown, Clock3, FileSearch, FileText,
  Fingerprint, FolderOpen, LayoutDashboard, LockKeyhole, Menu, Moon, MoreHorizontal,
  Plus, Search, Settings, ShieldCheck, Sun, Trash2, UploadCloud, Users, X, Download,
  MessageSquare, Filter, Eye, Pencil, Send, Sparkles, LogOut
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
function stamp() { return new Date().toLocaleString() }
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
function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
function App({ user, onSignOut }) {
  const [store, setStore] = useState(() => ({ cases: [], evidence: [], activity: [], conversations: [] }))
  const [theme, setTheme] = useState(() => localStorage.getItem('forensicquery-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
  const [active, setActive] = useState('Overview')
  const [query, setQuery] = useState('')
  const [modal, setModal] = useState(null)
  const [editing, setEditing] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [chat, setChat] = useState([])
  const [analysis, setAnalysis] = useState({ timeline: [], contradictions: [], loading: false, error: '' })
  const [indexedSearch, setIndexedSearch] = useState({ results: [], loading: false, error: '' })
  const [notice, setNotice] = useState('')
  const [backendHealth, setBackendHealth] = useState({ checked: false, online: false, databaseConfigured: false, aiConfigured: false, ocrConfigured: false })
  const [preview, setPreview] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewText, setPreviewText] = useState(null)
  const [previewTextBusy, setPreviewTextBusy] = useState(false)
  const [ocrBusy, setOcrBusy] = useState('')
  const [chainStatus, setChainStatus] = useState('idle')
  useEffect(() => {
    let live = true
    loadWorkspace().then(data => {
      if (!live) return
      setStore({ ...data, conversations: [] })
    }).catch(error => { if (live) setNotice('Database connection failed: ' + error.message) })
    return () => { live = false }
  }, [])
  useEffect(() => {
    if (active !== 'Evidence vault' || query.trim().length < 2) {
      setIndexedSearch({ results: [], loading: false, error: '' })
      return
    }
    let live = true
    setIndexedSearch(s => ({ ...s, loading: true, error: '' }))
    const timer = setTimeout(() => {
      searchEvidence(query.trim()).then(result => {
        if (live) setIndexedSearch({ results: result.results || [], loading: false, error: '' })
      }).catch(error => {
        if (live) setIndexedSearch({ results: [], loading: false, error: error.message })
      })
    }, 300)
    return () => { live = false; clearTimeout(timer) }
  }, [active, query])
  useEffect(() => {
    if (!['Analysis', 'Reports'].includes(active)) return
    let live = true
    setAnalysis(s => ({ ...s, loading: true, error: '' }))
    Promise.all([loadTimeline(), loadContradictions()]).then(([timeline, contradictions]) => {
      if (live) setAnalysis({ timeline: timeline.events || [], contradictions: contradictions.candidates || [], loading: false, error: '' })
    }).catch(error => {
      if (live) setAnalysis(s => ({ ...s, loading: false, error: error.message }))
    })
    return () => { live = false }
  }, [active])
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('forensicquery-theme', theme) }, [theme])
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 3000); return () => clearTimeout(t) }, [notice])
  useEffect(() => { let live = true; fetch('/api/health').then(r => r.ok ? r.json() : Promise.reject(new Error('API unavailable'))).then(data => { if (live) setBackendHealth({ checked: true, online: data.status === 'online', databaseConfigured: Boolean(data.databaseConfigured), aiConfigured: Boolean(data.aiConfigured), ocrConfigured: Boolean(data.ocrConfigured) }) }).catch(() => { if (live) setBackendHealth({ checked: true, online: false, databaseConfigured: false, aiConfigured: false, ocrConfigured: false }) }); return () => { live = false } }, [])
  const addCase = async (data) => {
    try {
      const item = await saveInvestigation(data, editing && editing.id)
      setStore(s => ({ ...s, cases: editing ? s.cases.map(c => c.id === editing.id ? item : c) : [item, ...s.cases] }))
      setModal(null); setEditing(null); setNotice(item.auditRecorded ? 'Investigation saved to database' : 'Investigation saved, but its audit event could not be recorded')
    } catch (error) { setNotice('Save failed: ' + error.message) }
  }
  const deleteCase = async (item) => {
    if (!confirm('Delete "' + item.title + '"? This is allowed only after every linked evidence record has been reassigned or unlinked.')) return
    try {
      const result = await deleteInvestigation(item.id)
      setStore(s => ({ ...s, cases: s.cases.filter(c => c.id !== item.id) }))
      setNotice(result.audit_recorded ? 'Investigation deleted from database' : 'Investigation deleted, but its audit event could not be recorded')
    } catch (error) { setNotice('Delete failed: ' + error.message) }
  }
  const addEvidence = async (data) => {
    let pendingUploadId = null
    let processingNotice = ''
    try {
      let item
      if (data.uploadFile) {
        if (editing) throw new Error('Create a new evidence record to attach a new file; verified objects are immutable.')
        const intent = await createEvidenceUpload(data)
        pendingUploadId = intent.evidence.id
        const uploaded = await fetch(intent.upload.url, { method: 'PUT', headers: { 'Content-Type': intent.evidence.mime_type }, body: data.uploadFile, credentials: 'omit' })
        if (!uploaded.ok) throw new Error('Storage upload failed. The pending evidence record can be retried or archived.')
        item = await finalizeEvidenceUpload(intent.evidence.id)
        pendingUploadId = null
        try {
          const processed = await processEvidence(item.id)
          item = { ...item, processingStatus: 'processed', file: { ...item.file, extractedText: processed.extracted_text || '' } }
          if (processed.no_text_found) processingNotice = 'No embedded text was found. Use OCR for supported scanned PDFs or images after confirming external processing.'
        } catch (processingError) {
          const unsupported = processingError.status === 415
          item = { ...item, processingStatus: unsupported ? 'unsupported' : 'failed' }
          processingNotice = unsupported
            ? 'File uploaded and verified; text extraction is not supported for this format yet.'
            : 'File uploaded and verified; document processing could not complete: ' + processingError.message
        }
      } else {
        item = await saveEvidence(data, editing && editing.id)
      }
      setStore(s => ({ ...s, evidence: editing ? s.evidence.map(e => e.id === editing.id ? item : e) : [item, ...s.evidence] }))
      setModal(null); setEditing(null); setNotice(processingNotice || (!item.auditRecorded ? 'Evidence saved, but its audit event could not be recorded' : (data.uploadFile ? 'File uploaded and verified by the server' : 'Evidence metadata saved without a file')))
    } catch (error) {
      if (pendingUploadId) await archiveEvidence(pendingUploadId).catch(() => {})
      setNotice('Evidence save failed: ' + error.message)
    }
  }
  const removeEvidence = async (item) => {
    if (!confirm('Archive evidence record "' + item.name + '"? Its audit history will be retained.')) return
    try {
      const result = await archiveEvidence(item.id)
      setStore(s => ({ ...s, evidence: s.evidence.filter(e => e.id !== item.id) }))
      setNotice(!result.storage_deleted ? 'Evidence archived, but private file cleanup failed and needs administrator review' : (result.audit_recorded ? 'Evidence archived; audit history retained' : 'Evidence archived, but its audit event could not be recorded'))
    } catch (error) { setNotice('Archive failed: ' + error.message) }
  }

  const openPreview = async (item) => {
    setPreview(item); setPreviewUrl(''); setPreviewText(null); setPreviewTextBusy(false); setPreviewBusy(true)
    try {
      const result = await getEvidenceDownload(item.id, 'preview')
      setPreviewUrl(result.download_url)
    } catch (error) {
      setPreview(null); setPreviewText(null)
      setNotice('Preview failed: ' + error.message)
    } finally { setPreviewBusy(false) }
  }
  const loadPreviewText = async () => {
    if (!preview?.id || previewTextBusy) return
    setPreviewTextBusy(true)
    try {
      const result = await getEvidenceTextPreview(preview.id)
      setPreviewText(result)
    } catch (error) {
      setNotice('Extracted text unavailable: ' + error.message)
    } finally { setPreviewTextBusy(false) }
  }
  const runOcr = async (item) => {
    if (!confirm('This sends the selected private file to the external OCR.space service for text recognition. Continue only if you are authorized to share this file with that provider.')) return
    setOcrBusy(item.id)
    try {
      const result = await runEvidenceOcr(item.id)
      setStore(s => ({ ...s, evidence: s.evidence.map(e => e.id === item.id ? { ...e, file: { ...e.file, extractedText: result.text, ocrStatus: result.status, extractionMethod: 'ocr-space-engine-2' } } : e) }))
      setNotice(result.status === 'ocr_completed' ? 'OCR completed. Review the transcription against the original file.' : 'OCR found no readable text.')
    } catch (error) { setNotice('OCR failed: ' + error.message) }
    finally { setOcrBusy('') }
  }
  const verifyIntegrity = async (item) => {
    try {
      const result = await verifyEvidenceIntegrity(item.id)
      setStore(s => ({ ...s, evidence: s.evidence.map(e => e.id === item.id ? { ...e, integrity: result.verified ? 'Verified' : 'Mismatch' } : e) }))
      setNotice(result.verified ? 'SHA-256 integrity check passed.' : 'SHA-256 mismatch detected. Preserve the original and investigate.')
    } catch (error) { setNotice('Integrity verification failed: ' + error.message) }
  }
  const verifyChain = async () => {
    setChainStatus('checking')
    try {
      const result = await verifyEvidenceChain()
      setChainStatus(result.verified ? 'verified' : 'mismatch')
      setNotice(result.verified ? 'The account-scoped evidence event hash chain verified.' : 'The evidence event hash chain did not verify.')
    } catch (error) {
      setChainStatus('unavailable')
      setNotice('Custody chain verification unavailable: ' + error.message)
    }
  }
  const ask = async () => {
    const q = question.trim()
    if (!q) return
    setQuestion('')
    setChat(c => [...c, { role: 'user', text: q }])
    try {
      const result = await askEvidence(q)
      setChat(c => [...c, { role: 'assistant', text: result.answer, sources: result.sources || [], mode: result.mode }])
    } catch (error) {
      setChat(c => [...c, { role: 'assistant', text: 'Evidence search failed: ' + error.message, sources: [] }])
    }
  }
  const filteredCases = store.cases.filter(c => `${c.id} ${c.title} ${c.type} ${c.status}`.toLowerCase().includes(query.toLowerCase()))
  const filteredEvidence = store.evidence.filter(e => `${e.id} ${e.name} ${e.type} ${e.source}`.toLowerCase().includes(query.toLowerCase()))
  const metrics = [{ icon: BriefcaseBusiness, label: 'Investigations', value: store.cases.length }, { icon: Archive, label: 'Evidence records', value: store.evidence.length }, { icon: FileSearch, label: 'AI queries this session', value: chat.filter(m => m.role === 'user').length }, { icon: AlertTriangle, label: 'Unverified records', value: store.evidence.filter(e => e.integrity !== 'Verified').length }]
  const heading = { Overview: 'Investigation overview', Investigations: 'Investigations', 'Evidence vault': 'Evidence vault', 'AI investigation': 'AI investigation', Analysis: 'Evidence analysis', Reports: 'Investigation reports', Settings: 'Workspace settings' }[active]
  const auditReportExport = async (reportType, reportSha256 = null) => {
    const result = await recordReportGeneration({
      investigation_count: store.cases.length,
      evidence_count: store.evidence.length,
      timeline_count: analysis.timeline.length,
      contradiction_count: analysis.contradictions.length,
      report_type: reportType,
      ...(reportSha256 ? { report_sha256: reportSha256 } : {}),
    })
    if (result.event) {
      setStore(s => ({
        ...s,
        activity: [{
          id: result.event.id, title: 'Report generated',
          detail: reportType === 'json' ? 'Workspace JSON export prepared.' : 'Investigation register report prepared.',
          time: result.event.created_at, evidenceId: null,
          investigationId: null, actorId: result.event.actor_id,
        }, ...s.activity].slice(0, 100),
      }))
    }
  }
  const printReport = async () => {
    try { await auditReportExport('print') }
    catch (error) { setNotice('Report is ready, but its audit event could not be recorded: ' + error.message) }
    window.print()
  }
  const exportData = async () => {
    const payload = { schema_version: 1, generated_at: now(), ...store, analysis }
    const serialized = JSON.stringify(payload, null, 2)
    let reportSha256 = null
    try {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized))
      reportSha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    } catch { /* JSON export remains available if Web Crypto is unavailable. */ }
    try { await auditReportExport('json', reportSha256) }
    catch (error) { setNotice('JSON export is ready, but its audit event could not be recorded: ' + error.message) }
    const report = { ...payload, ...(reportSha256 ? { report_sha256: reportSha256 } : {}) }
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'forensicquery-workspace-export.json'
    a.click()
    URL.revokeObjectURL(url)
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
          <div className="panel assistant-panel"><div className="assistant-heading"><div className="assistant-mark"><BookOpen size={19}/></div><div><div className="section-kicker">EVIDENCE-LED WORKFLOW</div><h2>Investigation assistant</h2></div><span className="online-indicator">RETRIEVAL</span></div><p className="assistant-copy">Search indexed evidence text saved to your account. Results include source excerpts; no autonomous forensic conclusions are produced.</p><div className="prompt-label">TRY ASKING</div><button className="prompt-chip" onClick={() => setActive('AI investigation')}>“ Find evidence mentioning access <ArrowUpRight size={14}/></button><button className="prompt-chip" onClick={() => setActive('AI investigation')}>“ Find authentication failure entries <ArrowUpRight size={14}/></button><div className="assistant-divider"/><div className="assistant-note"><ShieldCheck size={16}/><span>Retrieved excerpts are not findings. Verify every observation against original materials.</span></div><button className="assistant-cta" onClick={() => setActive('AI investigation')}>Open investigation assistant <ArrowUpRight size={15}/></button></div></section>
          <section className="panel activity-panel"><PanelHeading kicker="WORKSPACE PULSE" title="Recent activity"/><ActivityList items={store.activity.slice(0,5)}/></section>
        </>}
        {active === 'Investigations' && <><div className="toolbar-row"><SearchBox value={query} onChange={setQuery} placeholder="Search investigations..."/><span className="result-count">{filteredCases.length} results</span></div><div className="panel data-panel"><div className="data-table-head"><span>INVESTIGATION</span><span>TYPE</span><span>STATUS</span><span>UPDATED</span><span>ACTIONS</span></div>{filteredCases.map(c => <div className="data-row" key={c.id}><div><strong>{c.title}</strong><small>{c.id} · {c.description}</small></div><span>{c.type}</span><span><Status value={c.status}/></span><span>{new Date(c.updatedAt).toLocaleDateString()}</span><div className="row-actions"><button className="icon-btn" title="Edit" onClick={() => {setEditing(c);setModal('case')}}><Pencil size={15}/></button><button className="icon-btn danger" title="Delete" onClick={() => deleteCase(c)}><Trash2 size={15}/></button></div></div>)}{!filteredCases.length && <Empty text="No matching investigations. Create a new investigation to begin."/>}</div></>}
        {active === 'Evidence vault' && <><div className="toolbar-row"><SearchBox value={query} onChange={setQuery} placeholder="Search evidence records..."/><span className="result-count">{filteredEvidence.length} records</span></div>{query.trim().length >= 2 && <div className="panel analysis-panel"><PanelHeading kicker="INDEXED DOCUMENT SEARCH" title="Full-text matches"/>{indexedSearch.loading && <p className="analysis-help">Searching extracted evidence…</p>}{indexedSearch.error && <p className="analysis-help">Search unavailable: {indexedSearch.error}</p>}{indexedSearch.results.map(result=><div className="observation-row" key={result.evidence_id}><strong>{result.evidence_name}</strong><span>{result.file_name || result.evidence_id} · {result.line_number ? `indexed line ${result.line_number}` : 'line locator unavailable'} · {result.extraction_method || 'metadata'} · relevance {Number(result.relevance || 0).toFixed(3)}</span><p>{result.snippet}</p><small>Evidence ID: {result.evidence_id} · SHA-256: {result.sha256 || 'unavailable'}</small></div>)}{!indexedSearch.loading && !indexedSearch.error && !indexedSearch.results.length && <Empty text="No indexed document matches. Upload and process TXT, LOG, CSV, JSON, Markdown, XML, HTML, TSV, PDF text, DOCX or XLSX, or try another query. Scanned PDFs and images may require OCR."/>}</div>}<div className="panel data-panel"><div className="data-table-head evidence-head"><span>EVIDENCE ITEM</span><span>TYPE</span><span>INVESTIGATION</span><span>INTEGRITY</span><span>ACTIONS</span></div>{filteredEvidence.map(e => <div className="data-row evidence-row" key={e.id}><div><strong>{e.name}</strong><small>{e.id} · {e.source || 'Source not specified'}{e.file ? ` · ${formatBytes(e.file.size)} · SHA-256 ${e.file.sha256.slice(0, 16)}…` : ''}</small></div><span>{e.type}</span><span>{store.cases.find(c => c.id === e.caseId)?.title || 'Unlinked'}</span><span><Status value={e.integrity}/></span><div className="row-actions">{e.uploadStatus === 'verified' && <><button className="icon-btn" title="Preview evidence" onClick={() => openPreview(e)}><Eye size={15}/></button><button className="icon-btn" title="Verify SHA-256 integrity" onClick={() => verifyIntegrity(e)}><ShieldCheck size={15}/></button>{e.file && ['application/pdf','image/jpeg','image/png','image/webp'].includes(e.file.type) && <button className="icon-btn" title={!backendHealth.ocrConfigured ? 'OCR provider is not configured' : e.file.size > 1048576 ? 'OCR provider limit is 1 MiB' : 'Run OCR'} disabled={!backendHealth.ocrConfigured || e.file.size > 1048576 || ocrBusy === e.id} onClick={() => runOcr(e)}><FileSearch size={15}/></button>}<button className="icon-btn" title="Download verified file" onClick={async () => { try { const result = await getEvidenceDownload(e.id); window.location.assign(result.download_url) } catch (error) { setNotice('Download failed: ' + error.message) } }}><Download size={15}/></button></>}<button className="icon-btn" title="Edit" onClick={() => {setEditing(e);setModal('evidence')}}><Pencil size={15}/></button><button className="icon-btn danger" title="Delete" onClick={() => removeEvidence(e)}><Trash2 size={15}/></button></div></div>)}{!filteredEvidence.length && <Empty text="No evidence records yet. Add a record or upload a file to begin."/>}</div><p className="safety-hint"><ShieldCheck size={15}/> Files up to 6 MiB are stored privately and verified server-side. Larger files and malware scanning are not supported yet.</p></>}
        {active === 'AI investigation' && <div className="panel chat-panel"><div className="chat-intro"><div className="assistant-mark"><Sparkles size={20}/></div><div><h2>Evidence question workspace</h2><p>{backendHealth.aiConfigured ? 'Search indexed evidence with optional source-grounded AI enabled.' : 'Search verified, indexed text evidence. Optional AI answers are disabled by default and require explicit server-side configuration.'}</p></div></div><div className="chat-messages">{!chat.length && <Empty text="Start with a question about your evidence register. Example: Which records mention access?"/>}{chat.map((m,i) => <div className={`chat-message ${m.role}`} key={i}><div className="chat-role">{m.role === 'user' ? 'YOU' : (m.mode === 'ai-grounded' ? 'AI · SOURCE-GROUNDED' : 'SOURCE RETRIEVAL')}</div><p>{m.text}</p>{m.sources?.length > 0 && <div className="source-list"><strong>Retrieved evidence sources — verify original files</strong>{m.sources.map(s => <div key={s.id}><FileText size={14}/>{s.name} <small>{s.fileName || s.id}</small><p>{s.excerpt}</p><small>{s.lineNumber ? `Indexed text line ${s.lineNumber} · ${s.extractionMethod || 'native'}` : 'Document metadata / line locator unavailable'}</small><small>SHA-256: {s.sha256 || 'not available'}</small></div>)}</div>}</div>)}</div><form className="chat-compose" onSubmit={e => {e.preventDefault();ask()}}><input value={question} onChange={e => setQuestion(e.target.value)} placeholder="Ask a question about your evidence records..."/><button className="primary-btn" type="submit"><Send size={15}/> Ask</button></form><p className="safety-hint"><AlertTriangle size={15}/> {backendHealth.aiConfigured ? 'AI mode is enabled: retrieved excerpts are sent to the configured model provider. Answers are not validated findings.' : 'Retrieval-only mode: excerpts are source pointers, not validated forensic conclusions.'}</p></div>}
        {active === 'Analysis' && <><section className="metric-grid">{[{icon:FolderOpen,label:'Investigations',value:store.cases.length},{icon:Archive,label:'Evidence records',value:store.evidence.length},{icon:ShieldCheck,label:'Marked verified',value:store.evidence.filter(e=>e.integrity==='Verified').length},{icon:AlertTriangle,label:'Needs review',value:store.evidence.filter(e=>e.integrity!=='Verified').length}].map(m=><Metric key={m.label} {...m}/>)}</section><div className="panel analysis-panel"><PanelHeading kicker="CHRONOLOGICAL REVIEW" title="Evidence timeline"/>{analysis.loading && <p className="analysis-help">Loading indexed evidence timelines…</p>}{analysis.error && <p className="analysis-help">Analysis unavailable: {analysis.error}</p>}{analysis.timeline.map((event,i)=><div className="observation-row" key={event.evidenceId + '-' + event.line + '-' + i}><strong>{new Date(event.timestamp).toLocaleString()}</strong><span>{event.evidenceName} · {event.fileName} · line {event.line}</span><p>{event.description}</p><small>Evidence ID: {event.evidenceId} · SHA-256: {event.sha256 || 'unavailable'}</small></div>)}{!analysis.loading && !analysis.error && !analysis.timeline.length && <Empty text="No timestamped lines found in processed evidence. Supported date formats include ISO date and timestamp values."/>}</div><div className="panel analysis-panel"><PanelHeading kicker="CROSS-SOURCE REVIEW" title="Potential contradictions"/><p className="analysis-help">Rule-based opposite-status signals are surfaced for manual review only. Similar wording does not prove that two records conflict.</p>{analysis.contradictions.map((pair,i)=><div className="analysis-evidence" key={i}><strong>{pair.category} · {pair.reviewStatus}</strong><div className="observation-row"><span>{pair.first.evidenceName} · line {pair.first.line}</span><p>{pair.first.text}</p><small>Evidence ID: {pair.first.evidenceId} · SHA-256: {pair.first.sha256 || 'unavailable'}</small></div><div className="observation-row"><span>{pair.second.evidenceName} · line {pair.second.line}</span><p>{pair.second.text}</p><small>Evidence ID: {pair.second.evidenceId} · SHA-256: {pair.second.sha256 || 'unavailable'}</small></div></div>)}{!analysis.loading && !analysis.error && !analysis.contradictions.length && <Empty text="No configured opposite-status pairs were detected in the processed evidence. This does not prove that records are consistent."/>}</div><div className="panel analysis-panel"><PanelHeading kicker="RECORD BREAKDOWN" title="Evidence by category"/>{['Document','Image','Log','Audio','Video','Other'].map(type=>{const n=store.evidence.filter(e=>e.type===type).length;return <div className="bar-row" key={type}><span>{type}</span><div className="bar-track"><i style={{width:`${store.evidence.length ? n/store.evidence.length*100 : 0}%`}}/></div><strong>{n}</strong></div>})}</div><div className="panel analysis-panel"><PanelHeading kicker="DOCUMENT PROCESSING" title="Indexed evidence records"/><p className="analysis-help">Verified TXT, LOG, CSV, JSON, Markdown, XML, HTML, TSV, best-effort PDF text, DOCX and XLSX files are extracted and indexed. Scanned PDFs and images may require optional OCR; audio, video and ZIP files are stored but not natively indexed.</p>{store.evidence.map(e=><div className="analysis-evidence" key={e.id}><div className="analysis-evidence-title"><strong>{e.name}</strong><span>{e.file?.name || 'Metadata only'} · {e.processingStatus || 'not_processed'} · {e.id}</span></div><p>Integrity: {e.integrity} · Upload: {e.uploadStatus} · OCR: {e.file?.ocrStatus || 'not run'}</p></div>)}{!store.evidence.length&&<Empty text="No evidence records have been added yet."/>}<div className="analysis-disclaimer"><AlertTriangle size={17}/><span>File signatures and SHA-256 checks do not replace malware scanning, parser validation, or independent examination of original evidence.</span></div></div></>}
        {active === 'Reports' && <div className="panel report-panel"><div className="report-toolbar"><div><div className="section-kicker">REPORT BUILDER</div><h2>Workspace evidence register</h2><p>Generated from database-backed workspace records.</p></div><div className="report-actions"><button className="secondary-btn" onClick={verifyChain} disabled={chainStatus === 'checking'}><ShieldCheck size={15}/> {chainStatus === 'checking' ? 'Verifying chain…' : 'Verify custody chain'}</button><button className="primary-btn" onClick={printReport}><Download size={15}/> Print / Save PDF</button></div></div><div className="report-document"><div className="report-brand">FORENSICQUERY <span>· INVESTIGATION INTELLIGENCE</span></div><h1>Investigation Register Report</h1><p className="report-date">Generated {stamp()} · Account-scoped evidence workspace</p><h3>Summary</h3><p>This report lists investigation and evidence metadata returned by the FORENSICQUERY API. It does not authenticate source files or make forensic findings.</p><h3>Investigations ({store.cases.length})</h3>{store.cases.map(c=><div className="report-item" key={c.id}><strong>{c.id} — {c.title}</strong><p>{c.type} · {c.status}</p><p>{c.description}</p></div>)}<h3>Evidence register ({store.evidence.length})</h3>{store.evidence.map(e=><div className="report-item" key={e.id}><strong>{e.id} — {e.name}</strong><p>Type: {e.type} · Integrity label: {e.integrity}</p><p>Source: {e.source || 'Not specified'} · Description: {e.description || 'Not provided'}</p>{e.file && <p>File: {e.file.name} · {formatBytes(e.file.size)} · MIME: {e.file.type || 'unknown'} · SHA-256: {e.file.sha256} · Hash calculated: {new Date(e.file.hashedAt).toLocaleString()} · OCR status: {e.file.ocrStatus || 'not run'}</p>}</div>)}{!store.cases.length&&!store.evidence.length&&<Empty text="No records available to include in the report."/>}<h3>Evidence audit trail ({store.activity.length})</h3>{store.activity.map(event=><div className="report-item" key={event.id}><strong>{event.title}</strong><p>{event.detail}</p><p>{new Date(event.time).toLocaleString()} · Evidence ID: {event.evidenceId || 'not linked'} · Actor: {event.actorId || 'unavailable'}</p>{event.chainSequence != null && <p>Chain sequence: {event.chainSequence} · Previous hash: {event.previousEventHash || 'genesis'} · Event hash: {event.eventHash || 'unavailable'}</p>}</div>)}<h3>Analysis snapshot</h3><p>Timeline events: {analysis.timeline.length} · Potential contradiction candidates: {analysis.contradictions.length}</p><h3>Timeline extracts (first 100)</h3>{analysis.timeline.slice(0,100).map((event,i)=><div className="report-item" key={event.evidenceId + '-' + event.line + '-' + i}><strong>{new Date(event.timestamp).toLocaleString()} — {event.evidenceName}</strong><p>{event.description}</p><p>Line {event.line} · Evidence ID: {event.evidenceId} · SHA-256: {event.sha256 || 'unavailable'}</p></div>)}<h3>Potential contradiction candidates (first 20)</h3>{analysis.contradictions.slice(0,20).map((pair,i)=><div className="report-item" key={i}><strong>{pair.category} — {pair.reviewStatus}</strong><p>{pair.first.evidenceName}, line {pair.first.line}: {pair.first.text}</p><p>{pair.second.evidenceName}, line {pair.second.line}: {pair.second.text}</p><p>Source IDs: {pair.first.evidenceId} / {pair.second.evidenceId}</p></div>)}<p className="report-warning">LIMITATION: Automated extraction and rule-based analysis are triage aids, not validated forensic findings. Confirm every item against original evidence and maintain appropriate chain-of-custody procedures.</p></div></div>}
        {active === 'Settings' && <div className="settings-grid"><div className="panel setting-card"><div className="setting-icon"><Sun size={19}/></div><h2>Appearance</h2><p>Choose the workspace colour theme.</p><div className="setting-actions"><button className={`secondary-btn ${theme==='light'?'selected':''}`} onClick={()=>setTheme('light')}>Light theme</button><button className={`secondary-btn ${theme==='dark'?'selected':''}`} onClick={()=>setTheme('dark')}>Dark theme</button></div></div><div className="panel setting-card"><div className="setting-icon"><ArrowDownToLine size={19}/></div><h2>Export workspace</h2><p>Download investigations, evidence metadata and activity as JSON.</p><button className="secondary-btn" onClick={exportData}>Export data <Download size={14}/></button></div><div className="panel setting-card"><div className="setting-icon"><MessageSquare size={19}/></div><h2>Session workspace</h2><p>Clear this tab's question history and cached analysis results. Database evidence and audit records remain unchanged.</p><button className="secondary-btn" onClick={()=>{setChat([]);setAnalysis({timeline:[],contradictions:[],loading:false,error:''});setNotice('Session analysis cleared; database records unchanged')}}>Clear session analysis</button></div><div className="panel setting-card"><div className="setting-icon"><ShieldCheck size={19}/></div><h2>About this prototype</h2><p>FORENSICQUERY stores investigation and evidence records in an account-scoped Supabase database. Verified files are stored in a private bucket, and supported text formats are indexed for retrieval. Generative AI is disabled by default; optional AI Gateway mode sends only retrieved excerpts to the configured model provider.</p></div></div>}
        <footer className="page-footer"><span>FORENSICQUERY <i>·</i> Evidence first. Clarity always.</span><span><ShieldCheck size={14}/> Use only authorised case material</span></footer>
      </div>
    </main>
    {modal && <Modal title={modal==='case'?(editing?'Edit investigation':'New investigation'):(editing?'Edit evidence record':'Add evidence record')} onClose={()=>{setModal(null);setEditing(null)}}><RecordForm type={modal} initial={editing} cases={store.cases} onCancel={()=>{setModal(null);setEditing(null)}} onSave={modal==='case'?addCase:addEvidence} onFile={file=>setNotice(`Selected ${file.name} (${formatBytes(file.size)})`)}/></Modal>}
    {preview && <div className="modal-backdrop preview-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) { setPreview(null); setPreviewUrl(''); setPreviewText(null) } }}>
      <section className="modal preview-dialog" role="dialog" aria-modal="true" aria-label={'Evidence preview: ' + preview.name} onMouseDown={event => event.stopPropagation()}>
        <div className="modal-top"><div><div className="section-kicker">PRIVATE EVIDENCE PREVIEW</div><h2>{preview.name}</h2><p className="preview-meta">{preview.file?.name || 'Evidence file'} · {preview.id}</p></div><button className="icon-btn" onClick={() => {setPreview(null);setPreviewUrl('');setPreviewText(null)}} aria-label="Close preview"><X size={18}/></button></div>
        <div className="preview-content">{previewBusy ? <p>Opening private preview…</p> : previewUrl && (preview.file?.type === 'application/pdf' || preview.file?.type?.startsWith('text/') || ['application/json','application/xml'].includes(preview.file?.type)) ? <iframe title={preview.name} src={previewUrl} sandbox="allow-same-origin"/> : previewUrl && preview.file?.type?.startsWith('image/') ? <img src={previewUrl} alt={preview.name}/> : previewUrl && preview.file?.type?.startsWith('audio/') ? <audio controls src={previewUrl}/> : previewUrl && preview.file?.type === 'video/mp4' ? <video controls src={previewUrl}/> : preview.file?.extractedText ? <pre>{preview.file.extractedText}</pre> : <p>No inline renderer is available for this file format. You can still inspect its indexed text below or download the original.</p>}</div>
        <section className="preview-extracted">
          <div className="preview-extracted-head"><div><span className="section-kicker">INDEXED TEXT</span><strong>{previewText ? `${previewText.line_count} lines · ${previewText.extraction_method} extraction` : 'On-demand text preview'}</strong></div><button className="secondary-btn" disabled={previewTextBusy} onClick={loadPreviewText}><FileText size={14}/>{previewTextBusy ? 'Loading…' : previewText ? 'Refresh text' : 'View extracted text'}</button></div>
          {previewText && <><pre>{previewText.text}</pre>{previewText.truncated && <small>Preview capped at 50,000 characters. The indexed record retains the full supported extraction.</small>}</>}
        </section>
        <div className="preview-footer"><span>Short-lived private link. Verify every transcription against the original.</span><button className="secondary-btn" onClick={async () => { try { const result = await getEvidenceDownload(preview.id); window.location.assign(result.download_url) } catch (error) { setNotice('Download failed: ' + error.message) } }}><Download size={14}/> Download original</button></div>
      </section>
    </div>}
    {notice && <div className="toast"><Check size={16}/>{notice}</div>}
  </div>
}
function Metric({icon:Icon,label,value}){return <div className="metric-card"><div className="metric-top"><div className="metric-icon"><Icon size={18}/></div><span className="metric-context">WORKSPACE TOTAL</span></div><div className="metric-label">{label}</div><div className="metric-value-row"><strong>{String(value).padStart(2,'0')}</strong></div><div className="metric-foot">Current database records</div></div>}
function PanelHeading({kicker,title,action,onAction}){return <div className="panel-heading"><div><div className="section-kicker">{kicker}</div><h2>{title}</h2></div>{action&&<button className="text-btn" onClick={onAction}>{action} <ArrowUpRight size={15}/></button>}</div>}
function CaseRow({item,onOpen}){return <button className="case-row case-row-button" onClick={onOpen}><div className="case-symbol blue"><FolderOpen size={19}/></div><div className="case-main"><strong>{item.title}</strong><span>{item.id} <i>·</i> {item.type}</span></div><Status value={item.status}/><ArrowUpRight size={15}/></button>}
function Status({value}){const tone=/active|verified|complete/i.test(value)?'green':/review|pending|unverified/i.test(value)?'amber':'blue';return <span className={`status-pill ${tone}`}>{value}</span>}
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
      if(type==='evidence' && selectedFile) {
        if(selectedFile.size > 6 * 1024 * 1024) throw new Error('Files must be 6 MiB or smaller. Resumable uploads are not enabled.')
        if(initial) throw new Error('Create a new evidence record to attach a file. Existing verified objects are immutable.')
      }
      await onSave(type==='case'
        ? {title:form.title.trim(),type:form.type,status:form.status,description:form.description.trim()}
        : {name:form.name.trim(),type:form.type,source:form.source.trim(),description:form.description.trim(),integrity:'Unverified',caseId:form.caseId,uploadFile:selectedFile})
    } catch(err) {
      setError(err.message || 'Could not calculate the file hash.')
    } finally {
      setSaving(false)
    }
  }
  return <form onSubmit={submit}>{type==='case'?<><label>Investigation name<input required maxLength="100" value={form.title} onChange={e=>set('title',e.target.value)} placeholder="e.g. Project Northbridge"/></label><label>Category<select value={form.type} onChange={e=>set('type',e.target.value)}>{['Digital forensics','Document analysis','Timeline analysis','Incident review','Other'].map(v=><option key={v}>{v}</option>)}</select></label><label>Status<select value={form.status} onChange={e=>set('status',e.target.value)}>{['Active','In review','Evidence pending','Closed'].map(v=><option key={v}>{v}</option>)}</select></label><label>Description<textarea value={form.description} onChange={e=>set('description',e.target.value)} rows="3" maxLength="600"/></label></>:<><label>Evidence name<input required maxLength="120" value={form.name} onChange={e=>set('name',e.target.value)} placeholder="e.g. Access log extract"/></label><label>Evidence type<select value={form.type} onChange={e=>set('type',e.target.value)}>{['Document','Image','Log','Audio','Video','Other'].map(v=><option key={v}>{v}</option>)}</select></label><label>Related investigation<select value={form.caseId} onChange={e=>set('caseId',e.target.value)}><option value="">Unlinked</option>{cases.map(c=><option value={c.id} key={c.id}>{c.id} — {c.title}</option>)}</select></label><label>Source / origin<input value={form.source} onChange={e=>set('source',e.target.value)} maxLength="200" placeholder="Describe where this item came from"/></label><div className="field-note"><ShieldCheck size={14}/> Integrity status is assigned by server-side file verification and cannot be manually overridden.</div><label>Description<textarea value={form.description} onChange={e=>set('description',e.target.value)} rows="3" maxLength="600"/></label><label>Upload evidence file<input type="file" accept=".pdf,.json,.zip,.txt,.log,.csv,.md,.xml,.html,.tsv,.docx,.xlsx,.jpg,.jpeg,.png,.webp,.mp3,.wav,.mp4" disabled={Boolean(initial)} onChange={e=>{setSelectedFile(e.target.files?.[0]||null);setError('')}}/><small>Maximum 6 MiB. Server verifies file signatures and calculates SHA-256 after upload. {initial ? 'Create a new record to attach a file.' : selectedFile ? `Selected: ${selectedFile.name} (${formatBytes(selectedFile.size)})` : 'You can also save metadata without a file.'}</small></label></>}<p className="form-error" role="alert">{error}</p><div className="modal-actions"><button type="button" className="secondary-btn" onClick={onCancel}>Cancel</button><button className="primary-btn" type="submit" disabled={saving}>{saving ? 'Saving and verifying…' : <><Check size={15}/> Save record</>}</button></div></form>}
export default App
