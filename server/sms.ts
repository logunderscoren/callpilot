import type { Call, Delivery } from '../shared/types.js'
import { markets, money, parsePhone } from '../shared/market.js'
import { slotLabel } from './calendar.js'
import { HttpError, type Workspace } from '../shared/workspace.js'

export async function simulateOwnerAlert(store: Workspace, id: string) {
  console.info('Simulated emergency owner alert', id)
  store.update(id, c => { c.ownerAlert = { sms: 'stub' } })
}

export function smsService(store: Workspace, env: NodeJS.ProcessEnv, request: typeof fetch) {
  const {TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM_NUMBER: from} = env
  const enabled = !!(sid && token && from)
  if (sid && !/^AC[a-fA-F0-9]{32}$/.test(sid)) throw new Error('Invalid TWILIO_ACCOUNT_SID')
  if (from && !/^\+[1-9]\d{7,14}$/.test(from)) throw new Error('Invalid TWILIO_FROM_NUMBER')
  const owner = parsePhone(env.OWNER_ALERT_PHONE || '')
  if (env.OWNER_ALERT_PHONE && !owner) throw new Error('Invalid OWNER_ALERT_PHONE')
  const webhook = env.OWNER_ALERT_WEBHOOK_URL
  if (webhook && (!URL.canParse(webhook) || new URL(webhook).protocol !== 'https:')) {
    throw new Error('OWNER_ALERT_WEBHOOK_URL must be an HTTPS endpoint')
  }
  const ownerSms = enabled && !!owner

  async function post(url: string, body: BodyInit, headers: Record<string, string>): Promise<Delivery> {
    try {
      const response = await request(url, {
        method: 'POST', signal: AbortSignal.timeout(5000), redirect: 'error', body, headers,
      })
      return response.ok ? 'sent' : 'failed'
    } catch {
      // A timeout can occur after acceptance. Never retry a potentially billable send.
      return 'unknown'
    }
  }

  function text(to: string, message: string) {
    return post('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json',
      new URLSearchParams({To: to, From: from!, Body: message}),
      {authorization: 'Basic ' + Buffer.from(sid + ':' + token).toString('base64')})
  }

  async function send(id: string): Promise<Call['sms']> {
    const call = store.call(id)
    if (!call.bookedSlot) throw new HttpError(409, 'A confirmed booking is required')
    if (call.sms) return call.sms
    const mark = (status: Delivery) => store.update(id, c => { c.sms = status }).sms
    if (!enabled || call.source !== 'twilio') return mark('stub')
    if (!call.smsRequested) throw new HttpError(409, 'Caller did not request a text')
    if (call.phone !== call.inboundNumber) throw new HttpError(409, 'SMS requires matching caller ID')
    const message = store.business.name + ': Your appointment is confirmed for ' +
      slotLabel(call.bookedSlot, store.business.timezone) + '. Reply STOP to opt out.'
    mark('pending')
    return mark(await text(call.phone, message))
  }

  async function alertOwner(id: string, timestamp: string) {
    const call = store.call(id)
    if (call.ownerAlert || (call.urgency !== 'emergency' && call.status !== 'escalated')) return
    if (call.source !== 'twilio' || (!ownerSms && !webhook)) return simulateOwnerAlert(store, id)

    const { name: businessName, market } = store.business
    const payload = {
      event: 'emergency_call', callId: id, businessName, callerName: call.name || null,
      callerPhone: call.phone || null, address: call.address || null,
      issue: call.issue || call.service || 'Emergency', estimatedValue: call.estimatedValue ?? markets[market].average,
      currency: markets[market].currency, timestamp,
    }
    // Reserve both channels synchronously before any I/O, including a racing hangup.
    store.update(id, c => {
      c.ownerAlert = {}
      if (ownerSms) c.ownerAlert.sms = 'pending'
      if (webhook) c.ownerAlert.webhook = 'pending'
    })
    async function record(channel: 'sms' | 'webhook', delivery: Promise<Delivery>) {
      const status = await delivery
      store.update(id, c => { c.ownerAlert![channel] = status })
      if (status !== 'sent') console.warn('Emergency owner alert', id, channel, status)
    }
    const jobs = []
    if (ownerSms) {
      const message = ['EMERGENCY', businessName.slice(0, 32), call.name?.slice(0, 28),
        call.phone || 'No caller ID', call.address?.slice(0, 60), payload.issue.slice(0, 90),
        'Est. ' + money(payload.estimatedValue, market)].filter(Boolean).join(' | ').replace(/\s+/g, ' ')
      jobs.push(record('sms', text(owner!, message)))
    }
    if (webhook) jobs.push(record('webhook', post(webhook, JSON.stringify(payload), {'content-type':'application/json'})))
    await Promise.all(jobs)
  }

  return {enabled, send, alertOwner, ownerSms, ownerWebhook: !!webhook}
}
