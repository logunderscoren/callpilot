import type { Server } from 'node:http'
import express, { type Express } from 'express'
import twilio from 'twilio'
import { WebSocket, WebSocketServer } from 'ws'
import { Session, type Dependencies } from './session.js'
import { HttpError } from './store.js'

// Use the configured external origin for signatures even behind a TLS terminator.
export function mountVoice(app: Express, server: Server, deps: Dependencies, origin: string, token?: string) {
  const webhookUrl = origin + '/voice'
  const relayUrl = origin.replace(/^https:/, 'wss:') + '/relay'
  const signed = !!(origin && token)
  app.post('/voice', express.urlencoded({extended:false, limit:'32kb'}), (req, res) => {
    if (!signed) throw new HttpError(503, 'Voice is not configured')
    if (req.originalUrl !== '/voice' || !req.is('application/x-www-form-urlencoded') ||
        !twilio.validateRequest(token!, req.get('x-twilio-signature') || '', webhookUrl, req.body || {}) ||
        (deps.accountSid && req.body?.AccountSid !== deps.accountSid)) {
      throw new HttpError(403, 'Invalid Twilio request')
    }
    const response = new twilio.twiml.VoiceResponse()
    response.connect().conversationRelay({
      url: relayUrl, welcomeGreeting: deps.store.business.greeting,
      language: 'en-US', interruptible: 'any', dtmfDetection: true,
    })
    res.type('text/xml').send(response.toString())
  })

  const relay = new WebSocketServer({noServer:true, maxPayload: 32 * 1024})
  server.on('upgrade', (req, socket, head) => {
    const signature = req.headers['x-twilio-signature']
    if (req.url !== '/relay' || !signed || typeof signature !== 'string' ||
        ![relayUrl, origin + '/relay'].some(url => twilio.validateRequest(token!, signature, url, {}))) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    relay.handleUpgrade(req, socket, head, ws => {
      const session = new Session(deps, 'twilio')
      const setupTimeout = setTimeout(() => ws.close(1008, 'Setup timeout'), 10_000)
      ws.on('message', async (data, binary) => {
        if (ws.readyState !== WebSocket.OPEN) return
        try {
          if (binary) throw new HttpError(400, 'Expected text')
          const reply = await session.handle(JSON.parse(data.toString()))
          if (session.id) clearTimeout(setupTimeout)
          if (reply && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(reply))
        } catch {
          ws.close(1008, 'Invalid relay message')
        }
      })
      ws.on('error', () => ws.terminate())
      ws.on('close', code => {
        clearTimeout(setupTimeout)
        void session.end(code !== 1000 && code !== 1001).catch(() => console.error('Could not close call'))
      })
    })
  })
  server.on('close', () => relay.close())
  return { webhookUrl, signed }
}
