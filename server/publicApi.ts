import { Router } from 'express'
import { getCampaignBySlug, publicCampaign, resolveDefaultCampaign } from './campaigns'
import { register } from './players'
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
