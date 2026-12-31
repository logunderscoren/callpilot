import { DateTime } from 'luxon'
import type { Business, Booking, Call, Market, Service } from '../shared/types.js'
import { markets, money } from '../shared/market.js'

const catalog: (Omit<Service, 'price'> & { price: Record<Market, number> })[] = [
  { id: 'ac-repair', name: 'AC repair', price: { us: 480, za: 3500 }, keywords: ['ac', 'a c', 'a/c', 'air conditioning', 'air conditioner', 'not cooling', 'blowing warm air', 'hvac'] },
  { id: 'burst-pipe', name: 'Burst pipe', price: { us: 950, za: 6500 }, keywords: ['burst pipe', 'pipe burst', 'broken pipe', 'flooding', 'water pouring', 'water spraying'] },
  { id: 'teeth-cleaning', name: 'Teeth cleaning', price: { us: 350, za: 2500 }, keywords: ['teeth cleaning', 'dental cleaning', 'cleaning my teeth', 'teeth cleaned', 'dentist', 'hygienist'] },
  { id: 'brake-pads', name: 'Brake pads', price: { us: 420, za: 3200 }, keywords: ['brake', 'brake pad', 'braking', 'squeaking brakes'] },
  { id: 'drain', name: 'Drain cleaning', price: { us: 400, za: 2800 }, keywords: ['drain', 'clog', 'clogged', 'blocked sink', 'backed up'] },
  { id: 'furnace', name: 'Furnace repair', price: { us: 550, za: 3900 }, keywords: ['furnace', 'heating repair', 'heat pump', 'no heat', 'heating system'] },
  { id: 'water-heater', name: 'Water heater repair', price: { us: 650, za: 4500 }, keywords: ['water heater', 'hot water', 'tankless'] },
  { id: 'leak', name: 'Leak repair', price: { us: 360, za: 3000 }, keywords: ['leak', 'leaking', 'dripping', 'plumber', 'plumbing', 'faucet'] },
  { id: 'tune-up', name: 'Auto tune-up', price: { us: 390, za: 2900 }, keywords: ['tune up', 'tune-up', 'car service', 'auto service', 'oil change', 'spark plug'] },
  { id: 'color', name: 'Hair coloring', price: { us: 380, za: 2700 }, keywords: ['hair color', 'coloring', 'colouring', 'highlights', 'balayage', 'root touch up'] },
  { id: 'styling', name: 'Cut and style', price: { us: 350, za: 2500 }, keywords: ['haircut', 'hair cut', 'cut and style', 'salon', 'blowout', 'hair styling'] },
]

// Each request describes the service in the caller's own words.
const requests: [string, string, string][] = [
  ['Olivia Bennett', 'ac-repair', 'Our AC is blowing warm air even with the thermostat at 68.'],
  ['Marcus Reed', 'burst-pipe', 'A pipe burst in the laundry room and water is spreading into the hall.'],
  ['Sofia Martinez', 'water-heater', 'Our hot water runs out halfway through a shower.'],
  ['Ethan Brooks', 'drain', 'My kitchen sink takes ten minutes to drain.'],
  ['Grace Chen', 'teeth-cleaning', 'I’m due for my six-month teeth cleaning.'],
  ['Daniel Kim', 'brake-pads', 'I need new front brake pads for a 2019 Civic.'],
  ['Amelia Davis', 'furnace', 'Our furnace keeps switching off before the house warms up.'],
  ['Theo Walker', 'leak', 'The faucet in the guest bathroom drips all night.'],
  ['Isla Patel', 'color', 'I’d like to get some highlights before a wedding.'],
  ['Lucas Morgan', 'ac-repair', 'There’s a rattling sound when the air conditioner starts up.'],
  ['Ava Foster', 'styling', 'I’m looking for a shoulder-length haircut and a blowout.'],
  ['Noah Rivera', 'tune-up', 'My Corolla is due for a tune-up and new spark plugs.'],
  ['Ella Wright', 'drain', 'The upstairs shower drain keeps backing up.'],
  ['Henry Scott', 'burst-pipe', 'There’s water spraying out of a broken pipe under the sink.'],
  ['Chloe Nguyen', 'teeth-cleaning', 'I’d like a routine dental cleaning before I travel.'],
  ['Leo Carter', 'water-heater', 'The tankless water heater shows an error every morning.'],
  ['Maya Singh', 'ac-repair', 'The upstairs AC runs all day without cooling the bedrooms.'],
  ['Owen Murphy', 'brake-pads', 'The dealership said my rear brake pads need replacing.'],
  ['Nina Ross', 'leak', 'There’s a slow leak behind the washing machine.'],
  ['James Taylor', 'furnace', 'The furnace fan won’t shut off, even at night.'],
  ['Lucy Evans', 'color', 'I’m hoping to touch up my roots before Friday.'],
  ['Eric Nelson', 'drain', 'Both sinks in our main bathroom are draining slowly.'],
  ['Zoe Adams', 'styling', 'I need a trim and a blowout for graduation photos.'],
  ['Caleb Lewis', 'ac-repair', 'The outdoor AC unit is humming but the fan isn’t moving.'],
  ['Mia Harris', 'tune-up', 'I need a tune-up on a pickup that’s been sitting for a year.'],
  ['Isaac Hall', 'water-heater', 'We’ve had no hot water since last night.'],
  ['Natalie Lopez', 'teeth-cleaning', 'I just moved here and need a new hygienist for a cleaning.'],
  ['Sam Wilson', 'burst-pipe', 'A pipe burst in the garage. The floor is flooding.'],
  ['Aria Bailey', 'brake-pads', 'I’d like to replace the front brake pads on my Outback.'],
  ['Finn Anderson', 'leak', 'There’s a small leak at the base of my bathroom faucet.'],
  ['Hannah Park', 'furnace', 'The furnace makes a clicking noise but never starts.'],
  ['Jack Mitchell', 'ac-repair', 'The air conditioner in my rental stopped cooling yesterday.'],
  ['Layla Morris', 'color', 'I’d like to switch from highlights to a darker all-over color.'],
  ['Ben Hughes', 'drain', 'My bathtub drain clogs again a day after I clear it.'],
  ['Sarah Thomas', 'styling', 'I’m looking for a layered cut and style for curly hair.'],
  ['Miles Diaz', 'water-heater', 'Our water heater makes a loud popping sound when it runs.'],
  ['Emily Cooper', 'leak', 'The hose connection outside leaks whenever we use it.'],
  ['David Green', 'tune-up', 'My sedan just hit 90,000 miles and needs a tune-up.'],
  ['Ruby Bell', 'teeth-cleaning', 'I need to get my teeth cleaned before my benefits renew.'],
  ['Ryan Shah', 'ac-repair', 'My air conditioner keeps tripping off in the afternoon.'],
  ['Alice Martin', 'burst-pipe', 'A pipe in the ceiling broke and water is pouring down.'],
  ['Max Parker', 'brake-pads', 'I’m looking to get fresh brake pads for my minivan.'],
  ['Lily Torres', 'drain', 'The laundry room drain backs up during the spin cycle.'],
  ['George Kelly', 'furnace', 'Our furnace blows cold air for most of the cycle.'],
  ['Naomi Brooks', 'color', 'I’d like subtle highlights on dark brown hair.'],
  ['Cole Young', 'water-heater', 'Our water heater is only getting lukewarm.'],
  ['Jasmine Lee', 'leak', 'The pipe under the kitchen sink drips into the cabinet.'],
  ['Patrick James', 'ac-repair', 'Our central air conditioner won’t turn on this morning.'],
]

export function seed(now: number, demo: boolean, market: Market = 'us', name = 'Summit Home Services'): { businesses: Business[]; calls: Call[]; bookings: Booking[] } {
  const business: Business = {
    id: 'summit',
    market, name,
    greeting: `Thanks for calling ${name}. I’m the AI assistant. How can I help?`,
    timezone: markets[market].timezone,
    hours: { open: '08:00', close: '18:00', days: [1, 2, 3, 4, 5, 6] },
    services: catalog.map(s => ({ ...s, price: s.price[market], keywords: [...s.keywords] })),
  }
  const calls: Call[] = []
  const bookings: Booking[] = []
  const result = { businesses: [business], calls, bookings }
  if (!demo) return result

  const occupied = new Set<number>()
  function availableSlot(after: number) {
    let slot = DateTime.fromMillis(after, { zone: business.timezone }).startOf('hour').plus({ hours: 2 })
    while (!business.hours.days.includes(slot.weekday) || slot.hour < 8 || slot.hour >= 18 ||
      (slot.weekday === 4 && slot.hour === 14) || occupied.has(slot.toMillis())) {
      slot = slot.plus({ hours: 1 })
    }
    occupied.add(slot.toMillis())
    return slot
  }

  requests.forEach(([name, serviceId, issue], index) => {
    const service = business.services.find(item => item.id === serviceId)!
    const phone = markets[market].samplePrefix + String(index + 10)
    const ageMinutes = [2, 16, 39, 78][index] ?? (index - 3) * 219 + (index * 53 % 97)
    const end = now - ageMinutes * 60_000
    const status = serviceId === 'burst-pipe' ? 'escalated'
      : index % 7 === 2 ? 'callback' : index % 5 === 4 ? 'completed' : 'booked'
    const lines = [business.greeting, 'Hi, this is ' + name + '. ' + issue]
    let bookedSlot: string | undefined
    const id = 'demo-' + (index + 1)
    if (status === 'escalated') {
      lines.push('I’ve flagged this for urgent review. No one has been dispatched. Is this the best number to reach you?',
        'Yes, please have them call right back.',
        'I’ve marked this urgent. If anyone is in immediate danger, contact local emergency services now.')
    } else if (status === 'callback') {
      lines.push('Would you like to book a visit or speak with someone first?',
        'Could someone call me back? I have a few questions about what’s included.',
        'Of course. Can the team reach you on this number?',
        'Yes, this is my cell.', 'I’ve requested a callback and included your question.')
    } else if (status === 'completed') {
      lines.push('Would you like me to check availability?', 'Just a price for now, please.',
        'The listed price for ' + service.name + ' is ' + money(service.price, market) + '. Would you like a time as well?',
        'Thanks, I’ll call back once I know my schedule.', 'Sounds good. Thanks for calling ' + business.name + '.')
    } else {
      const slot = availableSlot(end)
      bookedSlot = slot.toJSDate().toISOString()
      const time = slot.toFormat("cccc, LLL d 'at' h a")
      lines.push('I can check our calendar. Would the first opening work?',
        index % 2 ? 'Yes, what’s available?' : 'That would be great. How much is it?',
        service.name + ' is ' + money(service.price, market) + '. I have ' + time + '. Should I book that?',
        index % 3 ? 'Yes, please book it.' : 'That works for me. Please confirm it.',
        'You’re booked for ' + time + ', ' + name.split(' ')[0] + '. Thanks for calling ' + business.name + '.')
      bookings.push({ id: 'booking-' + id, callId: id, name, phone, service: service.name,
        slot: bookedSlot, revenue: service.price, source: 'demo' })
    }

    const durations = lines.map(line => Math.round(1000 + line.length * (70 + index % 31)))
    let cursor = end - durations.reduce((sum, ms) => sum + ms, 0)
    calls.push({
      id, source: 'demo', name, phone, service: service.name, status,
      startedAt: new Date(cursor).toISOString(), endedAt: new Date(end).toISOString(),
      urgency: status === 'escalated' ? 'emergency' : 'routine',
      intent: status === 'escalated' ? 'emergency' : status === 'completed' ? 'pricing'
        : status === 'callback' ? 'callback' : 'booking',
      ...(status === 'escalated' && { ownerAlert: { sms: 'stub' as const }, estimatedValue: service.price, issue }),
      revenue: bookedSlot ? service.price : 0,
      ...(bookedSlot && { bookedSlot, proposedSlot: bookedSlot, sms: 'stub' as const }),
      transcript: lines.map((text, i) => {
        const at = new Date(cursor).toISOString()
        cursor += durations[i]
        return i % 2 ? { role: 'caller', text, at } : {
          role: 'assistant', text, at, latencyMs: 268 + (index * 73 + i * 31) % 165,
        }
      }),
    })
  })
  return result
}
