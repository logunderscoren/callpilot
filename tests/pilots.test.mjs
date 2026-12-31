import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { classifier } from '../server/classifier.ts'
import { phoneIn } from '../server/dialogue.ts'
import { seed } from '../server/seed.ts'
import { Session } from '../server/session.ts'
import { simulator } from '../server/simulator.ts'
import { smsService } from '../server/sms.ts'
import { Store } from '../server/store.ts'
import { formatPhone, markets, money, parsePhone } from '../shared/market.ts'
import { businessSchema, Workspace } from '../shared/workspace.ts'
import { prospectSettings } from '../web/prospect.ts'

const timestamp = '2027-01-05T10:00:00.000Z'
const now = () => Date.parse(timestamp)
const webhook = 'https://example.org/dispatch'
const owner = {
  TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32), TWILIO_AUTH_TOKEN: 'mock',
  TWILIO_FROM_NUMBER: '+14155550101', OWNER_ALERT_PHONE: '083 555 0123', OWNER_ALERT_WEBHOOK_URL: webhook,
}
const prompt = voicePrompt => ({ type: 'prompt', voicePrompt, last: true })
const emergency = 'My name is Sam Green, a pipe burst at 12 Long Street.'

function pilot(env, request, market = 'za') {
  const store = new Workspace(seed(now(), false, market, 'Acme Plumbing'))
  const sms = smsService(store, env, request)
  const deps = { store, sms, model: classifier({}, request), now }
  return {
    ...deps, simulate: simulator(deps),
    async start(from = '082 555 0100') {
      const session = new Session(deps, 'twilio')
      await session.handle({ type:'setup', sessionId:'relay', callSid:'CA1', from })
      return session
    },
  }
}

test('ZA mobile and landline numbers normalize from local and international speech', () => {
  for (const input of ['082 123 4567', '0821234567', '+27 82 123 4567', '+27821234567', '082-123-4567']) {
    assert.equal(phoneIn('Call me on ' + input + ', please.'), '+27821234567')
    assert.equal(formatPhone(input), '+27 82 123 4567')
  }
  assert.equal(phoneIn('(021) 555 0101'), '+27215550101')
  for (const invalid of ['082 123 456', '+27 082 123 4567', '+27 82 123 456', '+1 415 555 01000', '0000000000']) {
    assert.equal(parsePhone(invalid), undefined)
    assert.equal(phoneIn(invalid), undefined)
  }
})

test('US ten-digit numbers stay in the US market', () => {
  for (const input of ['(415) 555-0101', '+1 415 555 0101', '4155550101']) {
    assert.equal(phoneIn(input), '+14155550101')
    assert.equal(formatPhone(input), '+1 (415) 555-0101')
  }
})

test('market-specific seeded quotes, sample phones, prices and personalizations stay consistent', () => {
  for (const [market, low, high, prefix, monthly, setup] of [
    ['us', 350, 950, '+1', '$199', '$299'], ['za', 2500, 6500, '+27', 'R2,990', 'R3,500'],
  ]) {
    const {businesses: [business], calls, bookings} = seed(now(), true, market, 'Acme Plumbing')
    assert.ok(businessSchema.safeParse(business).success)
    assert.ok(business.services.every(s => s.price >= low && s.price <= high))
    assert.ok(calls.every(c => c.phone.startsWith(prefix) && parsePhone(c.phone) === c.phone))
    assert.ok(calls.every(c => c.transcript[0].text.includes('Acme Plumbing')))
    assert.ok(calls.filter(c => c.urgency === 'emergency').every(c => c.ownerAlert.sms === 'stub' && !c.revenue))
    for (const b of bookings) {
      const call = calls.find(c => c.id === b.callId)
      assert.ok(call.transcript.some(t => t.text.includes(money(b.revenue, market))))
    }
    assert.equal(money(markets[market].monthly, market), monthly)
    assert.equal(money(markets[market].setup, market), setup)
  }
})

test('ZA simulator quotes, confirms and records rand values without outbound requests', async t => {
  const request = t.mock.fn()
  const {simulate, store} = pilot(owner, request)
  const {call} = await simulate({text:'How much for AC repair?'})
  assert.equal(call.phone, '+27825550100')
  assert.match(call.transcript.at(-1).text, /R3,500/)
  const offer = await simulate({callId:call.id, text:'My name is Mia Lee, book AC repair'})
  assert.match(offer.call.transcript.at(-1).text, /R3,500/)
  await simulate({callId:call.id, text:'Yes'})
  assert.equal(store.bookings[0].revenue, 3500)
  assert.equal(request.mock.callCount(), 0)
})

test('prospects default to US, decode business names and only allow HTTPS checkout destinations', () => {
  assert.deepEqual(prospectSettings('?market=za&business=Acme+Plumbing&checkout=https%3A%2F%2Fexample.org%2Fpay%3Fa%3D1%26b%3D2'), {
    market:'za', business:'Acme Plumbing', checkout:'https://example.org/pay?a=1&b=2', preview:true,
  })
  assert.equal(prospectSettings('').preview, false)
  assert.equal(prospectSettings('?market=ca').market, 'us')
  for (const input of ['javascript:alert(1)', '//example.org', 'http://example.org', 'https://user:pass@example.org']) {
    assert.equal(prospectSettings('?checkout=' + encodeURIComponent(input)).checkout, undefined)
  }
})

test('emergency posts once to Twilio and the owner webhook, despite repeated turns and hangup', async t => {
  const request = t.mock.fn(async () => new Response(null, {status:201}))
  const {start, store} = pilot(owner, request)
  const session = await start()
  await session.handle(prompt(emergency))
  await session.handle(prompt('Still flooding!'))
  await session.end()
  assert.deepEqual(store.call('CA1').ownerAlert, {sms:'sent', webhook:'sent'})
  assert.equal(request.mock.callCount(), 2)
  const [[smsUrl, sms], [url, post]] = request.mock.calls.map(c => c.arguments)
  assert.equal(smsUrl, 'https://api.twilio.com/2010-04-01/Accounts/' + owner.TWILIO_ACCOUNT_SID + '/Messages.json')
  assert.equal(sms.body.get('To'), '+27835550123')
  assert.equal(sms.body.get('From'), owner.TWILIO_FROM_NUMBER)
  assert.match(sms.body.get('Body'), /EMERGENCY.*Acme Plumbing.*Sam Green.*\+27825550100.*12 Long Street.*R6,500/)
  assert.equal(url, webhook)
  assert.equal(post.method, 'POST')
  assert.equal(post.headers['content-type'], 'application/json')
  assert.ok(post.signal instanceof AbortSignal)
  assert.deepEqual(JSON.parse(post.body), {
    event:'emergency_call', callId:'CA1', businessName:'Acme Plumbing', callerName:'Sam Green',
    callerPhone:'+27825550100', address:'12 Long Street', issue:emergency,
    estimatedValue:6500, currency:'ZAR', timestamp,
  })
  assert.equal(store.bookings.length, 0)
})

test('a slow webhook cannot delay the relay or trigger a second escalation', {timeout:2000}, async t => {
  let resolve
  const request = t.mock.fn(() => new Promise(done => { resolve = done }))
  const {start, store} = pilot({OWNER_ALERT_WEBHOOK_URL:webhook}, request, 'us')
  const session = await start('anonymous')
  const reply = await session.handle({type:'dtmf', digit:'9'})
  assert.match(reply.token, /No one has been dispatched/)
  await session.end()
  assert.equal(request.mock.callCount(), 1)
  const body = JSON.parse(request.mock.calls[0].arguments[1].body)
  assert.equal(body.currency, 'USD')
  assert.equal(body.callerPhone, null)
  assert.equal(body.address, null)
  assert.deepEqual(store.call('CA1').ownerAlert, {webhook:'pending'})
  resolve(new Response(null, {status:503}))
  await new Promise(done => setImmediate(done))
  assert.deepEqual(store.call('CA1').ownerAlert, {webhook:'failed'})
})

test('owner SMS succeeds independently when the webhook times out', async t => {
  const request = t.mock.fn(async url => {
    if (url === webhook) throw new DOMException('timeout', 'TimeoutError')
    return new Response(null, {status:201})
  })
  const {start, store} = pilot(owner, request)
  const session = await start()
  await session.handle(prompt(emergency))
  await session.end()
  assert.deepEqual(store.call('CA1').ownerAlert, {sms:'sent', webhook:'unknown'})
  assert.equal(store.call('CA1').status, 'escalated')
})

test('dry runs and configured simulations record alerts locally, ordinary calls never alert', async t => {
  const request = t.mock.fn()
  const {simulate} = pilot(owner, request)
  const {call} = await simulate({text:emergency})
  assert.deepEqual(call.ownerAlert, {sms:'stub'})
  const dry = pilot({}, request)
  await (await dry.start()).handle(prompt(emergency))
  assert.deepEqual(dry.store.call('CA1').ownerAlert, {sms:'stub'})
  const regular = pilot(owner, request)
  const session = await regular.start()
  await session.handle(prompt('Please call me back'))
  await session.end()
  assert.equal(regular.store.call('CA1').ownerAlert, undefined)
  assert.equal(request.mock.callCount(), 0)
})

test('an escalation first seen on hangup sends once and a restart preserves uncertain outcomes', async t => {
  const dir = mkdtempSync('/tmp/callpilot-owner-')
  t.after(() => rmSync(dir, {recursive:true, force:true}))
  const path = dir + '/workspace.json'
  const store = new Store(path, false, now(), 'za')
  const request = t.mock.fn(async () => new Response(null, {status:400}))
  const sms = smsService(store, {...owner, OWNER_ALERT_WEBHOOK_URL:''}, request)
  const session = new Session({store, now, sms, model:classifier({}, request)}, 'twilio')
  await session.handle({type:'setup', sessionId:'s', callSid:'a'})
  store.update('a', c => { c.status = 'escalated' })
  await session.end()
  await session.end()
  assert.equal(request.mock.callCount(), 1)
  assert.deepEqual(store.call('a').ownerAlert, {sms:'failed'})
  store.update('a', c => { c.ownerAlert = {sms:'pending', webhook:'pending'} })
  const restored = new Store(path, false, now())
  assert.deepEqual(restored.call('a').ownerAlert, {sms:'unknown', webhook:'unknown'})
  assert.throws(() => new Store(path, false, now(), 'us'), /MARKET/)
})

test('an emergency after booking alerts the owner without changing the booking or resending its text', async t => {
  const request = t.mock.fn(async () => new Response(null, {status:201}))
  const {start, store} = pilot({...owner, OWNER_ALERT_WEBHOOK_URL:''}, request)
  const session = await start()
  await session.handle(prompt('My name is Jo Lee, book AC repair'))
  await session.handle(prompt('Yes and text me'))
  await session.handle(prompt('Emergency, my pipe burst at 10 Main Road'))
  await session.end()
  assert.equal(store.bookings[0].revenue, 3500)
  const call = store.call('CA1')
  assert.equal(call.service, 'AC repair')
  assert.equal(call.estimatedValue, 6500)
  assert.equal(call.sms, 'sent')
  assert.deepEqual(call.ownerAlert, {sms:'sent'})
  assert.deepEqual(request.mock.calls.map(c => c.arguments[1].body.get('To')), ['+27825550100', '+27835550123'])
})
