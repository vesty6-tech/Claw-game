import { createHash, createHmac, timingSafeEqual } from 'crypto'
import type { Request, Response, NextFunction } from 'express'

// Single admin (the owner). Password in ADMIN_PASSWORD; the session is a signed expiry in an
// httpOnly cookie, so there is no server-side session store to lose on redeploy.

export const COOKIE = 'claw_admin'
const TTL_MS = 12 * 3600 * 1000

const password = () => process.env.ADMIN_PASSWORD || ''
export const adminEnabled = () => password().length > 0

function secret() {
  return process.env.SESSION_SECRET || createHash('sha256').update(`claw-admin-session:${password()}`).digest('hex')
}

const sign = (payload: string) => createHmac('sha256', secret()).update(payload).digest('base64url')

function safeEqual(a: string, b: string) {
  const ha = createHash('sha256').update(a).digest(), hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

export function passwordMatches(given: unknown) {
  return adminEnabled() && typeof given === 'string' && safeEqual(given, password())
}

export function createSessionValue(now = Date.now()) {
  const exp = String(now + TTL_MS)
  return `${exp}.${sign(`admin.${exp}`)}`
}

export function sessionValid(value: string | undefined, now = Date.now()) {
  if (!adminEnabled() || !value) return false
  const [exp, mac] = value.split('.')
  if (!exp || !mac || !/^\d+$/.test(exp) || Number(exp) < now) return false
  return safeEqual(mac, sign(`admin.${exp}`))
}

export function readCookie(req: Request, name: string) {
  const header = req.headers.cookie
  if (!header) return undefined
  for (const part of header.split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim())
  }
  return undefined
}

const secureCookie = (req: Request) => req.secure || process.env.NODE_ENV === 'production'

export function setSessionCookie(req: Request, res: Response) {
  res.cookie(COOKIE, createSessionValue(), {
    httpOnly: true, sameSite: 'lax', secure: secureCookie(req), maxAge: TTL_MS, path: '/',
  })
}

export function clearSessionCookie(req: Request, res: Response) {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: secureCookie(req), path: '/' })
}

export function isAdmin(req: Request) {
  return sessionValid(readCookie(req, COOKIE))
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (isAdmin(req)) return next()
  res.status(401).json({ error: 'Session expirée ou absente : reconnectez-vous.' })
}

// ---- Login throttle: 10 failed attempts per 15 minutes per address ----

const WINDOW_MS = 15 * 60 * 1000
const MAX_FAILS = 10
const fails = new Map<string, number[]>()

export function loginBlocked(ip: string, now = Date.now()) {
  const hits = (fails.get(ip) ?? []).filter(t => now - t < WINDOW_MS)
  fails.set(ip, hits)
  return hits.length >= MAX_FAILS
}

export function recordLoginFailure(ip: string, now = Date.now()) {
  fails.set(ip, [...(fails.get(ip) ?? []).filter(t => now - t < WINDOW_MS), now])
}

export function resetLoginFailures(ip: string) {
  fails.delete(ip)
}
