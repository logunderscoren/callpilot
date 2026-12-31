import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import test from 'node:test'
import { XMLParser } from 'fast-xml-parser'
import twilio from 'twilio'
import { WebSocket } from 'ws'
import { createApp } from '../server/app.ts'
import { Store } from '../server/store.ts'
import { demoApi, subscribe } from '../web/demo.ts'

const now = Date.parse('2027-01-04T16:30:00Z')
const origin = 'https://calls.example.org'
const token = 'test-operator'
const voice = { OPERATOR_TOKEN: token, PUBLIC_BASE_URL: origin, TWILIO_AUTH_TOKEN: 'test-voice' }

async function launch(t, env = {}) {
  const dir = mkdtempSync('/tmp/callpilot-api-')
  const file = dir + '/db.json'
  const {server, store} = createApp({ DATA_FILE: file, SEED_DEMO: 'false', ...env }, () => now)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    const done = new Promise(resolve => server.close(resolve))
    server.closeAllConnections()
    await done
    rmSync(dir, { recursive: true, force: true })
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const api = (path, data, headers = {}) => fetch(base + '/api/' + path, {
    method: data === undefined ? 'GET' : path === 'business' ? 'PUT' : 'POST',
    body: JSON.stringify(data), headers: { 'Content-Type': 'application/json', ...headers },
  })
  return {base, api, file, store}
}

test('seeded dashboard reconciles revenue, calls, appointments and response times', async t => {
  const {api} = await launch(t, { SEED_DEMO: 'true' })
  const res = await api('dashboard')
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const {calls, bookings, metrics, provider} = await res.json()
  assert.equal(provider, 'deterministic')
  assert.equal(calls.length, 48)
  assert.equal(new Set(bookings.map(b => b.slot)).size, 30)
  assert.deepEqual(metrics, { callsAnswered: 48, bookingsConfirmed: 30, recoveredRevenue: 13190, avgLatencyMs: 350 })
})

test('operator login protects snapshots, streams and changes', async t => {
  const {api} = await launch(t, { OPERATOR_TOKEN: token })
  for (const path of ['dashboard', 'events', 'simulate-call', 'business']) {
    assert.equal((await api(path, ['business', 'simulate-call'].includes(path) ? {} : undefined)).status, 401)
  }
  assert.equal((await api('login', {token:'wrong'})).status, 401)
  const login = await api('login', {token})
  assert.equal(login.status, 204)
  const cookie = login.headers.get('set-cookie')
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /SameSite=Strict/)
  assert.equal((await api('dashboard', undefined, {cookie: cookie.split(';')[0]})).status, 200)
  assert.equal((await api('dashboard', undefined, {authorization:'Bearer ' + token})).status, 200)
})

test('business changes stream immediately, survive restart and reject invalid updates', {timeout: 10000}, async t => {
  const {api, file} = await launch(t)
  const events = await api('events')
  assert.match(events.headers.get('content-type'), /text\/event-stream/)
  const reader = events.body.pipeThrough(new TextDecoderStream()).getReader()
  const read = async () => JSON.parse((await reader.read()).value.slice('data: '.length))
  try {
    const {business} = await read()
    assert.equal((await api('business', {...business, id:'other'})).status, 400)
    assert.equal((await api('business', {...business, timezone:'invalid'})).status, 400)
    business.greeting = 'Welcome to the workshop!'
    assert.equal((await api('business', business)).status, 200)
    assert.deepEqual((await read()).business, business)
    assert.deepEqual(new Store(file, true, now).business, business)
  } finally { await reader.cancel() }
})

test('HTTP simulation persists exactly one booking and recovers an interrupted call', async t => {
  const {api, file, store} = await launch(t)
  const say = async data => (await (await api('simulate-call', data)).json()).call
  assert.equal((await api('simulate-call', {})).status, 400)
  const offer = await say({text: 'My name is Ada Rose, book a teeth cleaning on Thursday at 2pm'})
  assert.equal(offer.proposedSlot, '2027-01-07T22:00:00.000Z')
  const booked = await say({callId: offer.id, text: 'Yes'})
  assert.equal(booked.status, 'booked')
  assert.equal((await api('simulate-call', {callId: offer.id, text: 'Yes'})).status, 404)
  const live = await say({text: 'Hello'})
  store.update(booked.id, c => { c.sms = 'pending' })
  const restored = new Store(file, true, now + 1000)
  assert.equal(restored.call(live.id).status, 'failed')
  assert.equal(restored.call(booked.id).sms, 'unknown')
  assert.equal(restored.bookings.length, 1)
  assert.equal(restored.bookings[0].revenue, 350)
})

test('public URLs require HTTPS and an operator token, unconfigured voice is disabled', async t => {
  assert.throws(() => createApp({PUBLIC_BASE_URL: origin}), /OPERATOR_TOKEN/)
  assert.throws(() => createApp({...voice, PUBLIC_BASE_URL:'http://example.org'}), /HTTPS/)
  const {base} = await launch(t)
  assert.equal((await fetch(base + '/voice', {method:'POST'})).status, 503)
})

test('Twilio webhook returns signed-request TwiML with the configured greeting and relay', async t => {
  const {base, store} = await launch(t, voice)
  const params = { CallSid: 'CA123', From: '+14155550101' }
  const signature = twilio.getExpectedTwilioSignature(voice.TWILIO_AUTH_TOKEN, origin + '/voice', params)
  const post = sig => fetch(base + '/voice', {
    method: 'POST', body: new URLSearchParams(params), headers:{'X-Twilio-Signature': sig},
  })
  assert.equal((await post('')).status, 403)
  const response = await post(signature)
  assert.equal(response.status, 200)
  const xml = new XMLParser({ignoreAttributes:false}).parse(await response.text())
  const relay = xml.Response.Connect.ConversationRelay
  assert.equal(relay['@_url'], 'wss://calls.example.org/relay')
  assert.equal(relay['@_welcomeGreeting'], store.business.greeting)
  assert.equal(relay['@_dtmfDetection'], 'true')
})

test('signed WebSocket relay handles speech, keypad input and hangup', {timeout:10000}, async t => {
  const {base, store} = await launch(t, voice)
  const signature = twilio.getExpectedTwilioSignature(voice.TWILIO_AUTH_TOKEN, origin + '/relay', {})
  const ws = new WebSocket(base.replace('http:', 'ws:') + '/relay', {headers:{'X-Twilio-Signature': signature}})
  try {
    await once(ws, 'open')
    const send = data => ws.send(JSON.stringify(data))
    send({type:'setup', sessionId:'session', callSid:'call', from:'+14155550101'})
    send({type:'prompt', voicePrompt:'My name is Mary Brown, please book AC repair', last:true})
    const [offer] = await once(ws, 'message')
    assert.match(JSON.parse(offer).token, /Should I confirm/)
    send({type:'dtmf', digit:'1'})
    const [result] = await once(ws, 'message')
    assert.match(JSON.parse(result).token, /Confirmed/)
    const ended = new Promise(resolve => {
      store.onChange = () => { if (store.call('call').endedAt) resolve() }
    })
    ws.close(1000)
    await Promise.all([once(ws, 'close'), ended])
    assert.equal(store.bookings[0].source, 'twilio')
    assert.equal(store.call('call').status, 'booked')
    assert.ok(store.call('call').endedAt)
  } finally { ws.terminate() }
})

test('static preview edits the playbook and updates booking metrics without an API', async () => {
  const initial = await demoApi('dashboard')
  let snapshot
  const unsubscribe = subscribe(data => { snapshot = data })
  try {
    await demoApi('business', {...initial.business, greeting: 'Thanks for calling.'})
    const {call} = await demoApi('simulate-call', {text:'My name is Pat Green, book AC repair'})
    assert.equal(call.transcript[0].text, 'Thanks for calling.')
    await demoApi('simulate-call', {callId:call.id, text:'yes'})
    assert.equal(snapshot.metrics.recoveredRevenue, initial.metrics.recoveredRevenue + 480)
    assert.equal(snapshot.calls[0].sms, 'stub')
  } finally { unsubscribe() }
})

test('MARKET=za serves a rand playbook and keeps currency fixed across operator updates', async t => {
  const {api} = await launch(t, {MARKET:'za', OWNER_ALERT_WEBHOOK_URL:'https://example.org/owner'})
  const {business, twilio} = await (await api('dashboard')).json()
  assert.equal(business.market, 'za')
  assert.equal(business.timezone, 'Africa/Johannesburg')
  assert.equal(twilio.ownerWebhook, true)
  assert.equal(twilio.ownerSms, false)
  assert.equal((await api('business', {...business, market:'us'})).status, 400)
  const {call} = await (await api('simulate-call', {text:'My pipe burst!'})).json()
  assert.deepEqual(call.ownerAlert, {sms:'stub'})
  assert.equal(call.estimatedValue, 6500)
  assert.equal(call.phone, '+27825550100')
})
