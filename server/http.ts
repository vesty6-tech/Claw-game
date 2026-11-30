import type { Request, Response, NextFunction, RequestHandler } from 'express'

/** Express 4 does not catch rejected promises; this does, and answers in French. */
export const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(err => {
      console.error(`[http] ${req.method} ${req.originalUrl}`, err)
      if (!res.headersSent) res.status(500).json({ error: 'Erreur interne du serveur. Réessayez dans un instant.' })
    })
  }

/** Absolute base URL for links shown to the admin (screen / QR target). */
export function baseUrl(req: Request) {
  const env = process.env.PUBLIC_URL?.replace(/\/+$/, '')
  return env || `${req.protocol}://${req.get('host')}`
}

/** Per-address sliding-window throttle. */
export function throttle(limit: number, windowMs: number) {
  const hits = new Map<string, number[]>()
  return (key: string) => {
    const now = Date.now()
    const recent = (hits.get(key) ?? []).filter(t => now - t < windowMs)
    if (recent.length >= limit) { hits.set(key, recent); return false }
    recent.push(now)
    hits.set(key, recent)
    return true
  }
}
