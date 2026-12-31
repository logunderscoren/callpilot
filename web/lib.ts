import type { Call, Turn } from '../shared/types'

export const outcome = {
  booked: 'Booked', live: 'In progress', callback: 'Callback', escalated: 'Escalated',
  completed: 'Completed', failed: 'Failed',
}
export const sourceNames = {
  demo: 'Demo', simulator: 'Simulator', twilio: 'Twilio',
}
export const money = (value: number) => '$' + value.toLocaleString('en-US')
export const caller = (call: Call) => call.name || formatPhone(call.phone) || 'Unknown caller'
export const service = (call: Call) => call.service || ({
  pricing: 'Pricing inquiry', emergency: 'Emergency', callback: 'Callback request',
  booking: 'Appointment', unknown: 'General inquiry',
})[call.intent]

export function formatPhone(phone: string) {
  return phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '+1 ($1) $2-$3')
}

export function stamp(date: string | number, timeZone: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-US', { timeZone, ...options }).format(new Date(date))
}

export const clock = (date: string | number, zone: string) =>
  stamp(date, zone, { hour: 'numeric', minute: '2-digit' })

export const when = (date: string | number, zone: string) =>
  stamp(date, zone, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export function ago(date: string, now: number, zone: string) {
  const minutes = Math.floor((now - Date.parse(date)) / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return minutes + 'm ago'
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h ago'
  return stamp(date, zone, { month: 'short', day: 'numeric' })
}

export function elapsed(start: string, end: string | number) {
  const total = Math.max(0, Math.round(((typeof end === 'number' ? end : Date.parse(end)) - Date.parse(start)) / 1000))
  return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0')
}

export function avgLatency(turns: Turn[]) {
  const samples = turns.flatMap(turn => turn.latencyMs == null ? [] : [turn.latencyMs])
  return samples.length ? Math.round(samples.reduce((a, b) => a + b, 0) / samples.length) : 0
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

export const demo = document.documentElement.dataset.api ? undefined : import('./demo')

export async function api<T>(url: string, body?: unknown, method = 'POST'): Promise<T> {
  if (demo) return (await demo).demoApi(url, body) as Promise<T>
  const res = await fetch('/api/' + url, body === undefined ? undefined : {
    method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
  })
  if (res.status === 204) return undefined as T
  const result = await res.json().catch(() => null)
  if (!res.ok || !result) throw new ApiError(result?.error || 'Could not reach CallPilot. Please try again.', res.status)
  return result
}

export const errorText = (err: unknown) => err instanceof Error ? err.message : 'Something went wrong. Please try again.'
