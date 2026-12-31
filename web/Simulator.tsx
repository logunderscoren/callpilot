import { useEffect, useRef, useState } from 'react'
import { Mic, PhoneOff, Send, Square, Volume2, VolumeX } from 'lucide-react'
import type { Business, Call } from '../shared/types'
import { markets } from '../shared/market'
import { OwnerAlert } from './Overview'
import { api, errorText, when } from './lib'
import { Modal, Status, Transcript } from './components'

interface Recognition {
  lang: string
  onresult: (event: { results: { transcript: string }[][] }) => void
  onend: () => void
  onerror: () => void
  start(): void
  stop(): void
  abort(): void
}
const speechWindow = window as Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}
const Recognizer = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition
const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window

const starters = [
  ['Burst pipe emergency', 'A pipe burst and water is flooding my kitchen!'],
  ['Teeth cleaning', 'Can I book a teeth cleaning on Thursday at 2 pm?'],
  ['Brake pad quote', 'How much does a brake pad replacement cost?'],
]

export function Simulator({ business, select, dismiss }: {
  business: Business; select: (id: string) => void; dismiss: () => void
}) {
  const [call, setCall] = useState<Call>()
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [listening, setListening] = useState(false)
  const [audio, setAudio] = useState(false)
  const recognition = useRef<Recognition | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const { locale } = markets[business.market]
  const finished = call && (call.endedAt || call.status !== 'live')
  function silence() {
    if (canSpeak) window.speechSynthesis.cancel()
  }
  function stop() {
    const current = recognition.current
    recognition.current = null
    current?.abort()
    silence()
  }
  useEffect(() => stop, [])
  function say(text: string) {
    if (!canSpeak) return
    silence()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = locale
    utterance.onerror = ({ error }) => {
      if (error !== 'interrupted' && error !== 'canceled') setError('Voice playback unavailable. You can still use text.')
    }
    window.speechSynthesis.speak(utterance)
  }
  async function send(text: string, end = false, close = false) {
    if (busy) return
    stop()
    setListening(false)
    setBusy(true)
    setError('')
    try {
      const result = await api<{ call: Call }>('simulate-call', {
        callId: call?.id, text: text.trim() || undefined, end,
      })
      setCall(result.call)
      select(result.call.id)
      setInput('')
      if (close) return dismiss()
      const latest = result.call.transcript.at(-1)
      if (audio && !end && latest?.role === 'assistant') say(latest.text)
      if (!end) requestAnimationFrame(() => field.current?.focus())
    } catch (err) { setError(errorText(err)) }
    finally { setBusy(false) }
  }
  function close() {
    if (busy) return
    if (call && !call.endedAt) void send('', true, true)
    else dismiss()
  }
  function listen() {
    if (!Recognizer) return
    if (recognition.current) return recognition.current.stop()
    silence()
    setError('')
    const mic = new Recognizer()
    recognition.current = mic
    mic.lang = locale
    mic.onresult = event => {
      if (mic !== recognition.current) return
      const text = event.results[0][0].transcript.trim()
      if (text) { setInput(text); void send(text) }
    }
    mic.onend = () => {
      if (mic === recognition.current) {
        recognition.current = null
        setListening(false)
      }
    }
    mic.onerror = () => {
      if (mic !== recognition.current) return
      mic.onend()
      setError('Microphone unavailable or no speech detected. Try again or type a message.')
    }
    try { mic.start(); setListening(true) } catch { mic.onerror() }
  }
  return <Modal title="Simulate a call" close={close}>
    <div className="sim-info">
      {call ? <Status status={call.status} /> : <strong>Demo calendar</strong>}
      {canSpeak && <button className="subtle" aria-pressed={audio} disabled={busy || listening} onClick={() => {
        if (audio) silence()
        else say(call?.transcript.filter(turn => turn.role === 'assistant').at(-1)?.text || business.greeting)
        setAudio(!audio)
      }}>{audio ? <Volume2 /> : <VolumeX />} Voice {audio ? 'on' : 'off'}</button>}
    </div>
    {call ? <Transcript simulator call={call} /> : <div className="intro">
      <img src="./wave.svg" width="44" height="44" alt="" />
      <h3>{business.name}</h3>
      <p>{business.greeting}</p>
      <div className="actions">
        {starters.map(([label, text]) => <button disabled={busy || listening} key={label} onClick={() => send(text)}>{label}</button>)}
      </div>
      <small>Try a scenario or respond as the caller. Simulated calls appear in your feed.</small>
    </div>}
    {error && <p className="error" role="alert">{error} {call && <button onClick={dismiss}>Dismiss simulator</button>}</p>}
    {call && <OwnerAlert call={call} />}
    {call?.bookedSlot && <p className="notice">Booked for {when(call.bookedSlot, business.timezone)}</p>}
    {!finished && <form className="composer" onSubmit={event => {
      event.preventDefault()
      if (input.trim() && !listening) void send(input)
    }}>
      {call && <div className="actions">
        {call.name && call.proposedSlot && <button type="button" disabled={busy || listening} onClick={() => send('Yes')}>Yes, confirm</button>}
        {call.intent === 'pricing' && !call.proposedSlot && <button type="button" disabled={busy || listening} onClick={() => send('Yes')}>Yes, book a time</button>}
        {!call.name && <button type="button" disabled={busy || listening} onClick={() => send('My name is Alex Morgan')}>I’m Alex Morgan</button>}
      </div>}
      <div className="actions">
        <input ref={field} disabled={busy || listening} value={input} maxLength={2000} aria-label="Caller message"
          onChange={event => setInput(event.target.value)} placeholder={busy ? 'Waiting for CallPilot…' : listening ? 'Listening…' : 'Type as the caller…'} />
        {Recognizer && <button type="button" aria-label={listening ? 'Stop listening' : 'Speak and send'} title="Speak and send" className={listening ? 'danger' : ''} disabled={busy} onClick={listen}>{listening ? <Square /> : <Mic />}</button>}
        <button className="primary" disabled={!input.trim() || busy || listening} aria-label="Send" type="submit"><Send /></button>
      </div>
    </form>}
    {call && <div className="sim-footer">
      <small>Simulator · Demo calendar</small>
      <button disabled={busy} onClick={close} className={finished ? 'primary' : 'danger'}>
        {!finished && <PhoneOff />}{finished ? 'Done' : 'End call'}
      </button>
    </div>}
  </Modal>
}
