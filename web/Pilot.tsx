import { useState } from 'react'
import { ArrowRight, ArrowUpRight, Mail, TrendingUp } from 'lucide-react'
import type { Business, Market } from '../shared/types'
import { markets, money } from '../shared/market'
import { Modal } from './components'
import { checkout } from './prospect'

const defaultMissed = 3
const weeks = 4

export function MarketSwitcher({ market, demo }: { market: Market; demo: boolean }) {
  return <div role="group" aria-label="Market" className="market-switch">
    {(['us', 'za'] as const).map(code => {
      const url = new URL(location.href)
      url.searchParams.set('market', code)
      const label = code.toUpperCase() + ' (' + markets[code].symbol + ')'
      if (code === market) return <span key={code} aria-current="true">{label}</span>
      const title = demo ? label : 'Open ' + label + ' in a separate browser demo'
      return <a key={code} href={url.href} target={demo ? undefined : '_blank'} rel="noopener"
        title={title} aria-label={title}>{label}</a>
    })}
  </div>
}

export function PilotButton({ open }: { open: () => void }) {
  return <button className="pilot-action" aria-haspopup="dialog" onClick={open}>Start 7-Day Live Pilot <ArrowRight /></button>
}

export function RevenueEstimate({ business, open }: { business: Business; open: () => void }) {
  const { market, name } = business
  const { average } = markets[market]
  return <section className="revenue-estimate" aria-label="Revenue estimate">
    <TrendingUp aria-hidden="true" />
    <div className="grow">
      <h2 title={name}>{name} could recover <strong>{money(defaultMissed * average * weeks, market)}</strong> in {weeks}&nbsp;weeks</h2>
      <small>Estimate assumes {defaultMissed} missed emergency calls a week each become a {money(average, market)} job.</small>
    </div>
    <PilotButton open={open} />
  </section>
}

function enquiry({ name, market }: Business) {
  const subject = '7-day live pilot for ' + name
  const body = `Hi Logan,\r\n\r\nI'd like to start a 7-day CallPilot live pilot for ${name} in the ${market.toUpperCase()} market (${markets[market].currency}). Please send the setup steps.`
  return 'mailto:logan.donnely@gmail.com?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body)
}

export function Pilot({ business, close }: { business: Business; close: () => void }) {
  const { market, name } = business
  const { monthly, setup, average, currency } = markets[market]
  const [missed, setMissed] = useState(String(defaultMissed))
  const [job, setJob] = useState(String(average))
  const total = Number(missed) * Number(job) * weeks
  const valid = missed && job && Number.isSafeInteger(Number(missed)) && Number(missed) >= 0 &&
    Number(job) >= 0 && total <= Number.MAX_SAFE_INTEGER
  return <Modal title="Start 7-Day Live Pilot" close={close}>
    <div className="pilot">
      <div>
        <h3>{name}</h3>
        <p>Go live in 48 hours. CallPilot answers missed calls, books jobs and flags emergencies.</p>
      </div>
      <div className="pilot-price">
        <strong>{money(monthly, market)}/mo</strong> + {money(setup, market)} one-time setup
        <small>{currency} · Cancel anytime</small>
      </div>
      <div className="calculator">
        <h3>How much could those calls be worth?</h3>
        <div className="calculator-fields">
          <label>Missed emergency calls per week
            <input type="number" min="0" step="1" inputMode="numeric" value={missed} onChange={e => setMissed(e.target.value)} />
          </label>
          <label>Average job value ({currency})
            <input type="number" min="0" step="any" inputMode="decimal" value={job} onChange={e => setJob(e.target.value)} />
          </label>
        </div>
        <output aria-live="polite">{valid
          ? <>Estimated monthly recovered revenue <strong>{money(total, market)}</strong></>
          : 'Enter a whole number of calls and a job value, both zero or higher.'}</output>
        <small>Weekly missed calls × average job value × {weeks} weeks. This estimate assumes every call converts to a job and excludes costs. Actual results vary.</small>
      </div>
      <div className="pilot-next">
        {checkout ? <>
          <a className="pilot-action" href={checkout} target="_blank" rel="noopener noreferrer">Continue to checkout <ArrowUpRight /></a>
          <small>Opens {new URL(checkout).hostname} in a new tab</small>
        </> : <>
          <a className="pilot-action" href={enquiry(business)}><Mail /> Request pilot by email</a>
          <small>Opens a draft to logan.donnely@gmail.com</small>
        </>}
      </div>
    </div>
  </Modal>
}
