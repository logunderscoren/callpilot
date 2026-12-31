import { ZodError } from 'zod'
import type { Dashboard } from '../shared/types'
import { businessSchema, metrics, Workspace } from '../shared/workspace'
import { business, market } from './prospect'
import { simulateOwnerAlert } from '../server/sms'
import { seed } from '../server/seed'
import { simulator } from '../server/simulator'

// Deliberately tab-local. Reloading the preview resets the sample business.
const store = new Workspace(seed(Date.now(), true, market, business))
const simulate = simulator({
  store, now: Date.now,
  model: { provider: 'deterministic', classify: async () => undefined },
  sms: {
    enabled: false, send: async id => store.update(id, c => { c.sms = 'stub' }).sms,
    alertOwner: id => simulateOwnerAlert(store, id),
  },
})

function dashboard(): Dashboard {
  return {
    business: store.business, calls: store.calls, bookings: store.bookings, metrics: metrics(store),
    webhookUrl: '', twilio: { signed: false, sms: false, ownerSms: false, ownerWebhook: false }, provider: 'deterministic',
  }
}

export function subscribe(update: (next: Dashboard) => void) {
  store.onChange = () => update(dashboard())
  return () => { store.onChange = () => {} }
}

export async function demoApi(url: string, body?: unknown) {
  switch (url) {
    case 'dashboard': return dashboard()
    case 'simulate-call': return simulate(body)
    case 'business':
      try { store.setBusiness(businessSchema.parse(body)) }
      catch (err) {
        if (err instanceof ZodError) {
          const issue = err.issues[0]
          throw new Error([issue.path.join('.'), issue.message].filter(Boolean).join(' — '))
        }
        throw err
      }
      return store.business
    default: throw new Error('This action requires the CallPilot server.')
  }
}
