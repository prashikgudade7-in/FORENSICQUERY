import { useEffect, useState } from 'react'
import {
  Activity, AlertTriangle, Archive, ArrowDownRight, ArrowUpRight,
  Bell, BookOpen, BriefcaseBusiness, ChevronDown, CircleHelp,
  Clock3, FileSearch, FileText, Fingerprint, FolderOpen, LayoutDashboard,
  LockKeyhole, Menu, Moon, MoreHorizontal, Plus, Search, Settings,
  ShieldCheck, SlidersHorizontal, Sun, UploadCloud, Users, X
} from 'lucide-react'

const navigation = [
  { label: 'Overview', icon: LayoutDashboard },
  { label: 'Investigations', icon: BriefcaseBusiness, badge: '04' },
  { label: 'Evidence vault', icon: Archive },
  { label: 'AI investigation', icon: FileSearch },
  { label: 'Analysis', icon: Activity },
  { label: 'Reports', icon: FileText },
]

const cases = [
  { id: 'FQ-2026-014', title: 'Northbridge Data Incident', type: 'Digital forensics', status: 'In review', updated: '12 min ago', docs: 18, tone: 'blue' },
  { id: 'FQ-2026-013', title: 'Project Meridian', type: 'Document analysis', status: 'Active', updated: '1 hour ago', docs: 32, tone: 'green' },
  { id: 'FQ-2026-011', title: 'Warehouse Access Review', type: 'Timeline analysis', status: 'Evidence pending', updated: 'Yesterday', docs: 9, tone: 'amber' },
]

const activity = [
  { icon: UploadCloud, title: 'Evidence batch uploaded', detail: 'Northbridge Data Incident · 4 files', time: '12 min ago', color: 'blue' },
  { icon: FileSearch, title: 'AI query completed', detail: 'Project Meridian · 6 source excerpts', time: '38 min ago', color: 'violet' },
  { icon: ShieldCheck, title: 'Evidence integrity checked', detail: 'Warehouse Access Review · 9 files', time: 'Yesterday', color: 'green' },
]

function App() {
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('forensicquery-theme')
    return saved || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  })
  const [active, setActive] = useState('Overview')
  const [search, setSearch] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [showCreate, setShowCreate] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('forensicquery-theme', theme)
  }, [theme])

  const filteredCases = cases.filter(c => `${c.id} ${c.title} ${c.type}`.toLowerCase().includes(search.toLowerCase()))

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><Fingerprint size={23} strokeWidth={1.8} /></div>
          <div><div className="brand-name">FORENSIC<span>QUERY</span></div><div className="brand-caption">INVESTIGATION INTELLIGENCE</div></div>
          <button className="icon-btn mobile-close" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        <div className="workspace-switch">
          <div className="workspace-icon">N</div>
          <div className="workspace-copy"><strong>Northstar Lab</strong><span>Workspace</span></div>
          <ChevronDown size={15} className="muted-icon" />
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="nav-list">
          {navigation.map(item => {
            const Icon = item.icon
            return <button key={item.label} className={`nav-item ${active === item.label ? 'active' : ''}`} onClick={() => { setActive(item.label); setMenuOpen(false) }}>
              <Icon size={18} strokeWidth={1.8} /><span>{item.label}</span>{item.badge && <small>{item.badge}</small>}
            </button>
          })}
        </nav>
        <div className="nav-label tools-label">PREFERENCES</div>
        <button className={`nav-item ${active === 'Settings' ? 'active' : ''}`} onClick={() => setActive('Settings')}><Settings size={18} /><span>Settings</span></button>
        <div className="sidebar-bottom">
          <div className="secure-card"><div className="secure-icon"><LockKeyhole size={16} /></div><div><strong>Secure workspace</strong><span>Demo environment · Synthetic data</span></div><span className="secure-dot" /></div>
          <div className="profile-row"><div className="avatar">PG</div><div className="profile-copy"><strong>Investigator</strong><span>Demo account</span></div><MoreHorizontal size={18} className="muted-icon" /></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-btn mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Menu size={20} /></button><div className="breadcrumb">Workspace <span>/</span> <strong>{active}</strong></div></div>
          <div className="topbar-actions">
            <div className="environment-pill"><span /> DEMO ENVIRONMENT</div>
            <button className="icon-btn theme-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
            <button className="icon-btn notification-btn" aria-label="Notifications"><Bell size={18} /><i /></button>
            <div className="top-avatar">PG</div>
          </div>
        </header>

        <div className="page-content">
          <section className="welcome-row">
            <div><div className="eyebrow"><span className="eyebrow-line" /> INVESTIGATION OVERVIEW</div><h1>Good morning, Investigator.</h1><p className="welcome-sub">A clear view of your active cases, evidence, and recent intelligence.</p></div>
            <button className="primary-btn" onClick={() => setShowCreate(true)}><Plus size={17} /> New investigation</button>
          </section>

          <section className="metric-grid">
            <Metric icon={BriefcaseBusiness} label="Active investigations" value="04" change="+1 this week" trend="up" foot="Across all workspaces" />
            <Metric icon={Archive} label="Evidence items" value="128" change="+12 this week" trend="up" foot="Files indexed and tracked" />
            <Metric icon={FileSearch} label="AI queries run" value="36" change="8 today" trend="up" foot="Evidence-linked responses" />
            <Metric icon={AlertTriangle} label="Items for review" value="07" change="2 need attention" trend="down" foot="Human review recommended" />
          </section>

          <section className="content-grid">
            <div className="panel investigations-panel">
              <div className="panel-heading"><div><div className="section-kicker">CASE MANAGEMENT</div><h2>Recent investigations</h2></div><button className="text-btn" onClick={() => setActive('Investigations')}>View all <ArrowUpRight size={15} /></button></div>
              <div className="table-toolbar"><div className="search-box"><Search size={16} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search investigations..." /></div><button className="filter-btn"><SlidersHorizontal size={15} /> Filter</button></div>
              <div className="case-list">
                {filteredCases.map(c => <div className="case-row" key={c.id}><div className={`case-symbol ${c.tone}`}><FolderOpen size={19} /></div><div className="case-main"><strong>{c.title}</strong><span>{c.id} <i>·</i> {c.type}</span></div><div className="case-docs"><FileText size={14} /> {c.docs} files</div><div className={`status-pill ${c.tone}`}>{c.status}</div><div className="case-updated">{c.updated}</div><button className="row-more" aria-label={`More options for ${c.title}`}><MoreHorizontal size={18} /></button></div>)}
                {filteredCases.length === 0 && <div className="empty-state">No investigations match that search.</div>}
              </div>
              <div className="panel-foot"><span>Showing {filteredCases.length} of 4 investigations</span><button onClick={() => setActive('Investigations')}>Open case directory <ArrowUpRight size={14} /></button></div>
            </div>

            <div className="panel assistant-panel">
              <div className="assistant-heading"><div className="assistant-mark"><BookOpen size={19} /></div><div><div className="section-kicker">EVIDENCE-LED AI</div><h2>Investigation assistant</h2></div><span className="online-indicator">READY</span></div>
              <p className="assistant-copy">Ask questions across your case documents. Every answer is grounded in retrieved evidence and linked to its source.</p>
              <div className="prompt-label">TRY ASKING</div>
              <button className="prompt-chip" onClick={() => setActive('AI investigation')}><span>“</span> Find references to the access event <ArrowUpRight size={14} /></button>
              <button className="prompt-chip" onClick={() => setActive('AI investigation')}><span>“</span> Summarise the latest case updates <ArrowUpRight size={14} /></button>
              <div className="assistant-divider" />
              <div className="assistant-note"><ShieldCheck size={16} /><span>Answers include source excerpts and citations. Insufficient evidence is clearly flagged.</span></div>
              <button className="assistant-cta" onClick={() => setActive('AI investigation')}>Open AI investigation <ArrowUpRight size={15} /></button>
            </div>
          </section>

          <section className="panel activity-panel">
            <div className="panel-heading"><div><div className="section-kicker">WORKSPACE PULSE</div><h2>Recent activity</h2></div><button className="icon-btn subtle-btn" aria-label="Activity options"><MoreHorizontal size={18} /></button></div>
            <div className="activity-list">{activity.map((a, i) => { const Icon = a.icon; return <div className="activity-row" key={a.title}><div className={`activity-icon ${a.color}`}><Icon size={17} /></div><div className="activity-copy"><strong>{a.title}</strong><span>{a.detail}</span></div><div className="activity-time"><Clock3 size={13} /> {a.time}</div>{i === 0 && <span className="new-tag">NEW</span>}</div> })}</div>
          </section>
          <footer className="page-footer"><span>FORENSICQUERY <i>·</i> Evidence first. Clarity always.</span><span><ShieldCheck size={14} /> Fictional demo data only</span></footer>
        </div>
      </main>
      {showCreate && <div className="modal-backdrop" onClick={() => setShowCreate(false)}><div className="modal" onClick={e => e.stopPropagation()}><div className="modal-top"><div><div className="section-kicker">CASE MANAGEMENT</div><h2>New investigation</h2></div><button className="icon-btn" onClick={() => setShowCreate(false)} aria-label="Close"><X size={18} /></button></div><p className="modal-copy">The case creation workflow will be connected to the backend in the next build.</p><label>Investigation name<input placeholder="e.g. Project Northbridge" /></label><label>Investigation reference<input placeholder="FQ-2026-015" /></label><div className="modal-actions"><button className="secondary-btn" onClick={() => setShowCreate(false)}>Cancel</button><button className="primary-btn" onClick={() => setShowCreate(false)}>Save draft <ArrowUpRight size={15} /></button></div></div></div>}
    </div>
  )
}

function Metric({ icon: Icon, label, value, change, trend, foot }) {
  return <div className="metric-card"><div className="metric-top"><div className="metric-icon"><Icon size={18} /></div><span className="metric-context">THIS WORKSPACE</span></div><div className="metric-label">{label}</div><div className="metric-value-row"><strong>{value}</strong><span className={`metric-change ${trend}`}><ArrowUpRight size={13} /> {change}</span></div><div className="metric-foot">{foot}</div></div>
}

export default App
