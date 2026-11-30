// Everything shown to people is in Paris time; storage is timestamptz (UTC).
export const TZ = 'Europe/Paris'

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const longFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const stampFmt = new Intl.DateTimeFormat('fr-FR', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

/** YYYY-MM-DD of the instant, in Paris. */
export function parisDay(d: Date = new Date()) {
  return dayFmt.format(d)
}

/** "12 décembre à 14 h" / "12 décembre à 14 h 30". */
export function formatFrLong(d: Date) {
  const parts = Object.fromEntries(longFmt.formatToParts(d).map(p => [p.type, p.value]))
  const minutes = parts.minute === '00' ? '' : ` ${parts.minute}`
  return `${Number(parts.day)} ${parts.month} à ${Number(parts.hour)} h${minutes}`
}

/** "30/11/2026 14:05", for CSV exports. */
export function formatFrStamp(d: Date) {
  return stampFmt.format(d).replace(',', '')
}

/** Inclusive list of YYYY-MM-DD between two days. */
export function daysBetween(from: string, to: string, max = 400) {
  const out: string[] = []
  const d = new Date(`${from}T12:00:00Z`)
  const end = new Date(`${to}T12:00:00Z`)
  while (d <= end && out.length < max) {
    out.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

export const isDay = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
