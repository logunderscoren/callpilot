import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import express, { type ErrorRequestHandler, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import { ZodError } from 'zod'
import type { Dashboard } from '../shared/types.js'
import { classifier } from './classifier.js'
import { simulator } from './simulator.js'
import { smsService } from './sms.js'
import { businessSchema, HttpError, metrics, Store } from './store.js'
import { mountVoice } from './voice.js'

function publicOrigin(value?: string) {
  if (!value) return ''
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.origin !== value.replace(/\/$/, '')) {
    throw new Error('PUBLIC_BASE_URL must be an HTTPS origin with no path')
  }
  return url.origin
}

function equal(a: string, b: string) {
  const left = Buffer.from(a), right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export function createApp(env: NodeJS.ProcessEnv = process.env, now = Date.now, request = fetch) {
  const origin = publicOrigin(env.PUBLIC_BASE_URL)
  const operator = env.OPERATOR_TOKEN
  if ((origin || (env.HOST && !['localhost', '127.0.0.1', '::1'].includes(env.HOST))) && !operator) {
    throw new Error('Set OPERATOR_TOKEN before exposing CallPilot outside localhost')
  }
  const market = env.MARKET || undefined
  if (market !== undefined && market !== 'za' && market !== 'us') throw new Error('MARKET must be us or za')
  const store = new Store(env.DATA_FILE || 'data/callpilot.json', env.SEED_DEMO !== 'false', now(), market)
  const model = classifier(env, request)
  const sms = smsService(store, env, request)
  const deps = {store, now, model, sms, accountSid: env.TWILIO_ACCOUNT_SID || undefined}
  const simulate = simulator(deps)
  const app = express()
  if (origin || env.TRUST_PROXY === 'true') app.set('trust proxy', 1)
  const server = createServer(app)
  app.use(helmet({
    contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': origin ? [] : null } },
    strictTransportSecurity: !!origin,
  }))
  const voice = mountVoice(app, server, deps, origin, env.TWILIO_AUTH_TOKEN)

  function dashboard(): Dashboard {
    return {
      business: store.business, calls: store.calls, bookings: store.bookings, metrics: metrics(store),
      webhookUrl: voice.webhookUrl, twilio: {signed: voice.signed, sms: sms.enabled, ownerSms: sms.ownerSms, ownerWebhook: sms.ownerWebhook}, provider: model.provider,
    }
  }

  const api = express.Router()
  app.use('/api', api)
  api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  api.use(express.json({limit: '256kb'}))
  const cookie = 'callpilot_session'
  const session = randomBytes(32).toString('hex')
  api.post('/login', rateLimit({
    windowMs: 60_000, limit: 10, skipSuccessfulRequests: true,
    message: {error: 'Too many sign-in attempts. Please wait a minute.'},
  }), (req, res) => {
    if (!operator || typeof req.body?.token !== 'string' || !equal(req.body.token, operator)) {
      throw new HttpError(401, 'Invalid operator token')
    }
    res.cookie(cookie, session, {httpOnly: true, secure: !!origin, sameSite: 'strict', path: '/api'})
    res.sendStatus(204)
  })
  api.use((req, _res, next) => {
    if (operator && !req.headers.cookie?.split(/;\s*/).some(c => equal(c, cookie + '=' + session)) &&
        !equal(req.get('authorization') || '', 'Bearer ' + operator)) {
      throw new HttpError(401, 'Operator sign-in required')
    }
    next()
  })

  api.get('/dashboard', (_req, res) => res.json(dashboard()))
  const clients = new Set<Response>()
  const event = () => 'data: ' + JSON.stringify(dashboard()) + '\n\n'
  store.onChange = () => {
    if (!clients.size) return
    const message = event()
    for (const res of clients) res.write(message)
  }
  api.get('/events', (_req, res) => {
    res.set({'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no'})
    res.write(event())
    clients.add(res)
    const pulse = setInterval(() => res.write(': keep-alive\n\n'), 20_000)
    res.on('close', () => { clearInterval(pulse); clients.delete(res) })
  })
  api.put('/business', (req, res) => {
    store.setBusiness(businessSchema.parse(req.body))
    res.json(store.business)
  })
  api.post('/simulate-call', rateLimit({
    windowMs: 60_000, limit: 90, message: {error: 'Too many turns. Please wait a minute.'},
  }), async (req, res) => res.json(await simulate(req.body)))
  api.use(() => { throw new HttpError(404, 'Unknown API route') })

  // A build served by a plain static host defaults to the in-browser demo.
  const web = resolve('dist/web')
  app.get(['/', '/index.html'], (_req, res) => {
    const html = readFileSync(resolve(web, 'index.html'), 'utf8')
    res.set('Cache-Control', 'no-store').type('html').send(html.replace('<html ', '<html data-api="true" '))
  })
  app.use(express.static(web, {index: false}))
  const handleError: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err)
    if (err instanceof HttpError) res.status(err.status).json({error: err.message})
    else if (err instanceof ZodError) {
      const issue = err.issues[0]
      res.status(400).json({error: [issue.path.join('.'), issue.message].filter(Boolean).join(' — ')})
    } else if (err.status === 400 || err.status === 413 || err.status === 415) {
      res.status(err.status).json({error: err.status === 413 ? 'Request too large' : 'Invalid request body'})
    } else {
      console.error('CallPilot request failed', err.code || err.name)
      res.status(500).json({error: 'CallPilot could not complete the request'})
    }
  }
  app.use(handleError)
  return {server, store}
}
