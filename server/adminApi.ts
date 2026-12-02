import express, { Router, type Request, type Response } from 'express'
import { timingSafeEqual } from 'crypto'
import {
  adminCampaign, archiveCampaign, createCampaign, duplicateCampaign, getCampaignById, listCampaignsSummary,
  LOGO_MAX_BYTES, logoMime, parseCampaignInput, removeLogo, resolveDefaultCampaign, setLogo, updateCampaign, ValidationError,
} from './campaigns'
import { listPlayers, listWins, playersCsv, setRedeemed } from './players'
import { campaignStats } from './stats'
import {
  adminEnabled, clearSessionCookie, isAdmin, loginBlocked, passwordMatches, recordLoginFailure, requireAdmin,
  resetLoginFailures, setSessionCookie,
} from './auth'
import { ah, baseUrl } from './http'

export interface AdminHooks {
  /** Called after a campaign changed, so its live room picks it up at once. */
  campaignChanged?: (id: string) => void
}

function sendValidation(res: Response, e: unknown) {
  if (e instanceof ValidationError) {
    res.status(400).json({ error: e.message, fields: e.fields })
    return true
  }
  return false
}

const notFound = (res: Response) => res.status(404).json({ error: 'Campagne introuvable.' })

function legacyKeyMatches(given: unknown) {
  const expected = process.env.ADMIN_TOKEN
  if (!expected || typeof given !== 'string') return false
  const a = Buffer.from(given), b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function sendCsv(res: Response, filename: string, body: string) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.setHeader('Cache-Control', 'no-store')
  res.send(body)
}

export function adminApi(hooks: AdminHooks = {}) {
  const r = Router()
  r.use(express.json({ limit: '200kb' }))
  r.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next() })
  const changed = (id: string) => hooks.campaignChanged?.(id)

  // ---- Session ----

  r.post('/login', (req, res) => {
    if (!adminEnabled()) return res.status(503).json({ error: "L'administration est désactivée : définissez la variable ADMIN_PASSWORD sur le serveur." })
    const ip = req.ip ?? ''
    if (loginBlocked(ip)) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans 15 minutes.' })
    if (!passwordMatches(req.body?.password)) {
      recordLoginFailure(ip)
      return res.status(401).json({ error: 'Mot de passe incorrect.' })
    }
    resetLoginFailures(ip)
    setSessionCookie(req, res)
    res.status(204).end()
  })

  r.post('/logout', (req, res) => {
    clearSessionCookie(req, res)
    res.status(204).end()
  })

  // Pre-BO export link (?key=ADMIN_TOKEN), kept for bookmarks: default campaign, all players.
  r.get('/players.csv', ah(async (req, res) => {
    if (!isAdmin(req) && !legacyKeyMatches(req.get('x-admin-token') ?? req.query.key)) {
      return res.status(401).json({ error: 'Session expirée ou absente : reconnectez-vous.' })
    }
    const c = await resolveDefaultCampaign()
    if (!c) return notFound(res)
    sendCsv(res, `joueurs-${c.slug}.csv`, await playersCsv(c.id, false))
  }))

  r.use(requireAdmin)

  r.get('/me', (_req, res) => { res.json({ ok: true }) })

  // ---- Campaigns ----

  r.get('/campaigns', ah(async (_req, res) => { res.json(await listCampaignsSummary()) }))

  r.post('/campaigns', ah(async (req, res) => {
    try {
      const c = await createCampaign(parseCampaignInput(req.body))
      changed(c.id)
      res.status(201).json(await adminCampaign(c, baseUrl(req)))
    } catch (e) {
      if (!sendValidation(res, e)) throw e
    }
  }))

  const load = async (req: Request, res: Response) => {
    const c = await getCampaignById(req.params.id)
    if (!c) notFound(res)
    return c
  }

  r.get('/campaigns/:id', ah(async (req, res) => {
    const c = await load(req, res)
    if (c) res.json(await adminCampaign(c, baseUrl(req)))
  }))

  r.put('/campaigns/:id', ah(async (req, res) => {
    if (!(await load(req, res))) return
    try {
      const c = await updateCampaign(req.params.id, parseCampaignInput(req.body))
      if (!c) return notFound(res)
      changed(c.id)
      res.json(await adminCampaign(c, baseUrl(req)))
    } catch (e) {
      if (!sendValidation(res, e)) throw e
    }
  }))

  r.delete('/campaigns/:id', ah(async (req, res) => {
    if (!(await archiveCampaign(req.params.id))) return notFound(res)
    changed(req.params.id)
    res.status(204).end()
  }))

  // Client logo, sent as the raw image (PNG, JPEG or WebP); the back office converts other formats.
  const rawImage = express.raw({ type: () => true, limit: LOGO_MAX_BYTES })
  r.put('/campaigns/:id/logo', (req, res, next) => rawImage(req, res, err => {
    if (err) {
      const tooBig = (err as { type?: string }).type === 'entity.too.large'
      return res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'Logo trop lourd : 3 Mo maximum.' : 'Fichier illisible.', fields: { logo: tooBig ? 'Logo trop lourd : 3 Mo maximum.' : 'Fichier illisible.' } })
    }
    next()
  }), ah(async (req, res) => {
    const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
    const mime = logoMime(data)
    if (!mime) return res.status(400).json({ error: 'Format non pris en charge : PNG, JPEG ou WebP.', fields: { logo: 'Format non pris en charge : PNG, JPEG ou WebP.' } })
    const c = await setLogo(req.params.id, mime, data)
    if (!c) return notFound(res)
    changed(c.id)
    res.json(await adminCampaign(c, baseUrl(req)))
  }))

  r.delete('/campaigns/:id/logo', ah(async (req, res) => {
    const c = await removeLogo(req.params.id)
    if (!c) return notFound(res)
    changed(c.id)
    res.json(await adminCampaign(c, baseUrl(req)))
  }))

  r.post('/campaigns/:id/duplicate', ah(async (req, res) => {
    if (!(await load(req, res))) return
    const c = await duplicateCampaign(req.params.id)
    if (!c) return notFound(res)
    res.status(201).json(await adminCampaign(c, baseUrl(req)))
  }))

  // ---- Statistics, players, wins ----

  r.get('/campaigns/:id/stats', ah(async (req, res) => {
    const c = await load(req, res)
    if (c) res.json(await campaignStats(c, req.query.from, req.query.to))
  }))

  r.get('/campaigns/:id/players', ah(async (req, res) => {
    const c = await load(req, res)
    if (!c) return
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1)
    const pageSize = Math.min(500, Math.max(1, Number.parseInt(String(req.query.pageSize ?? '50'), 10) || 50))
    res.json(await listPlayers(c.id, { q: req.query.q, page, pageSize }))
  }))

  r.get('/campaigns/:id/players.csv', ah(async (req, res) => {
    const c = await load(req, res)
    if (!c) return
    const optIn = req.query.optIn === '1' || req.query.optIn === 'true'
    sendCsv(res, `joueurs-${c.slug}${optIn ? '-optin' : ''}.csv`, await playersCsv(c.id, optIn))
  }))

  r.get('/campaigns/:id/wins', ah(async (req, res) => {
    const c = await load(req, res)
    if (c) res.json(await listWins(c.id, req.query.q))
  }))

  r.post('/wins/:id/redeem', ah(async (req, res) => {
    if (typeof req.body?.redeemed !== 'boolean') return res.status(400).json({ error: 'Champ « redeemed » (vrai/faux) attendu.', fields: { redeemed: 'Valeur vrai/faux attendue.' } })
    const w = await setRedeemed(req.params.id, req.body.redeemed)
    if (!w) return res.status(404).json({ error: 'Gain introuvable.' })
    res.json(w)
  }))

  r.use((_req, res) => { res.status(404).json({ error: 'Route inconnue.' }) })
  return r
}
