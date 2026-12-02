import { useEffect, useState } from 'react'

// Campaign plumbing shared by the TV screen and the phone pages.

export type CampaignState = 'draft' | 'upcoming' | 'live' | 'ended' | 'archived' | 'unknown'

/** Which game a campaign runs: the claw (« pince ») or Éclats. Missing = claw (older servers). */
export type GameType = 'claw' | 'slice'

export interface CampaignInfo {
  slug: string
  name: string
  clientName: string
  startsAt: string
  endsAt: string
  state: CampaignState
  gameType?: GameType
  /** Client logo for the game background (null: none). */
  logoUrl?: string | null
}

export interface PublicCampaign extends CampaignInfo {
  winProbability: number
  prizes: { id: string; name: string; description: string }[]
}

/** `/game/salon-velo-lyon` → `salon-velo-lyon`; null on the legacy `/game` and `/controller`. */
export function slugFromPath(prefix: 'game' | 'play') {
  const m = window.location.pathname.match(new RegExp(`^/${prefix}/([a-z0-9-]+)/?$`, 'i'))
  return m ? m[1].toLowerCase() : null
}

/** "12 décembre à 14 h", in Paris time. */
export function formatFrLong(isoDate: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(isoDate)).map(p => [p.type, p.value]))
  return `${Number(parts.day)} ${parts.month} à ${Number(parts.hour)} h${parts.minute === '00' ? '' : ` ${parts.minute}`}`
}

/** Copy for a campaign that is not taking players. */
export function closedCopy(c: Pick<CampaignInfo, 'state' | 'startsAt'> | null) {
  switch (c?.state) {
    case 'upcoming': return { eyebrow: 'Bientôt', title: 'La partie commence', em: `le ${formatFrLong(c.startsAt)}`, sub: 'Revenez à l’ouverture pour tenter votre chance.' }
    case 'ended':
    case 'archived': return { eyebrow: 'Terminé', title: 'Campagne terminée,', em: 'merci !', sub: 'Merci à toutes et à tous d’avoir joué.' }
    case 'draft': return { eyebrow: 'En préparation', title: 'Le jeu se', em: 'prépare', sub: 'Revenez très bientôt.' }
    default: return { eyebrow: 'Indisponible', title: 'Jeu', em: 'introuvable', sub: 'Vérifiez le lien ou scannez à nouveau le QR code.' }
  }
}

/** This phone's own id, kept across campaigns; sent at sign-up next to the server's cookie. */
export function deviceId() {
  const KEY = 'claw.device'
  try {
    let id = localStorage.getItem(KEY)
    if (!id || !/^[A-Za-z0-9-]{8,64}$/.test(id)) {
      id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join('-')
      localStorage.setItem(KEY, id)
    }
    return id
  } catch {
    return undefined
  }
}

type Load = { status: 'loading' } | { status: 'ok'; campaign: PublicCampaign } | { status: 'missing' } | { status: 'error' }

/**
 * Public campaign for a phone page. Polls while the campaign is not live, so a phone left on
 * the "commence le…" card opens by itself.
 */
export function useCampaign(slug: string | null) {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    let alive = true
    const url = slug ? `/api/campaigns/${encodeURIComponent(slug)}` : '/api/default-campaign'
    fetch(url)
      .then(async r => {
        if (!alive) return
        if (r.status === 404) return setLoad({ status: 'missing' })
        if (!r.ok) return setLoad({ status: 'error' })
        setLoad({ status: 'ok', campaign: await r.json() })
      })
      .catch(() => { if (alive) setLoad({ status: 'error' }) })
    return () => { alive = false }
  }, [slug, nonce])

  const waiting = load.status === 'error' || (load.status === 'ok' && load.campaign.state !== 'live')
  useEffect(() => {
    if (!waiting) return
    const t = setTimeout(() => setNonce(n => n + 1), 30_000)
    return () => clearTimeout(t)
  }, [waiting, nonce])

  return { load, reload: () => setNonce(n => n + 1), setState: (state: CampaignState) =>
    setLoad(l => (l.status === 'ok' ? { status: 'ok', campaign: { ...l.campaign, state } } : l)) }
}
