export interface Service {
  id: string
  name: string
  price: number
  keywords: string[]
}
export type Market = 'us' | 'za'
export type Delivery = 'stub' | 'sent' | 'failed' | 'pending' | 'unknown'
export interface Business {
  market: Market
  id: string
  name: string
  greeting: string
  timezone: string
  hours: { open: string; close: string; days: number[] } // HH:00, Monday 1 through Sunday 7
  services: Service[]
}
export interface Turn {
  role: 'assistant' | 'caller'
  text: string
  at: string
  latencyMs?: number
  interrupted?: boolean
}
export interface Call {
  id: string
  source: 'demo' | 'simulator' | 'twilio'
  startedAt: string
  inboundNumber?: string
  endedAt?: string
  name?: string
  phone: string
  service?: string
  urgency: 'routine' | 'emergency'
  intent: 'unknown' | 'booking' | 'emergency' | 'pricing' | 'callback'
  status: 'live' | 'booked' | 'escalated' | 'callback' | 'completed' | 'failed'
  transcript: Turn[]
  proposedSlot?: string
  offeredPrice?: number
  relayError?: string
  bookedSlot?: string
  revenue: number
  smsRequested?: boolean
  sms?: Delivery
  ownerAlert?: { sms?: Delivery; webhook?: Delivery }
  estimatedValue?: number
  issue?: string
  address?: string
}
export interface Booking {
  id: string
  callId: string
  name: string
  phone: string
  service: string
  slot: string
  revenue: number
  source: Call['source']
}
export interface Dashboard {
  business: Business
  calls: Call[]
  bookings: Booking[]
  metrics: { callsAnswered: number; bookingsConfirmed: number; recoveredRevenue: number; avgLatencyMs: number }
  webhookUrl: string
  twilio: { signed: boolean; sms: boolean; ownerSms: boolean; ownerWebhook: boolean }
  provider: string
}
