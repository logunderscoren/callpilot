import type { Market } from '../shared/types'

export function prospectSettings(search: string) {
  const params = new URLSearchParams(search)
  const requested = params.get('market')
  const market: Market = requested === 'za' ? 'za' : 'us'
  const business = params.get('business')?.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 100).replace(/[\uD800-\uDBFF]$/, '') || undefined
  const raw = params.get('checkout')
  let checkout: string | undefined
  if (raw && URL.canParse(raw)) {
    const url = new URL(raw)
    if (url.protocol === 'https:' && !url.username && !url.password) checkout = url.href
  }
  return { market, business, checkout, preview: !!business || requested === 'us' || requested === 'za' }
}

export const { market, business, checkout, preview } = prospectSettings(globalThis.location?.search || '')
