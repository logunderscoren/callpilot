import type { Call, Business, Booking } from '../shared/types.js'
import { markets, money, parsePhone } from '../shared/market.js'
import { preference, available, slotLabel } from './calendar.js'
import type { Classification } from './classifier.js'

const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim()
export function identify(text: string, business: Business) {
  const words = ' ' + normalize(text) + ' '
  const match = business.services.flatMap(service => [service.name, ...service.keywords].map(keyword => ({
    service, term: normalize(keyword)
  }))).filter(({term}) => term && (words.includes(' ' + term + ' ') || words.includes(' ' + term + 's ')))
    .sort((a,b) => b.term.length - a.term.length)[0]?.service
  const clean = words.replace(/\b(?:not (?:an? )?|no )(?:emergency|urgent)\b/g,'')
  const intent =
    /\b(emergency|urgent|burst pipe|pipe (?:has )?burst|flood(?:ed|ing)?|gas leak|smell gas|on fire|water spraying|severe pain|uncontrolled bleeding)\b/.test(clean) ? 'emergency' :
    /\b(call ?(?:me )?back|speak (?:with|to) (?:a )?(?:person|human|someone|manager)|operator|real person|return my call)\b/.test(words) ? 'callback' :
    /\b(how much|costs?|pricing|prices?|quote|estimate|charge|rate)\b/.test(words) ? 'pricing' :
    /\b(book|booking|schedule|appointment|availability|available|reserve)\b/.test(words) ? 'booking' : 'unknown'
  return { serviceId:match?.id ?? null, intent } satisfies Classification
}

export function phoneIn(s: string) {
  for (const [candidate] of s.matchAll(/(?:\+\s*)?\d[\d\s().-]{7,}\d/g)) {
    const phone = parsePhone(candidate)
    if (phone) return phone
  }
}

function addressIn(text: string) {
  return text.match(/\b(?:at|address(?: is)?|to)\s*:?\s*(\d+[a-z]?\s+[\p{L}\d '.-]{1,70}?\b(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|way|boulevard|blvd|crescent|close|court|ct|place|pl|terrace|circle|parkway))\b/iu)?.[1]
}

function nameIn(text: string, bare: boolean) {
  const leader = /\b(?:my name(?: is|'s)|i am|i'm|this is|under the name|call me|name is)\s+/i
  const parts = text.replaceAll('’',"'").split(leader)
  if (parts.length === 1 && !bare) return
  const name = parts.at(-1)!.trim().split(/[,!?.\d]|\s+(?:and|for|calling|my|i|at|on|with|here|please|from|need|can|book)\b/i)[0].trim()
  if (/^(?:yes|no|ok|okay|confirm|please|sure|book|cancel|tomorrow|today|back|looking|trying|calling|having|not|a|an|the|it|that|can|what|how|i|need|any|thanks|next|actually|hello|hi|help|want|could|would|urgent|emergency|free|morning|afternoon|later|earlier|\w+day)\b/i.test(name)) return
  if (/^\p{L}[\p{L}'-]{0,29}(?: \p{L}[\p{L}'-]{0,29}){0,3}$/u.test(name)) return name
}

const affirmative = /^(?:(?:yes|yep|yeah|sure|ok|okay|correct|confirm|confirmed|sounds good|that works|that works for me|go ahead|book it|please book it|please confirm)(?: (?:and )?(?:please|thanks|thank you|book it|confirm|confirm it|go ahead|text me|send me a text|send a text|that works|that s right|please book it))*)$/
export function wantsText(text: string) {
  return /\b(text me|send me a text|send a text)\b/.test(normalize(text)) && !/\b(no|not|don t)\b/.test(normalize(text))
}

export function reply(call: Call, text: string, classification: Classification, b: Business,
  bookings: Booking[], now: number, smsEnabled: boolean): string {
  const words = normalize(text)
  const yes = affirmative.test(words)
  const service = b.services.find(s => s.id === classification.serviceId)
  const { intent } = classification
  const slot = call.proposedSlot
  if (call.bookedSlot && intent !== 'emergency' && call.urgency !== 'emergency') {
    return 'Your appointment is confirmed for ' + slotLabel(call.bookedSlot, b.timezone) + '. Please contact the office for changes.'
  }
  const name = nameIn(text, !!slot && !call.name && !service && intent === 'unknown' && !yes)
  call.address = addressIn(text) || call.address
  if (!call.bookedSlot) {
    if (name) call.name = name
    call.phone = phoneIn(text) || call.phone
    if (service) call.service = service.name
  }
  if (intent === 'emergency' || call.urgency === 'emergency') {
    call.issue ??= text.slice(0, 240)
    call.estimatedValue ??= service?.price ?? markets[b.market].average
    call.urgency = 'emergency'
    call.intent = 'emergency'
    call.status = 'escalated'
    delete call.proposedSlot
    return 'I’ve flagged this as an emergency for urgent review by the team. No one has been dispatched. If anyone is in immediate danger, contact local emergency services now.' +
      (!call.phone ? ' What number can the team reach you on?' : '')
  }
  if (intent === 'callback' || call.intent === 'callback') {
    call.intent = 'callback'
    delete call.proposedSlot
    if (!call.phone) return 'What phone number should the team call?'
    call.status = 'callback'
    return 'I’ve logged your callback request for the team at the number ending in ' + call.phone.slice(-4) + '.'
  }
  if (/^(cancel|stop|never mind|nevermind|no thanks|no thank you|goodbye)$/.test(words)) {
    delete call.proposedSlot
    call.intent = 'unknown'
    return 'No appointment has been made. Thanks for calling.'
  }
  const selected = b.services.find(s => s.name === call.service)
  if (intent !== 'unknown') call.intent = intent
  if (call.intent === 'pricing' && yes) call.intent = 'booking'
  if (!selected) {
    delete call.proposedSlot
    return 'Which service do you need? We offer ' + b.services.slice(0,3).map(s => s.name).join(', ') + '. You can also ask for a callback.'
  }
  if (call.intent === 'pricing') {
    delete call.proposedSlot
    return selected.name + ' is estimated at ' + money(selected.price, b.market) + '. Would you like me to find an appointment?'
  }
  call.intent = 'booking'
  const pref = preference(text, b.timezone, now, slot)
  if (pref.invalid || pref.start === undefined) {
    delete call.proposedSlot
    return 'I couldn’t use that date or time. Please try a weekday and time, like Thursday at 2 PM.'
  }
  const declined = /^(no|nope|another|later|something else|different time)\b/.test(words)
  const start = declined && !pref.specified && slot ? pref.start + 3600_000 : pref.start
  const offer = available(b, bookings, call.source, now, start)
  if (!offer) {
    delete call.proposedSlot
    return 'I don’t have an opening in that window. Would you like to request a callback?'
  }
  const label = slotLabel(offer, b.timezone)
  const price = selected.price
  const lastPrompt = call.transcript.findLast(t => t.role === 'assistant')
  const priorOffer = call.offeredPrice === price && slot === offer && !lastPrompt?.interrupted
  const previouslyIdentified = !!call.name && !!call.phone && !name && !phoneIn(text)
  if (priorOffer && previouslyIdentified && yes) {
    call.status = 'booked'
    call.bookedSlot = offer
    call.revenue = price
    call.smsRequested = smsEnabled && wantsText(text)
    return 'Confirmed, ' + call.name + '. Your ' + selected.name + ' appointment is booked for ' + label + '. Thank you for calling ' + b.name + '.'
  }
  call.proposedSlot = offer
  call.offeredPrice = price
  const conflict = (pref.exact || (!pref.specified && slot && !declined)) && Date.parse(offer) !== start
  const intro = (conflict ? 'That time is unavailable. ' : '') + 'I have ' + label + ' for ' + selected.name + ', estimated at ' + money(price, b.market) + '. '
  if (!call.name) return intro + 'What name should I use?'
  if (!call.phone) return intro + 'What’s the best phone number to reach you?'
  return intro + 'Should I confirm that for ' + call.name + '?' + (smsEnabled ? ' Say yes to book, or yes and text me for a confirmation message.' : '')
}
