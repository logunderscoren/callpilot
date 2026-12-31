import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import test from 'node:test'
import { available, preference } from '../server/calendar.ts'
import { classifier } from '../server/classifier.ts'
import { Session } from '../server/session.ts'
import { simulator } from '../server/simulator.ts'
import { smsService } from '../server/sms.ts'
import { businessSchema, Store } from '../server/store.ts'

const now = Date.parse('2027-03-13T16:00:00Z') // Saturday at 8am in Los Angeles
const monday = '2027-03-15T15:00:00.000Z' // 8am after daylight saving starts
const order = 'My name is Jo Lee, book AC repair Monday at 8 am'
const accountSid = 'AC' + 'a'.repeat(32)
const twilio = { TWILIO_ACCOUNT_SID: accountSid, TWILIO_AUTH_TOKEN: 'test', TWILIO_FROM_NUMBER: '+14155550101' }
const setup = callSid => ({ type: 'setup', callSid, sessionId: callSid, accountSid, from: '+14155550100' })
const prompt = voicePrompt => ({ type: 'prompt', voicePrompt, last: true })

function fixture(t, env = {}, request = t.mock.fn()) {
  const dir = mkdtempSync('/tmp/callpilot-')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = new Store(dir + '/state.json', false, now)
  const deps = { store, now: () => now, accountSid, sms: smsService(store, env, request), model: classifier(env, request) }
  const start = async (id, from = setup(id).from) => {
    const session = new Session(deps, 'twilio')
    await session.handle({ ...setup(id), from })
    return session
  }
  return { ...deps, start, simulate: simulator(deps), request }
}

test('local hours skip closing time, Sunday, DST gap and occupied slots on the relevant calendar', t => {
  const { business } = fixture(t).store
  const parse = text => preference(text, business.timezone, now)
  for (const text of ['2027-02-29', 'Sunday 2:30 AM', '13 pm', '10:60']) assert.equal(parse(text).invalid, true, text)
  assert.equal(parse('Monday at 8 a.m.').start, Date.parse(monday))
  const start = parse('today 5:30 pm').start
  const busy = [{ source: 'demo', slot: monday }]
  assert.equal(available(business, busy, 'twilio', now, start), monday)
  assert.equal(available(business, busy, 'simulator', now, start), '2027-03-15T16:00:00.000Z')
})

test('business validation rejects invalid hours, zones and conflicting service IDs', t => {
  const b = fixture(t).store.business
  for (const change of [
    { timezone: 'Unknown/City' }, { hours: { ...b.hours, close: b.hours.open } },
    { hours: { ...b.hours, days: [1, 1] } }, { services: [b.services[0], { ...b.services[1], id: b.services[0].id }] }
  ]) assert.equal(businessSchema.safeParse({ ...b, ...change }).success, false)
})

test('simulation quotes, collects a name, reoffers and books once without sending real SMS', async t => {
  const { simulate, request, store } = fixture(t, twilio)
  const { call } = await simulate({ text: 'How much for brake pads?' })
  assert.match(call.transcript.at(-1).text, /\$420/)
  assert.equal(call.proposedSlot, undefined)
  const say = async text => (await simulate({ callId: call.id, text })).call
  const first = await say('Yes')
  assert.ok(first.proposedSlot)
  const next = await say('Later')
  assert.ok(Date.parse(next.proposedSlot) > Date.parse(first.proposedSlot))
  assert.equal((await say('Ana Pérez')).status, 'live')
  const booked = await say('Yes and text me')
  assert.equal(booked.bookedSlot, next.proposedSlot)
  assert.equal(booked.sms, 'stub')
  assert.ok(booked.endedAt)
  assert.equal(request.mock.callCount(), 0)
  await assert.rejects(say('Yes'), { status: 404 })
  assert.equal(store.bookings.length, 1)
  assert.equal(store.bookings[0].revenue, 420)
})

test('simulator rejects malformed input and explicitly ends an unfinished call', async t => {
  const { simulate, store } = fixture(t)
  for (const input of [{ text: ' ' }, { end: true }, { text: order, extra: 1 }, { callId: 'x', text: 'yes', end: true }])
    await assert.rejects(simulate(input), { name: 'ZodError' })
  assert.equal(store.calls.length, 0)
  const { call } = await simulate({ text: order })
  assert.equal((await simulate({ callId: call.id, end: true })).call.status, 'completed')
  assert.equal(store.bookings.length, 0)
})

test('concurrent callers must confirm any replacement slot before it is committed', async t => {
  const { start, store } = fixture(t)
  const sessions = await Promise.all(['a', 'b'].map(id => start(id)))
  await Promise.all(sessions.map(s => s.handle(prompt(order))))
  assert.ok(store.calls.every(c => c.proposedSlot === monday))
  await Promise.all(sessions.map(s => s.handle(prompt('Yes'))))
  assert.equal(store.bookings.length, 1)
  assert.equal(store.bookings[0].slot, monday)
  const remaining = store.calls.find(c => c.status === 'live')
  assert.equal(remaining.proposedSlot, '2027-03-15T16:00:00.000Z')
  await sessions.find(s => s.id === remaining.id).handle(prompt('Yes'))
  assert.equal(store.bookings.length, 2)
  assert.equal(store.call(remaining.id).bookedSlot, remaining.proposedSlot)
})

test('relay validates setup and turns, ignores partial speech, and serializes interruptions before confirmation', async t => {
  const deps = fixture(t)
  const s = new Session(deps, 'twilio')
  await assert.rejects(s.handle(prompt(order)), { status: 400 })
  await assert.rejects(s.handle({ ...setup('a'), accountSid: 'other' }), { status: 403 })
  await s.handle(setup('a'))
  await assert.rejects(s.handle(setup('a')), { status: 409 })
  await assert.rejects(s.handle({ type: 'dtmf', digit: '12' }), { name: 'ZodError' })
  await s.handle({ ...prompt('Emergency'), last: false })
  assert.equal(deps.store.call('a').transcript.length, 1)
  await Promise.all([
    s.handle(prompt(order)),
    s.handle({ type: 'interrupt', utteranceUntilInterrupt: 'I have' }),
    s.handle({ type: 'dtmf', digit: '1' })
  ])
  const call = deps.store.call('a')
  assert.equal(call.transcript[2].text, 'I have')
  assert.equal(call.transcript[2].interrupted, true)
  assert.equal(call.status, 'live')
  await s.handle(prompt('Yes'))
  await s.end()
  assert.equal(deps.store.call('a').bookedSlot, monday)
  await assert.rejects(s.handle(prompt('Yes')), { status: 409 })
})

test('urgent requests override an offer, callbacks collect a reachable number', async t => {
  const { start, store } = fixture(t)
  const urgent = await start('urgent')
  await urgent.handle(prompt(order))
  await urgent.handle(prompt('My pipe burst, how much does it cost?'))
  assert.equal(store.call('urgent').status, 'escalated')
  assert.equal(store.call('urgent').proposedSlot, undefined)
  const callback = await start('callback', 'anonymous')
  await callback.handle({ type: 'dtmf', digit: '0' })
  assert.equal(store.call('callback').status, 'live')
  await callback.handle(prompt('(415) 555-0102'))
  assert.equal(store.call('callback').phone, '+14155550102')
  assert.equal(store.call('callback').status, 'callback')
  assert.equal(store.bookings.length, 0)
})

test('SMS requires explicit consent and matching caller ID', async t => {
  const { start, sms, request, store } = fixture(t, twilio)
  const s = await start('a')
  await s.handle(prompt(order))
  await assert.rejects(sms.send('a'), { status: 409 })
  await s.handle(prompt('Yes'))
  await assert.rejects(sms.send('a'), { status: 409 })
  await s.handle(prompt('Text me'))
  await assert.rejects(sms.send('a'), { status: 409 })
  const other = await start('b')
  await other.handle(prompt(order))
  await other.handle(prompt('Use 415-555-0103'))
  assert.notEqual(store.call('b').phone, store.call('b').inboundNumber)
  // Simulate a stored request for SMS without triggering automatic delivery.
  await other.handle(prompt('Yes'))
  store.update('b', c => { c.smsRequested = true })
  await assert.rejects(sms.send('b'), { status: 409 })
  assert.equal(request.mock.callCount(), 0)
})

for (const status of ['sent', 'failed', 'unknown']) {
  test('SMS result is persisted without retries for ' + status, async t => {
    const request = t.mock.fn(async () => {
      if (status === 'unknown') throw new Error('timeout')
      return new Response(null, { status: status === 'sent' ? 201 : 400 })
    })
    const { start, store, sms } = fixture(t, twilio, request)
    const s = await start('a')
    await s.handle(prompt(order))
    await s.handle(prompt('Yes and text me'))
    assert.equal(store.call('a').sms, status)
    assert.equal(await sms.send('a'), status)
    assert.equal(request.mock.callCount(), 1)
    const [, { body }] = request.mock.calls[0].arguments
    assert.equal(body.get('To'), setup('a').from)
    assert.match(body.get('Body'), /STOP/)
  })
}

test('classifier redacts phone numbers, supplies service hints only and falls back on invalid model output', async t => {
  const request = t.mock.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify({
    intent: 'booking', serviceId: 'ac-repair', price: 1, name: 'Forged'
  }) } }] }))
  const { start, store } = fixture(t, { OPENAI_API_KEY: 'test' }, request)
  const s = await start('a')
  await s.handle(prompt('It blows lukewarm air, 415-555-0100'))
  const call = store.call('a')
  assert.equal(call.service, 'AC repair')
  assert.equal(call.offeredPrice, 480)
  assert.equal(call.name, undefined)
  await s.handle(prompt('Jo Lee'))
  await s.handle(prompt('Yes'))
  assert.equal(store.call('a').revenue, 480)
  assert.equal(request.mock.callCount(), 1)
  assert.equal(JSON.parse(request.mock.calls[0].arguments[1].body).messages.at(-1).content, 'It blows lukewarm air, [phone]')
  const invalid = classifier({ ANTHROPIC_API_KEY: 'test' }, async () => Response.json({ content: [{ text: '{"intent":"confirm"}' }] }))
  assert.equal(await invalid.classify('hello', store.business), undefined)
})

test('an emergency after booking gets flagged without rewriting the reservation', async t => {
  const { start, store } = fixture(t)
  const s = await start('a')
  await s.handle(prompt(order))
  await s.handle(prompt('Yes'))
  await s.handle(prompt('Emergency, a pipe burst'))
  assert.equal(store.call('a').status, 'escalated')
  assert.equal(store.call('a').service, 'AC repair')
  assert.equal(store.bookings[0].slot, monday)
})

test('classification rejects a service outside the playbook and redacts dotted phone numbers', async t => {
  const { store } = fixture(t)
  let sent
  const model = classifier({ ANTHROPIC_API_KEY: 'test' }, async (_, init) => {
    sent = JSON.parse(init.body).messages[0].content
    return Response.json({ content: [{ text: '{"intent":"booking","serviceId":"not-in-catalog"}' }] })
  })
  assert.equal(await model.classify('Please help 415.555.0100', store.business), undefined)
  assert.equal(sent, 'Please help [phone]')
})
