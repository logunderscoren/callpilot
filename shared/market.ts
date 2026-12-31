import type { Market } from './types.js'

export const markets = {
  us: {
    currency: 'USD', symbol: '$', monthly: 199, setup: 299, average: 650,
    minPrice: 180, maxPrice: 1200, locale: 'en-US', timezone: 'America/Los_Angeles',
    samplePrefix: '+141555501',
  },
  za: {
    currency: 'ZAR', symbol: 'R', monthly: 2990, setup: 3500, average: 4500,
    minPrice: 2500, maxPrice: 6500, locale: 'en-ZA', timezone: 'Africa/Johannesburg',
    samplePrefix: '+278255501',
  },
} as const

export function money(value: number, market: Market = 'us') {
  return markets[market].symbol + value.toLocaleString('en-US')
}

// Keep the national trunk zero only in local input, never in the E.164 result.
export function parsePhone(input: string) {
  const number = input.replace(/[\s().-]/g, '')
  if (/^0[1-9]\d{8}$/.test(number)) return '+27' + number.slice(1)
  if (/^\+27[1-9]\d{8}$/.test(number)) return number
  if (/^(?:\+?1)?[2-9]\d{9}$/.test(number)) return '+1' + number.slice(-10)
}

export function formatPhone(input: string) {
  const number = parsePhone(input)
  if (!number) return input
  return number.startsWith('+27')
    ? number.replace(/^\+27(\d{2})(\d{3})(\d{4})$/, '+27 $1 $2 $3')
    : number.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '+1 ($1) $2-$3')
}
