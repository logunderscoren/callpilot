import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, Phone, X } from 'lucide-react'
import type { Call } from '../shared/types'
import { caller, elapsed, outcome } from './lib'

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState('')
  useEffect(() => {
    if (!state) return
    const timer = setTimeout(() => setState(''), 2000)
    return () => clearTimeout(timer)
  }, [state])
  return <button className="subtle copy" type="button" onClick={async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('Copied')
    } catch { setState('Copy unavailable') }
  }}>{state === 'Copied' ? <Check /> : <Copy />}<span aria-live="polite">{state || label}</span></button>
}

export function Avatar({ name }: { name?: string }) {
  const initials = name?.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()
  return <span aria-hidden="true" className={'avatar color-' + (((initials?.charCodeAt(0) || 0) + (initials?.charCodeAt(1) || 0)) % 6)}>
    {initials || <Phone />}
  </span>
}

export function Status({ status }: { status: Call['status'] }) {
  return <span className={'badge ' + status}><i />{outcome[status]}</span>
}

export function Transcript({ call, simulator = false }: { call: Call; simulator?: boolean }) {
  const thread = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = thread.current
    if (el && (simulator || !call.endedAt)) el.scrollTop = el.scrollHeight
  }, [call.transcript.length, simulator, call.endedAt])
  return <div ref={thread} className="thread" role="log" aria-label="Conversation" tabIndex={0}>
    {call.transcript.map((turn, index) => {
      const ai = turn.role === 'assistant'
      return <div className={'message ' + turn.role} key={index}>
        {ai ? <img src="./wave.svg" alt="" /> : <Avatar name={call.name} />}
        <div>
          <div className="message-label">
            <strong>{ai ? 'CallPilot' : simulator ? 'You' : caller(call)}</strong>
            <time>{elapsed(call.startedAt, turn.at)}</time>
            {turn.interrupted && <span>Interrupted</span>}
          </div>
          <p>{turn.text}</p>
        </div>
      </div>
    })}
    {!call.transcript.length && <div className="empty">Waiting for speech…</div>}
  </div>
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  return <dialog ref={ref} onCancel={event => { event.preventDefault(); close() }} aria-label={title}>
    <div className="panel-head">
      <h2>{title}</h2>
      <button type="button" className="icon" onClick={close} aria-label="Close"><X /></button>
    </div>
    {children}
  </dialog>
}
