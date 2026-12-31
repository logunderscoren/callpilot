import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { businessSchema, Workspace, type State } from '../shared/workspace.js'
import type { Market } from '../shared/types.js'
import { seed } from './seed.js'

export { businessSchema, HttpError, metrics, sameCalendar } from '../shared/workspace.js'

// One writer per data file. No await is allowed between availability check and rename.
export class Store extends Workspace {
  constructor(file: string, demo: boolean, now: number, market?: Market) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    const fresh = !existsSync(file)
    const state: State = fresh ? seed(now, demo, market) : JSON.parse(readFileSync(file, 'utf8'))
    const save = (next: State) => {
      const temp = file + '.tmp'
      writeFileSync(temp, JSON.stringify(next), { mode: 0o600, flush: true })
      renameSync(temp, file)
    }
    super(state, save)
    // Older workspaces predate market selection and contain USD prices.
    state.businesses[0] = businessSchema.parse(this.business)
    if (market && market !== this.business.market) throw new Error('MARKET differs from the saved workspace. Choose a separate DATA_FILE.')
    if (!Array.isArray(this.bookings)) throw new Error('Invalid bookings')
    let changed = fresh
    for (const c of this.calls) {
      if (!c.endedAt) {
        changed = true
        c.endedAt = new Date(now).toISOString()
        if (c.status === 'live') c.status = 'failed'
      }
      for (const channel of ['sms', 'webhook'] as const) {
        if (c.ownerAlert?.[channel] === 'pending') { changed = true; c.ownerAlert[channel] = 'unknown' }
      }
      if (c.sms === 'pending') { changed = true; c.sms = 'unknown' }
    }
    if (changed) save(state)
  }
}
