import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen, Building2, CalendarDays, ChevronDown, ChevronRight, LayoutGrid, Menu,
  PhoneCall, PhoneIncoming, RadioTower, X,
} from 'lucide-react'
import '@fontsource-variable/inter'
import type { Dashboard } from '../shared/types'
import { api, ApiError, demo, errorText, sourceNames, stamp } from './lib'
import { Overview } from './Overview'
import { Bookings, Playbook, Setup } from './Pages'
import { Simulator } from './Simulator'
import { MarketSwitcher, Pilot, PilotButton, RevenueEstimate } from './Pilot'
import './styles.css'
import './pilot.css'

const pages = {
  Overview: LayoutGrid,
  Bookings: CalendarDays,
  Playbook: BookOpen,
  'Twilio setup': RadioTower,
}
type Page = keyof typeof pages
const sources = { all: 'All sources', ...sourceNames }
type Source = keyof typeof sources

function Brand() {
  return <div className="brand"><img src="./wave.svg" alt="" />CallPilot</div>
}

function Login({ retry }: { retry: () => void }) {
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <form className="panel form-section" onSubmit={async event => {
    event.preventDefault()
    setBusy(true)
    try { await api('login', { token }); retry() }
    catch (err) { setError(errorText(err)) }
    finally { setBusy(false) }
  }}>
    <label>Operator token<input type="password" autoComplete="current-password" required autoFocus value={token} onChange={event => setToken(event.target.value)} /></label>
    {error && <span role="alert" className="error">{error}</span>}
    <button type="submit" className="primary" disabled={busy}>Sign in</button>
  </form>
}

function App() {
  const [data, setData] = useState<Dashboard>()
  const [connected, setConnected] = useState(false)
  const [locked, setLocked] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [page, setPage] = useState<Page>('Overview')
  const [nav, setNav] = useState(false)
  const [pilot, setPilot] = useState(false)
  const [sim, setSim] = useState(false)
  const [selected, setSelected] = useState<string>()
  const [source, setSource] = useState<Source>('all')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), data?.calls.some(c => !c.endedAt) ? 1000 : 30000)
    return () => clearInterval(tick)
  }, [data])
  useEffect(() => {
    let active = true
    let stream: EventSource | undefined
    let unsubscribe: (() => void) | undefined
    async function load() {
      try {
        const next = await api<Dashboard>('dashboard')
        if (!active) return
        setData(next)
        setLocked(false)
        setError('')
        if (demo) {
          const { subscribe } = await demo
          if (!active) return
          unsubscribe = subscribe(next => { setData(next); setNow(Date.now()) })
          setConnected(true)
          return
        }
        stream = new EventSource('/api/events')
        stream.onopen = () => setConnected(true)
        stream.onmessage = event => {
          setData(JSON.parse(event.data))
          setNow(Date.now())
        }
        stream.onerror = () => {
          setConnected(false)
          if (stream?.readyState === EventSource.CLOSED) setAttempt(n => n + 1)
        }
      } catch (err) {
        if (!active) return
        if (err instanceof ApiError && err.status === 401) setLocked(true)
        else setError(errorText(err))
      }
    }
    void load()
    return () => { active = false; unsubscribe?.(); stream?.close() }
  }, [attempt])

  function retry() { setAttempt(n => n + 1) }
  if (locked || !data || error) return <main className="loading">
    <Brand />
    {locked ? <Login retry={retry} /> : error ? <><p role="alert">{error}</p><button onClick={retry}>Retry</button></> : <span>Connecting…</span>}
  </main>

  function navigate(target: Page) {
    setPage(target)
    setNav(false)
    if (target === 'Overview') setSelected(undefined)
  }
  function inspect(id: string) {
    setPage('Overview')
    setSource('all')
    setSelected(id)
  }
  const { business } = data
  const startPilot = () => setPilot(true)
  const traffic = page === 'Overview' || page === 'Bookings'
  const calls = data.calls.filter(c => source === 'all' || source === c.source).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  const bookings = data.bookings.filter(b => source === 'all' || source === b.source)
  return <div className="shell">
    <div className="mobile-head"><Brand /><button className="icon" aria-label="Open navigation" onClick={() => setNav(true)}><Menu /></button></div>
    {nav && <button aria-label="Close navigation" className="scrim" onClick={() => setNav(false)} />}
    <aside className={nav ? 'open' : ''}>
      <div className="split"><Brand /><button className="icon close-nav" aria-label="Close navigation" onClick={() => setNav(false)}><X /></button></div>
      <button className="business" onClick={() => navigate('Playbook')} aria-label={'Edit ' + business.name}>
        <Building2 /><span>{business.name}</span><ChevronRight />
      </button>
      <nav aria-label="Workspace">
        <h4>Workspace</h4>
        {(Object.keys(pages) as Page[]).map(name => {
          const Icon = pages[name]
          return <button key={name} onClick={() => navigate(name)} aria-current={page === name ? 'page' : undefined}><Icon />{name}</button>
        })}
      </nav>
      <div className="sidebar-bottom">
        <div className="system">
          <div className="split">AI receptionist <i className={connected ? 'dot' : 'dot off'} /></div>
          <svg viewBox="0 0 160 40" fill="none" aria-hidden="true">
            {Array.from({ length: 41 }, (_, i) => {
              const amp = Math.abs(Math.sin(i * .61) * Math.sin(.3 + i * .18)) * 16 + 1.2
              return <path key={i} d={'M' + (i * 3.9 + 2) + ' ' + (20 - amp) + 'v' + (amp * 2)} stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
            })}
          </svg>
          <small>{demo ? 'Browser demo' : data.provider === 'deterministic' ? 'Built-in rules' : data.provider}</small>
        </div>
        <div className="operator"><span className="avatar">OP</span><div>Operator<small>Workspace admin</small></div></div>
      </div>
    </aside>
    <main className={page === 'Overview' ? 'overview' : ''}>
      <header>
        <div className="page-heading">
          <div className="actions"><h1>{page}</h1>
            <span className={'connection' + (connected ? '' : ' offline')} role="status" title={demo ? 'Browser preview. Reload to reset your changes.' : undefined}><i className={connected ? 'dot' : 'dot off'} />{demo ? 'Demo' : connected ? 'Live' : 'Connecting'}</span>
          </div>
          <p title={business.name}><strong>{business.name}</strong> · {stamp(now, business.timezone, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} · {new Intl.DateTimeFormat('en-US', {
            timeZone: business.timezone, timeZoneName: 'shortGeneric',
          }).formatToParts(now).find(part => part.type === 'timeZoneName')?.value}</p>
        </div>
        <div className="page-controls">
          <MarketSwitcher market={business.market} demo={!!demo} />
          {traffic && <label className="select-trigger">
            <PhoneIncoming /><span>{sources[source]}</span><ChevronDown />
            <select aria-label="Call source" value={source} onChange={event => { setSelected(undefined); setSource(event.target.value as Source) }}>
              {Object.entries(sources).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
            </select>
          </label>}
          <button className="simulate" onClick={() => setSim(true)}><PhoneCall /> Simulate call</button>
          {page === 'Overview' && <PilotButton open={startPilot} />}
        </div>
      </header>
      {page === 'Overview' && <RevenueEstimate business={business} open={startPilot} />}
      {page === 'Overview' && <Overview key={source + String(sim)} data={data} calls={calls} all={source === 'all'} now={now} selected={selected} select={setSelected} />}
      {page === 'Bookings' && <Bookings market={business.market} bookings={bookings} zone={business.timezone} inspect={inspect} />}
      {page === 'Playbook' && <Playbook business={business} saved={business => setData(old => old && { ...old, business })} />}
      {page === 'Twilio setup' && <Setup data={data} />}
    </main>
    {pilot && <Pilot business={business} close={() => setPilot(false)} />}
    {sim && <Simulator business={business} select={inspect} dismiss={() => { setSim(false); if (!connected) retry() }} />}
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
