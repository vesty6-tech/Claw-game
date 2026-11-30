// Dates are stored as ISO instants and always shown / edited in Europe/Paris.

export const TZ = 'Europe/Paris'

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

function parisParts(d: Date) {
  const o: Record<string, number> = {}
  for (const p of partsFmt.formatToParts(d)) if (p.type !== 'literal') o[p.type] = Number(p.value)
  return o as { year: number; month: number; day: number; hour: number; minute: number; second: number }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** ISO instant → "YYYY-MM-DDTHH:mm" Paris wall time (for <input type="datetime-local">). */
export function toParisInput(iso: string | undefined | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const p = parisParts(d)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`
}

/** Offset of Paris from UTC at instant `ms`, in ms. */
function parisOffset(ms: number) {
  const p = parisParts(new Date(ms))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000
}

/** "YYYY-MM-DDTHH:mm" Paris wall time → ISO instant. Returns '' when unparsable. */
export function fromParisInput(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value)
  if (!m) return ''
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  let t = wall - parisOffset(wall)
  t = wall - parisOffset(t) // second pass settles DST edges
  return new Date(t).toISOString()
}

/** ISO instant → Paris calendar date "YYYY-MM-DD". */
export function parisDay(iso: string | Date): string {
  const p = parisParts(typeof iso === 'string' ? new Date(iso) : iso)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`
}

export function parisHour(iso: string): number {
  return parisParts(new Date(iso)).hour
}

export function todayParis(): string { return parisDay(new Date()) }

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

const dateFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' })
const dateLongFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
const dateTimeFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const dayShortFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const dayLongFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })

export const fmtDate = (iso: string) => dateFmt.format(new Date(iso))
export const fmtDateLong = (iso: string) => dateLongFmt.format(new Date(iso))
export const fmtTime = (iso: string) => timeFmt.format(new Date(iso)).replace(':', ' h ')
export const fmtDateTime = (iso: string) => dateTimeFmt.format(new Date(iso)).replace(' ', ' · ')

/** "12 déc. 2026, 14 h 00 → 24 déc. 2026, 20 h 00", compacted when on the same day. */
export function fmtRange(startIso: string, endIso: string) {
  const sameDay = parisDay(startIso) === parisDay(endIso)
  if (sameDay) return `${fmtDate(startIso)} · ${fmtTime(startIso)} – ${fmtTime(endIso)}`
  return `${fmtDate(startIso)} ${fmtTime(startIso)} → ${fmtDate(endIso)} ${fmtTime(endIso)}`
}

/** Calendar day "YYYY-MM-DD" (already Paris) → "12 déc." */
export function fmtDay(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return dayShortFmt.format(new Date(Date.UTC(y, m - 1, d)))
}
export function fmtDayLong(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return dayLongFmt.format(new Date(Date.UTC(y, m - 1, d)))
}

const intFmt = new Intl.NumberFormat('fr-FR')
export const fmtInt = (n: number) => intFmt.format(Math.round(n))
export const fmtPct = (r: number, digits = 0) =>
  new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: digits, minimumFractionDigits: digits }).format(isFinite(r) ? r : 0)

/** "Salon Vélo — Lyon !" → "salon-velo-lyon" */
export function slugify(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** "3 parties / personne au total" — the campaign-wide play cap, or '' when unlimited. */
export const fmtTotalCap = (n: number | null | undefined) =>
  n ? `${fmtInt(n)} partie${n > 1 ? 's' : ''} / personne au total` : ''
