import { Router, type Request, type Response } from 'express'
import { randomUUID } from 'crypto'
import { readCookie } from './auth'
import { getCampaignBySlug, getLogoBySlug, publicCampaign, resolveDefaultCampaign } from './campaigns'
import { findPlayerByToken, listPlayerWins, register } from './players'
import { ah, throttle } from './http'

const allowSignup = throttle(30, 10 * 60_000)

// Long-lived phone identifier, httpOnly so page scripts (and players) cannot read or swap it.
// It survives a new email, a VPN or a cleared localStorage; the page also sends its own stored
// id, and both are tied to the player at sign-up.
const DEVICE_COOKIE = 'claw_dev'

function deviceCookie(req: Request, res: Response) {
  let id = readCookie(req, DEVICE_COOKIE)
  if (!id || !/^[A-Za-z0-9-]{8,64}$/.test(id)) {
    id = randomUUID()
    res.cookie(DEVICE_COOKIE, id, {
      httpOnly: true, sameSite: 'lax', secure: req.secure || process.env.NODE_ENV === 'production',
      maxAge: 400 * 24 * 3600 * 1000, path: '/',
    })
  }
  return id
}

function deviceContext(req: Request, res: Response) {
  const fromPage = (req.body as { deviceId?: unknown } | undefined)?.deviceId
  return {
    deviceIds: [deviceCookie(req, res), ...(typeof fromPage === 'string' ? [fromPage] : [])],
    ip: req.ip,
    userAgent: req.get('user-agent'),
  }
}

export function publicApi() {
  const r = Router()

  r.get('/campaigns/:slug', ah(async (req, res) => {
    deviceCookie(req, res)
    const c = await getCampaignBySlug(req.params.slug)
    if (!c || c.status === 'draft' || c.status === 'archived') return res.status(404).json({ error: 'Jeu introuvable.' })
    res.json(await publicCampaign(c))
  }))

  // Campaign behind the legacy /game and /controller URLs (same shape as /campaigns/:slug).
  r.get('/default-campaign', ah(async (req, res) => {
    deviceCookie(req, res)
    const c = await resolveDefaultCampaign()
    if (!c || c.status === 'draft' || c.status === 'archived') return res.status(404).json({ error: 'Aucun jeu en cours.' })
    res.json(await publicCampaign(c))
  }))

  // Which game a screen must load. Drafts included (a screen is set up before the campaign is
  // public); empty `campaign` = the default campaign of the legacy /game URL.
  r.get('/game-type', ah(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const slug = typeof req.query.campaign === 'string' ? req.query.campaign.trim() : ''
    const c = slug ? await getCampaignBySlug(slug) : await resolveDefaultCampaign()
    if (!c || c.status === 'archived') return res.status(404).json({ error: 'Jeu introuvable.' })
    res.json({ slug: c.slug, gameType: c.game_type })
  }))

  // Client logo shown in the game background. The address carries the version (?v=), so it
  // can be cached for good.
  r.get('/campaigns/:slug/logo', ah(async (req, res) => {
    const logo = await getLogoBySlug(req.params.slug)
    if (!logo) return res.status(404).json({ error: 'Logo introuvable.' })
    res.setHeader('Content-Type', logo.mime)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache')
    res.send(logo.data)
  }))

  r.post('/campaigns/:slug/register', ah(async (req, res) => {
    if (!allowSignup(req.ip ?? '')) return res.status(429).json({ ok: false, error: 'Trop de tentatives, réessaie dans quelques minutes.' })
    const out = await register(req.params.slug, req.body, deviceContext(req, res))
    if (out.ok) return res.json(out)
    res.status(out.status).json({ ok: false, error: out.error })
  }))

  // The signed-up player's own gifts and claim codes, so a reloaded phone can show them again.
  // Auth: the player token from sign-up, in `X-Player-Token` (or `Authorization: Bearer <token>`).
  r.get('/campaigns/:slug/me/wins', ah(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const bearer = req.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
    const [c, player] = await Promise.all([getCampaignBySlug(req.params.slug), findPlayerByToken(req.get('x-player-token') ?? bearer)])
    if (!c || !player || player.campaign_id !== c.id) return res.status(401).json({ error: 'Inscription introuvable pour ce jeu.' })
    res.json({ firstName: player.first_name, wins: await listPlayerWins(player.id) })
  }))

  // Phones still running the single-campaign page: register them into the default campaign.
  r.post('/register', ah(async (req, res) => {
    if (!allowSignup(req.ip ?? '')) return res.status(429).json({ ok: false, error: 'Trop de tentatives, réessaie dans quelques minutes.' })
    const c = await resolveDefaultCampaign()
    const out = await register(c?.slug ?? '', req.body, deviceContext(req, res))
    if (out.ok) return res.json(out)
    res.status(out.status).json({ ok: false, error: out.error })
  }))

  return r
}
