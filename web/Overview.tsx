import { useState } from 'react'
import { CalendarCheck2, ChevronDown, Clock3, Banknote, ListFilter, PhoneIncoming, Search, X, Zap } from 'lucide-react'
import type { Call, Dashboard, Market } from '../shared/types'
import { ago, avgLatency, caller, elapsed, formatPhone, outcome, service, sourceNames, when } from './lib'
import { money, parsePhone } from '../shared/market'
import { Avatar, CopyButton, Status, Transcript } from './components'

function Sparkline({ values, id }: { values: number[]; id: string }) {
  const min = Math.min(...values)
  const range = Math.max(...values) - min
  const points = values.map((value, index) => [index * 100 / (values.length - 1), range ? 31 - 27 * (value - min) / range : 23])
  const path = points.map(([x, y], i) => {
    const previous = points[i - 1]
    if (!previous) return 'M0 ' + y
    const mid = (previous[0] + x) / 2
    return 'C' + [mid, previous[1], mid, y, x, y].join(' ')
  }).join(' ')
  return <svg className="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id={id} x2="0" y2="1">
        <stop stopColor="currentColor" stopOpacity=".32" /><stop offset="1" stopColor="currentColor" stopOpacity="0" />
      </linearGradient>
    </defs>
    <path d={path + 'L100 40H0Z'} fill={'url(#' + id + ')'} />
    <path d={path} stroke="currentColor" strokeWidth="1.85" vectorEffect="non-scaling-stroke" fill="none" />
  </svg>
}

export function Metrics({ data, calls, all }: { data: Dashboard; calls: Call[]; all: boolean }) {
  function totals(group: Call[]) {
    return {
      callsAnswered: group.length,
      bookingsConfirmed: group.filter(c => c.bookedSlot).length,
      recoveredRevenue: group.reduce((n, c) => n + c.revenue, 0),
      avgLatencyMs: avgLatency(group.flatMap(c => c.transcript)),
    }
  }
  const values = all ? data.metrics : totals(calls)
  const start = Date.parse(calls.at(-1)?.startedAt || '')
  const span = Date.parse(calls[0]?.startedAt || '') - start || 1
  const buckets = Array.from({ length: 14 }, (): Call[] => [])
  calls.forEach(c => buckets[Math.min(13, Math.floor((Date.parse(c.startedAt) - start) * 14 / span))].push(c))
  const samples = buckets.map(totals)
  return <section aria-label="Performance" className="metrics">
    {([
      ['callsAnswered', PhoneIncoming, 'Calls answered', values.callsAnswered.toLocaleString()],
      ['bookingsConfirmed', CalendarCheck2, 'Bookings confirmed', values.bookingsConfirmed.toLocaleString()],
      ['recoveredRevenue', Banknote, 'Revenue recovered', money(values.recoveredRevenue, data.business.market), 'Est.'],
      ['avgLatencyMs', Zap, 'Avg. response latency', values.avgLatencyMs.toLocaleString(), 'ms'],
    ] as const).map(([key, Icon, label, value, unit]) =>
      <article key={key} className={'panel metric ' + key}>
        <div className="metric-label"><span><Icon /></span>{label}</div>
        <div className="metric-body">
          <div>{value}{unit && <small>{unit}</small>}</div>
          <Sparkline id={key} values={samples.map(row => row[key])} />
        </div>
      </article>
    )}
  </section>
}

export function OwnerAlert({ call }: { call: Call }) {
  if (call.urgency !== 'emergency' && call.status !== 'escalated') return null
  const { sms, webhook } = call.ownerAlert || {}
  const state = sms || webhook
  const mixed = sms && webhook && sms !== webhook
  const label = (value: typeof state) => value === 'stub' ? 'simulated' : value || 'unconfigured'
  const text = mixed ? 'Owner alert · SMS ' + label(sms) + ' · Webhook ' + label(webhook)
    : state === 'stub' ? 'Owner alerted · simulated'
    : state === 'sent' ? 'Owner alerted' : 'Owner alert · ' + label(state)
  return <span className="owner-alert" data-state={mixed ? 'mixed' : state}>{text}</span>
}

function Details({ call, market, zone, now, back }: { call: Call; market: Market; zone: string; now: number; back: () => void }) {
  const transcript = call.transcript.map(t => (t.role === 'assistant' ? 'CallPilot' : caller(call)) + ': ' + t.text).join('\n')
  return <section className="panel details" aria-label="Call details">
    <div className="contact">
      <Avatar name={call.name} />
      <div className="grow"><h2>{caller(call)}</h2>{call.name && call.phone && <small>{formatPhone(call.phone)}</small>}</div>
      <Status status={call.status} />
      <button className="icon back" onClick={back} aria-label="Back to feed"><X /></button>
    </div>
    <dl className="metadata">
      <div><dt>Service</dt><dd>{service(call)}</dd></div>
      <div><dt>Received</dt><dd>{when(call.startedAt, zone)}</dd></div>
      <div><dt>Duration</dt><dd><Clock3 />{elapsed(call.startedAt, call.endedAt || now)}</dd></div>
      <div><dt>Source</dt><dd>{sourceNames[call.source]}</dd></div>
    </dl>
    {(call.urgency === 'emergency' || call.status === 'escalated') && <section className="emergency-card" aria-label="Emergency details">
      <div><strong className="urgent">Emergency</strong><OwnerAlert call={call} /></div>
      {call.issue && <p>{call.issue}</p>}
      {call.address && <p>{call.address}</p>}
      {call.estimatedValue != null && <p>Estimated value <strong>{money(call.estimatedValue, market)}</strong></p>}
    </section>}
    <div className="panel-head">
      <h3>Transcript</h3>
      <CopyButton label="Copy" text={transcript} />
    </div>
    <Transcript key={call.id} call={call} />
    {call.bookedSlot && <div className="booked-foot">
      <CalendarCheck2 />
      <div className="grow"><strong>Booking confirmed</strong><small>{when(call.bookedSlot, zone)}{call.sms && ' · SMS ' + (call.sms === 'stub' ? 'simulated' : call.sms)}</small></div>
      <strong>{money(call.revenue, market)}</strong>
    </div>}
  </section>
}

export function Overview({ data, calls, all, now, selected, select }: {
  data: Dashboard; calls: Call[]; all: boolean; now: number; selected?: string; select: (id?: string) => void
}) {
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [status, setStatus] = useState('')
  const zone = data.business.timezone
  const query = parsePhone(search) || search.trim().toLowerCase()
  const visible = calls.filter(c => (!status || status === c.status) && [caller(c), c.phone, service(c)]
    .join(' ').toLowerCase().includes(query))
  const chosen = visible.find(c => c.id === selected)
  const active = chosen || visible[0]
  return <>
    <Metrics data={data} calls={calls} all={all} />
    <div className={'workspace' + (chosen ? ' has-selection' : '')}>
      <section aria-label="Call feed" className="panel feed">
        <div className="panel-head">
          {searchOpen ? <>
            <input autoFocus type="search" placeholder="Name, phone or service" aria-label="Search calls"
              value={search} onChange={event => setSearch(event.target.value)}
              onKeyDown={event => { if (event.key === 'Escape') { setSearch(''); setSearchOpen(false) } }} />
            <button className="icon" aria-label="Close search" onClick={() => { setSearch(''); setSearchOpen(false) }}><X /></button>
          </> : <>
            <h2>Call feed <span className="count">{visible.length}</span></h2>
            <div className="actions">
              <button className="icon" aria-label="Search calls" onClick={() => setSearchOpen(true)}><Search /></button>
              <label className={'select-trigger' + (status ? ' active' : '')}>
                <ListFilter /><span>{status ? outcome[status as Call['status']] : 'Filter'}</span><ChevronDown />
                <select aria-label="Filter by outcome" value={status} onChange={event => setStatus(event.target.value)}>
                  <option value="">All outcomes</option>
                  {Object.entries(outcome).map(([key, value]) => <option value={key} key={key}>{value}</option>)}
                </select>
              </label>
            </div>
          </>}
        </div>
        <div className="feed-list">
          {!visible.length && <div className="empty">No matching calls</div>}
          {visible.map(call => <button className="feed-row" key={call.id}
            aria-pressed={active?.id === call.id} onClick={() => select(call.id)}>
            <Avatar name={call.name} />
            <div className="grow"><strong>{caller(call)}</strong><small>{service(call)}</small></div>
            <div className="row-right"><time>{ago(call.startedAt, now, zone)}</time><Status status={call.status} /></div>
            <OwnerAlert call={call} />
          </button>)}
        </div>
      </section>
      {active ? <Details call={active} market={data.business.market} zone={zone} now={now} back={() => select()} /> :
        <section className="panel details"><div className="empty">Select a call to see its transcript.</div></section>}
    </div>
  </>
}
