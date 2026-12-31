import { useState } from 'react'
import { ArrowUpRight, Check, Plus, Trash2 } from 'lucide-react'
import type { Booking, Business, Dashboard, Market, Service } from '../shared/types'
import { api, demo, errorText, formatPhone, sourceNames, when } from './lib'
import { markets, money, parsePhone } from '../shared/market'
import { Avatar, CopyButton } from './components'

export function Bookings({ bookings, zone, market, inspect }: {
  bookings: Booking[]; zone: string; market: Market; inspect: (id: string) => void
}) {
  const [search, setSearch] = useState('')
  const query = parsePhone(search) || search.trim().toLowerCase()
  const filtered = bookings.filter(item => [item.name, item.phone, item.service].join(' ').toLowerCase().includes(query))
    .sort((a, b) => Date.parse(a.slot) - Date.parse(b.slot))
  return <section className="panel bookings">
    <div className="panel-head">
      <h2>Confirmed <span className="count">{filtered.length}</span></h2>
      <input type="search" aria-label="Search bookings" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search bookings" />
    </div>
    <div className="table-wrap">
      <table>
        <thead><tr>{['Customer', 'Appointment', 'Service', 'Source', 'Value', 'Call'].map(name => <th key={name}>{name}</th>)}</tr></thead>
        <tbody>
          {filtered.map(item => <tr key={item.id}>
            <td><div className="actions"><Avatar name={item.name} /><div>{item.name}<small>{formatPhone(item.phone)}</small></div></div></td>
            <td>{when(item.slot, zone)}</td>
            <td>{item.service}</td><td>{sourceNames[item.source]}</td>
            <td>{money(item.revenue, market)}</td>
            <td><button className="icon" aria-label={'View call with ' + item.name} onClick={() => inspect(item.callId)}><ArrowUpRight /></button></td>
          </tr>)}
        </tbody>
      </table>
      {!filtered.length && <div className="empty">No matching bookings</div>}
    </div>
  </section>
}

export function Playbook({ business, saved }: { business: Business; saved: (next: Business) => void }) {
  const [draft, setDraft] = useState(business)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState(false)
  const { services, hours, market } = draft
  const { symbol, minPrice, maxPrice } = markets[market]
  function change(patch: Partial<Business>) {
    setDraft({ ...draft, ...patch })
    setError('')
    setSuccess(false)
  }
  function changeService(index: number, patch: Partial<Service>) {
    change({ services: services.map((service, i) => index === i ? { ...service, ...patch } : service) })
  }
  async function save() {
    if (!hours.days.length) return setError('Choose at least one open day.')
    if (hours.close <= hours.open) return setError('Closing time must be after opening time.')
    setBusy(true)
    try {
      const next = await api<Business>('business', {
        ...draft,
        services: services.map(service => ({ ...service, keywords: service.keywords.map(k => k.trim()).filter(Boolean) })),
      }, 'PUT')
      setDraft(next)
      saved(next)
      setSuccess(true)
    } catch (err) { setError(errorText(err)) }
    finally { setBusy(false) }
  }
  return <form className="settings" onSubmit={event => { event.preventDefault(); void save() }}>
    <fieldset disabled={busy} className="panel form-section">
      <h2>Receptionist</h2>
      <label>Business name<input required maxLength={100} value={draft.name} onChange={e => change({ name: e.target.value })} /></label>
      <label>Opening greeting<textarea rows={3} required maxLength={500} value={draft.greeting} onChange={e => change({ greeting: e.target.value })} /></label>
    </fieldset>
    <fieldset disabled={busy} className="panel form-section">
      <h2>Booking hours</h2>
      <label>Time zone<input required maxLength={80} list="zones" value={draft.timezone} onChange={e => change({ timezone: e.target.value })} /></label>
      <datalist id="zones">{Intl.supportedValuesOf('timeZone').map(zone => <option key={zone}>{zone}</option>)}</datalist>
      <div className="actions days">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((day, index) => {
          const on = hours.days.includes(index + 1)
          return <button type="button" key={day} aria-pressed={on} onClick={() => change({ hours: {
            ...hours, days: on ? hours.days.filter(day => day !== index + 1) : [...hours.days, index + 1].sort(),
          } })}>{day}</button>
        })}
      </div>
      <div className="actions">
        {(['open', 'close'] as const).map(field => <label className="grow" key={field}>{field === 'open' ? 'Opens' : 'Closes'}
          <select value={hours[field]} onChange={event => change({ hours: { ...hours, [field]: event.target.value } })}>
            {Array.from({ length: 24 }, (_, i) => String(i + Number(field === 'close')).padStart(2, '0') + ':00')
              .map(time => <option key={time}>{time}</option>)}
          </select>
        </label>)}
      </div>
    </fieldset>
    <fieldset disabled={busy} className="panel form-section wide">
      <div className="split"><h2>Services &amp; pricing</h2>
        <button type="button" disabled={services.length >= 80} onClick={() => change({ services: [
          ...services, { id: 'service-' + Date.now(), name: '', price: minPrice, keywords: [] },
        ] })}><Plus /> Add service</button>
      </div>
      {services.map((service, i) => <div className="service" key={service.id}>
        <label>Service<input required maxLength={80} value={service.name} onChange={event => changeService(i, { name: event.target.value })} /></label>
        <label>Price ({symbol})<input required type="number" min={minPrice} max={maxPrice} value={service.price || ''} onChange={event => changeService(i, { price: +event.target.value })} /></label>
        <label>Keywords<input placeholder="Comma-separated" value={service.keywords.join(',')} onChange={event => changeService(i, { keywords: event.target.value.split(',') })} /></label>
        <button type="button" disabled={services.length === 1} className="icon" aria-label={'Remove ' + service.name} onClick={() => change({ services: services.filter(s => s !== service) })}><Trash2 /></button>
      </div>)}
      <small>Enter whole numbers from {money(minPrice, market)} to {money(maxPrice, market)}. Separate keywords with commas.</small>
    </fieldset>
    <div className="wide save split">
      <div aria-live="polite">{success && <span className="positive"><Check /> Playbook saved</span>}{error && <span className="error">{error}</span>}</div>
      <button disabled={busy} type="submit" className="primary">{busy ? 'Saving…' : 'Save changes'}</button>
    </div>
  </form>
}

export function Setup({ data }: { data: Dashboard }) {
  return <section className="panel form-section setup">
    <h2>Inbound voice</h2>
    {demo && <p className="notice">This preview runs in your browser and resets on reload. Start the CallPilot server to receive calls.</p>}
    <p>In the Twilio console, open your phone number’s voice configuration. For incoming calls, choose Webhook and HTTP POST, paste this URL and save.</p>
    <div className="split url"><code>{data.webhookUrl.startsWith('https://') ? data.webhookUrl : 'https://your-domain.example/voice'}</code>
      {data.webhookUrl.startsWith('https://') && <CopyButton label="Copy URL" text={data.webhookUrl} />}</div>
    <p>Set <code>OPERATOR_TOKEN</code> and point <code>PUBLIC_BASE_URL</code> on the server to your public HTTPS origin. Enable WebSocket forwarding on your reverse proxy.</p>
    <h2>Server configuration</h2>
    <div className="split">Intent classifier<strong>{data.provider}</strong></div>
    <div className="split">Signature verification<strong>{data.twilio.signed ? 'Enabled' : 'Unconfigured'}</strong></div>
    <div className="split">Booking SMS<strong>{data.twilio.sms ? 'Configured' : 'Simulated'}</strong></div>
    <div className="split">Emergency SMS to owner<strong>{data.twilio.ownerSms ? 'Configured' : 'Unconfigured'}</strong></div>
    <div className="split">Emergency webhook<strong>{data.twilio.ownerWebhook ? 'Configured' : 'Unconfigured'}</strong></div>
    <p>For emergency alerts, set <code>OWNER_ALERT_PHONE</code> with Twilio SMS credentials or <code>OWNER_ALERT_WEBHOOK_URL</code> with an HTTPS endpoint.</p>
    <p>Set <code>TWILIO_AUTH_TOKEN</code> for signature verification. For optional SMS, configure <code>TWILIO_ACCOUNT_SID</code> and <code>TWILIO_FROM_NUMBER</code> on the server. Restart after changing the environment.</p>
  </section>
}
