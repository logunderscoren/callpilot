import { IANAZone } from 'luxon'
import { z } from 'zod'
import { markets } from './market.js'
import type { Booking, Business, Call, Dashboard } from './types.js'

// On a local network over plain HTTP, browsers may only expose getRandomValues.
export function recordId() {
  return crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-')
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

const label = (length: number) => z.string().trim().min(1).max(length).refine(s => !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s))
const hour = z.string().regex(/^(?:[01]\d|2[0-3]):00$/)
const unique = (a: unknown[]) => new Set(a).size === a.length
export const businessSchema = z.object({
  market: z.enum(['us', 'za']).default('us'),
  id: label(80),
  name: label(100),
  greeting: label(500),
  timezone: label(80).refine(IANAZone.isValidZone),
  hours: z.object({
    open: hour, close: z.union([hour, z.literal('24:00')]),
    days: z.array(z.number().int().min(1).max(7)).min(1).max(7).refine(unique)
  }).refine(h => h.open < h.close, 'Closing time must follow opening time'),
  services: z.array(z.object({
    id: label(80), name: label(80), price: z.number().int(),
    keywords: z.array(label(60)).max(40)
  })).min(1).max(80).refine(a => unique(a.map(s => s.id)) && unique(a.map(s => s.name.toLowerCase())), 'Duplicate service')
}).superRefine(({ market, services }, ctx) => {
  const { minPrice, maxPrice } = markets[market]
  services.forEach(({price}, index) => {
    if (price < minPrice || price > maxPrice) ctx.addIssue({
      code: 'custom', path: ['services', index, 'price'], message: `Price must be between ${minPrice} and ${maxPrice}`
    })
  })
})

export type State = { businesses: Business[]; calls: Call[]; bookings: Booking[] }
export const sameCalendar = (a: Call['source'], b: Call['source']) => (a === 'twilio') === (b === 'twilio')

export function metrics({calls, bookings}: Pick<State, 'calls' | 'bookings'>): Dashboard['metrics'] {
  let latency = 0, responses = 0
  for (const call of calls) {
    for (const t of call.transcript) {
      if (t.latencyMs !== undefined) { latency += t.latencyMs; responses++ }
    }
  }
  return {
    callsAnswered: calls.length, bookingsConfirmed: bookings.length,
    recoveredRevenue: bookings.reduce((total, b) => total + b.revenue, 0),
    avgLatencyMs: responses ? Math.round(latency / responses) : 0
  }
}

// All changes go through the same booking checks in the browser and on disk.
export class Workspace {
  onChange = () => {}

  constructor(private state: State, private save: (next: State) => void = () => {}) {}

  get business() { return this.state.businesses[0] }
  get bookings() { return this.state.bookings }
  get calls() { return this.state.calls }
  call(id: string) {
    const c = this.calls.find(c => c.id === id)
    if (!c) throw new HttpError(404, 'Call not found')
    return c
  }
  setBusiness(b: Business) {
    if (b.id !== this.business.id) throw new HttpError(400, 'Cannot change business ID')
    if (b.market !== this.business.market) throw new HttpError(400, 'Use a separate workspace for each currency')
    this.commit({ ...this.state, businesses: [b] })
  }
  add(call: Call) {
    if (this.calls.some(c => c.id === call.id)) throw new HttpError(409, 'Call already exists')
    this.commit({ ...this.state, calls: [call, ...this.calls] })
  }
  update(id: string, change: (draft: Call) => void) {
    const previous = this.call(id)
    const draft = structuredClone(previous)
    change(draft)
    let bookings = this.bookings
    if (draft.bookedSlot && !previous.bookedSlot) {
      const slot = draft.bookedSlot
      if (!draft.name || !draft.service || !draft.phone || !draft.revenue ||
          bookings.some(b => sameCalendar(b.source, draft.source) && Date.parse(b.slot) === Date.parse(slot))) {
        throw new HttpError(409, 'Cannot reserve this appointment')
      }
      bookings = [{
        id: recordId(), callId: id, slot, name: draft.name, phone: draft.phone,
        service: draft.service, revenue: draft.revenue, source: draft.source
      }, ...bookings]
    }
    this.commit({ ...this.state, bookings, calls: this.calls.map(c => c === previous ? draft : c) })
    return draft
  }

  private commit(next: State) {
    this.save(next)
    this.state = next
    this.onChange()
  }
}
