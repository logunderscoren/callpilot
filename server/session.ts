import { z } from 'zod'
import type { Call } from '../shared/types.js'
import type { Classification, classifier } from './classifier.js'
import type { smsService } from './sms.js'
import { identify, phoneIn, reply } from './dialogue.js'
import { HttpError, type Workspace } from '../shared/workspace.js'

const frameSchema = z.discriminatedUnion('type', [
  z.object({ type:z.literal('setup'), sessionId:z.string().min(1).max(128), callSid:z.string().min(1).max(128), from:z.string().max(100).optional(), accountSid:z.string().optional() }),
  z.object({ type:z.literal('prompt'), voicePrompt:z.string().max(2000), last:z.boolean().optional() }),
  z.object({ type:z.literal('interrupt'), utteranceUntilInterrupt:z.string().max(4000).optional() }),
  z.object({ type:z.literal('dtmf'), digit:z.string().regex(/^[0-9*#A-D]$/) }),
  z.object({ type:z.literal('error'), description:z.string().max(4000).optional(), code:z.union([z.number(),z.string()]).optional() })
])
export interface Dependencies {
  store: Workspace
  model: ReturnType<typeof classifier>
  sms: Pick<ReturnType<typeof smsService>, 'enabled' | 'send' | 'alertOwner'>
  now: () => number
  accountSid?: string
}
type Token = { type:'text'; token:string; last:true }
export class Session {
  id?: string
  private tail: Promise<unknown> = Promise.resolve()
  private waiting = 0
  private closed = false
  constructor(private deps: Dependencies, private source: 'simulator' | 'twilio') {}

  private enqueue<T>(fn: () => T | Promise<T>) {
    const next = this.tail.then(fn)
    this.tail = next.catch(() => {})
    return next
  }
  handle(data: unknown) {
    if (this.waiting >= 16) throw new HttpError(429, 'Too many pending turns')
    this.waiting++
    return this.enqueue(() => this.dispatch(data)).finally(() => this.waiting--)
  }

  private escalate(call: Call) {
    if (call.ownerAlert || (call.urgency !== 'emergency' && call.status !== 'escalated')) return
    // Network delivery must never hold up a spoken reply.
    void this.deps.sms.alertOwner(call.id, new Date(this.deps.now()).toISOString())
      .catch(() => console.error('Unable to record emergency alert', call.id))
  }

  end(failed = false) {
    return this.enqueue(() => {
      if (this.closed || !this.id) return
      this.closed = true
      const call = this.deps.store.update(this.id, c => {
        c.endedAt = new Date(this.deps.now()).toISOString()
        if (c.status === 'live') c.status = failed ? 'failed' : 'completed'
      })
      this.escalate(call)
    })
  }

  private async dispatch(data: unknown): Promise<Token | undefined> {
    const frame = frameSchema.parse(data)
    const {store, model, now, sms, accountSid} = this.deps
    const at = () => new Date(now()).toISOString()
    if (this.closed) throw new HttpError(409,'Session closed')
    if (frame.type === 'setup') {
      if (this.id) throw new HttpError(409,'Repeated setup')
      if (this.source === 'twilio' && accountSid && frame.accountSid !== accountSid) throw new HttpError(403,'Unexpected Twilio account')
      const phone = phoneIn(frame.from || '') || ''
      store.add({
        id:frame.callSid, startedAt:at(), source:this.source, phone, inboundNumber:phone,
        urgency:'routine', intent:'unknown', status:'live', revenue:0,
        transcript:[{role:'assistant', text:store.business.greeting, at:at()}]
      })
      this.id = frame.callSid
      return // Twilio speaks the welcomeGreeting in TwiML.
    }
    if (!this.id) throw new HttpError(400,'Expected setup before input')
    const id = this.id
    if (frame.type === 'error') {
      store.update(id, c => { c.relayError = (frame.description || String(frame.code || 'Relay error')).slice(0,500) })
      return
    }
    if (frame.type === 'interrupt') {
      store.update(id, c => {
        const last = c.transcript.findLast(t => t.role === 'assistant')
        if (last) {
          last.interrupted = true
          if (frame.utteranceUntilInterrupt != null) last.text = frame.utteranceUntilInterrupt
        }
      })
      return
    }
    const digits: Record<string,string> = {'0':'Request a callback', '1':'Yes', '2':'No', '9':'Emergency'}
    if (frame.type === 'prompt' && frame.last === false) return
    const text = frame.type === 'prompt' ? frame.voicePrompt.trim() : digits[frame.digit] || 'Keypad ' + frame.digit
    if (!text) return
    const started = performance.now()
    if (store.call(id).transcript.length >= 201) throw new HttpError(429, 'Call turn limit reached')
    const current = store.update(id, c => c.transcript.push({role:'caller', text, at:at()}))
    let detected: Classification = identify(text, store.business)
    // Only send ambiguous service requests to a configured model, never confirmations.
    if (detected.intent !== 'emergency' && detected.intent !== 'callback' && !detected.serviceId &&
        !current.service && current.status === 'live' && frame.type === 'prompt') {
      const hint = await model.classify(text, store.business)
      if (hint) detected = {serviceId:hint.serviceId, intent: detected.intent === 'unknown' ? hint.intent : detected.intent}
    }
    let token = ''
    const result = store.update(id, c => {
      token = reply(c, text, detected, store.business, store.bookings, now(), sms.enabled && c.source === 'twilio' && c.phone === c.inboundNumber)
      c.transcript.push({ role:'assistant', text:token, at:at(), latencyMs:Math.max(1,Math.round(performance.now() - started)) })
    })
    this.escalate(result)
    if (!current.bookedSlot && result.bookedSlot && (!sms.enabled || result.source === 'simulator' || result.smsRequested)) {
      void sms.send(id).catch(() => console.error('Unable to submit booking SMS'))
    }
    return {type:'text', token, last:true}
  }
}
