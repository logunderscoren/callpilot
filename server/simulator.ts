import { markets } from '../shared/market.js'
import { z } from 'zod'
import { Session, type Dependencies } from './session.js'
import { HttpError, recordId } from '../shared/workspace.js'

const input = z.object({
  callId: z.string().min(1).optional(),
  text: z.string().trim().min(1).max(2000).optional(),
  end: z.boolean().default(false),
}).strict().refine(data => data.end ? !!data.callId && !data.text : !!data.text,
  'Send a caller message or end an existing call')

export function simulator(deps: Dependencies) {
  const active = new Map<string, { session: Session; timer?: ReturnType<typeof setTimeout> }>()
  return async (body: unknown) => {
    const {callId, text, end} = input.parse(body)
    const id = callId || 'sim-' + recordId()
    let current = active.get(id)
    if (!current) {
      if (callId) throw new HttpError(404, 'Simulation has ended or does not exist')
      const session = new Session(deps, 'simulator')
      await session.handle({type:'setup', sessionId:id, callSid:id, from:markets[deps.store.business.market].samplePrefix + '00'})
      current = {session}
      active.set(id, current)
    }
    const {session} = current
    clearTimeout(current.timer)
    current.timer = setTimeout(() => {
      active.delete(id)
      void session.end().catch(() => console.error('Could not expire simulation'))
    }, 15 * 60_000)
    current.timer.unref?.()
    if (text) await session.handle({type:'prompt', voicePrompt:text, last:true})
    if (end || deps.store.call(id).status !== 'live') {
      clearTimeout(current.timer)
      active.delete(id)
      await session.end()
    }
    return {call: deps.store.call(id)}
  }
}
