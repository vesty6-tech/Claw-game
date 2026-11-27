import { randomUUID, timingSafeEqual } from 'crypto'
import fs from 'fs'
import path from 'path'

// Bump when the terms text changes, so each registration records which version was accepted.
export const TERMS_VERSION = '2026-11-28'

export interface Registration {
  id: string
  token: string
  firstName: string
  email: string
  marketingOptIn: boolean
  termsVersion: string
  acceptedAt: string
  wins: { at: string; color: string; kind: string }[]
}

// On Railway, mount a volume and point DATA_DIR at it; otherwise the file is lost on redeploy.
const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data')
const FILE = path.join(DATA_DIR, 'registrations.jsonl')
const byToken = new Map<string, Registration>()

// Append-only log: each line is a full snapshot of one registration, later lines win.
function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  if (!fs.existsSync(FILE)) return
  for (const line of fs.readFileSync(FILE, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const r = JSON.parse(line) as Registration
      byToken.set(r.token, r)
    } catch {
      // A torn last line from a crash mid-write; the earlier snapshot of that record still stands.
    }
  }
}
load()

function persist(r: Registration) {
  fs.appendFileSync(FILE, JSON.stringify(r) + '\n')
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function register(body: unknown):
  { ok: true; token: string; firstName: string } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>
  const firstName = typeof b.firstName === 'string'
    ? b.firstName.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 40)
    : ''
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
  if (!firstName) return { ok: false, error: 'Indique ton prénom.' }
  if (email.length > 254 || !EMAIL.test(email)) return { ok: false, error: 'Adresse email invalide.' }
  if (b.acceptTerms !== true) return { ok: false, error: "Tu dois accepter les conditions d'utilisation." }

  const r: Registration = {
    id: randomUUID(),
    token: randomUUID(),
    firstName,
    email,
    marketingOptIn: b.marketingOptIn === true,
    termsVersion: TERMS_VERSION,
    acceptedAt: new Date().toISOString(),
    wins: [],
  }
  byToken.set(r.token, r)
  persist(r)
  return { ok: true, token: r.token, firstName }
}

export function findByToken(token: unknown) {
  return typeof token === 'string' ? byToken.get(token) : undefined
}

export function recordWin(token: string, prize: { color: string; kind?: string } | undefined) {
  const r = byToken.get(token)
  if (!r || !prize) return
  r.wins.push({ at: new Date().toISOString(), color: prize.color, kind: prize.kind ?? 'ball' })
  persist(r)
}

// Cells starting with = + - @ would run as formulas when the CSV is opened in a spreadsheet.
function cell(v: string | number | boolean) {
  let s = String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

export function exportCsv() {
  const rows = [['prenom', 'email', 'offres_acceptees', 'cgu_version', 'inscrit_le', 'gains', 'dernier_gain']]
  for (const r of byToken.values()) {
    rows.push([r.firstName, r.email, r.marketingOptIn ? 'oui' : 'non', r.termsVersion, r.acceptedAt,
      String(r.wins.length), r.wins.at(-1)?.at ?? ''])
  }
  return '﻿' + rows.map(row => row.map(cell).join(';')).join('\r\n')
}

export function adminKeyMatches(given: unknown) {
  const expected = process.env.ADMIN_TOKEN
  if (!expected || typeof given !== 'string') return false
  const a = Buffer.from(given), b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Light per-address throttle on the public sign-up endpoint.
const recent = new Map<string, number[]>()
export function allowSignup(ip: string) {
  const now = Date.now()
  const hits = (recent.get(ip) ?? []).filter(t => now - t < 10 * 60_000)
  if (hits.length >= 30) return false
  hits.push(now)
  recent.set(ip, hits)
  return true
}
