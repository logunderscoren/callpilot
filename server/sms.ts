import type { Call } from '../shared/types.js'
import { slotLabel } from './calendar.js'
import { HttpError, type Workspace } from '../shared/workspace.js'

export function smsService(store: Workspace, env: NodeJS.ProcessEnv, request: typeof fetch) {
  const {TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM_NUMBER: from} = env
  const enabled = !!(sid && token && from)
  if (sid && !/^AC[a-fA-F0-9]{32}$/.test(sid)) throw new Error('Invalid TWILIO_ACCOUNT_SID')
  if (from && !/^\+[1-9]\d{7,14}$/.test(from)) throw new Error('Invalid TWILIO_FROM_NUMBER')

  async function send(id: string): Promise<Call['sms']> {
    const call = store.call(id)
    if (!call.bookedSlot) throw new HttpError(409, 'A confirmed booking is required')
    if (call.sms) return call.sms
    const mark = (status: Call['sms']) => store.update(id, c => { c.sms = status }).sms
    if (!enabled || call.source !== 'twilio') return mark('stub')
    if (!call.smsRequested) throw new HttpError(409, 'Caller did not request a text')
    if (call.phone !== call.inboundNumber) throw new HttpError(409, 'SMS requires matching caller ID')
    const message = store.business.name + ': Your appointment is confirmed for ' +
      slotLabel(call.bookedSlot, store.business.timezone) + '. Reply STOP to opt out.'
    mark('pending')
    let result: Call['sms'] = 'unknown'
    try {
      const response = await request('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json', {
        method: 'POST', signal: AbortSignal.timeout(5000),
        headers: {authorization:'Basic ' + Buffer.from(sid + ':' + token).toString('base64')},
        body: new URLSearchParams({To: call.phone, From: from!, Body:message})
      })
      result = response.ok ? 'sent' : 'failed'
    } catch { /* Delivery uncertain. Never retry a potentially billable send automatically. */ }
    return mark(result)
  }
  return {enabled, send}
}
