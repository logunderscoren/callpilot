import { DateTime } from 'luxon'
import type { Booking, Business, Call } from '../shared/types.js'
import { sameCalendar } from '../shared/workspace.js'

const days = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday']
export function slotLabel(slot: string, zone: string) {
  return DateTime.fromISO(slot, {zone}).setLocale('en-US').toFormat("cccc, LLL d 'at' h:mm a ZZZZ")
}

// Dates are interpreted in the shop's zone. A bare weekday means its next occurrence.
export function preference(text: string, zone: string, now: number, previous?: string) {
  const local = DateTime.fromMillis(now, {zone})
  const normalized = text.toLowerCase().replace(/\b([ap])\.m\.?/g, '$1m')
  const iso = normalized.match(/\b\d{4}-\d\d-\d\d\b/)?.[0]
  const weekday = days.findIndex(d => normalized.includes(d)) + 1
  const time = normalized.match(/\b(\d{1,2})(?::(\d\d))?\s*([ap]m)\b|\b(\d{1,2}):(\d\d)\b|\bat (\d{1,2})\b/)
  const period = normalized.match(/\b(morning|afternoon|noon)\b/)?.[0]
  const today = /\btoday\b/.test(normalized)
  const tomorrow = /\btomorrow\b/.test(normalized)
  const specified = !!(iso || weekday || time || today || tomorrow || period)
  const base = previous ? DateTime.fromISO(previous, {zone}) : local
  let day = iso ? DateTime.fromISO(iso, {zone}) : tomorrow ? local.plus({days:1}) : today ? local : base
  if (weekday && !iso) day = local.plus({days: (weekday - local.weekday + 7) % 7})
  let hour = time ? Number(time[1] ?? time[4] ?? time[6]) :
    period ? ({morning:9, afternoon:14, noon:12}[period]!) : 8
  const minute = Number(time?.[2] ?? time?.[5] ?? 0)
  if (!day.isValid || hour > 23 || minute > 59 || (time?.[3] && (hour < 1 || hour > 12))) return { invalid:true }
  if (time?.[3]) hour = hour % 12 + (time[3] === 'pm' ? 12 : 0)
  else if (time?.[6] && hour >= 1 && hour <= 6) hour += 12
  let requested = day.startOf('day').set({hour, minute})
  if (weekday && !iso && requested.toMillis() <= now && (time || period)) requested = requested.plus({weeks:1})
  if (!specified) return { specified: false, start: previous ? Date.parse(previous) : now }
  return { specified, start: requested.toMillis(), exact: !!(time || period === 'noon'), invalid: requested.hour !== hour }
}

export function available(business: Business, bookings: Booking[], source: Call['source'], now: number, start: number) {
  const busy = new Set(bookings.filter(b => sameCalendar(b.source, source)).map(b => Date.parse(b.slot)))
  const {open, close, days} = business.hours
  let date = DateTime.fromMillis(Math.max(start, now + 1), {zone:business.timezone})
  if (date.minute || date.second || date.millisecond) date = date.startOf('hour').plus({hours:1})
  for (let i = 0; i < 24 * 90; i++, date = date.plus({hours:1})) {
    if (days.includes(date.weekday) && date.hour >= parseInt(open) && date.hour < parseInt(close) && !busy.has(date.toMillis())) {
      return date.toJSDate().toISOString()
    }
  }
}
