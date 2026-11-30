import { Router } from 'express'
import { getCampaignBySlug, publicCampaign, resolveDefaultCampaign } from './campaigns'
import { findPlayerByToken, listPlayerWins, register } from './players'
import { ah, throttle } from './http'

const allowSignup = throttle(30, 10 * 60_000)

export function publicApi() {
  const r = Router()

  r.get('/campaigns/:slug', ah(async (req, res) => {
    const c = await getCampaignBySlug(req.params.slug)
    if (!c || c.status === 'draft' || c.status === 'archived') return res.status(404).json({ error: 'Jeu introuvable.' })
    res.json(await publicCampaign(c))
  }))

  // Campaign behind the legacy /game and /controller URLs (same shape as /campaigns/:slug).
  r.get('/default-campaign', ah(async (_req, res) => {
    const c = await resolveDefaultCampaign()
    if (!c || c.status === 'draft' || c.status === 'archived') return res.status(404).json({ error: 'Aucun jeu en cours.' })
    res.json(await publicCampaign(c))
  }))

  r.post('/campaigns/:slug/register', ah(async (req, res) => {
    if (!allowSignup(req.ip ?? '')) return res.status(429).json({ ok: false, error: 'Trop de tentatives, réessaie dans quelques minutes.' })
    const out = await register(req.params.slug, req.body)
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
    const out = await register(c?.slug ?? '', req.body)
    if (out.ok) return res.json(out)
    res.status(out.status).json({ ok: false, error: out.error })
  }))

  return r
}
