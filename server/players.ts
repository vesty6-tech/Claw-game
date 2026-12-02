import { randomUUID } from 'crypto'
import { db, isUuid } from './db'
import { campaignState, getCampaignBySlug, type CampaignRow } from './campaigns'
import { formatFrLong, formatFrStamp, parisDay } from './time'
import { emailKey, isDisposable, isUnlimited } from './email'

// Bump when the terms text changes, so each registration records which version was accepted.
export const TERMS_VERSION = '2026-11-28'

export interface PlayerRow {
  id: string
  campaign_id: string
  token: string
  first_name: string
  email: string
  marketing_opt_in: boolean
  terms_version: string
  accepted_at: Date
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export type RegisterResult = { ok: true; token: string; firstName: string } | { ok: false; error: string; status: number }

/** French sentence telling why a campaign does not take players right now (null when live). */
export function closedMessage(c: CampaignRow, now = new Date()) {
  switch (campaignState(c, now)) {
    case 'live': return null
    case 'upcoming': return `Le jeu ouvre le ${formatFrLong(new Date(c.starts_at))}. À très vite !`
    case 'ended': return 'Ce jeu est terminé. Merci de votre participation !'
    default: return "Ce jeu n'est pas disponible."
  }
}

export interface DeviceContext {
  /** Phone identifiers: the server's long-lived cookie and the page's own stored id. */
  deviceIds?: string[]
  ip?: string
  userAgent?: string
}

const DEVICE_RE = /^[A-Za-z0-9-]{8,64}$/

/**
 * Sign-up, with one participation per person: the same mailbox (whatever its variant) is the
 * same player, and a phone that already played for one address cannot sign up another one.
 */
export async function register(slug: unknown, body: unknown, ctx: DeviceContext = {}, now = new Date()): Promise<RegisterResult> {
  const c = await getCampaignBySlug(slug)
  if (!c || c.status === 'draft' || c.status === 'archived') return { ok: false, status: 404, error: 'Jeu introuvable.' }
  const closed = closedMessage(c, now)
  if (closed) return { ok: false, status: 409, error: closed }

  const b = (body ?? {}) as Record<string, unknown>
  const firstName = typeof b.firstName === 'string'
    ? b.firstName.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 40)
    : ''
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
  if (!firstName) return { ok: false, status: 400, error: 'Indique ton prénom.' }
  if (email.length > 254 || !EMAIL.test(email)) return { ok: false, status: 400, error: 'Adresse email invalide.' }
  if (b.acceptTerms !== true) return { ok: false, status: 400, error: "Tu dois accepter les conditions d'utilisation." }
  if (isDisposable(email)) return { ok: false, status: 400, error: 'Les adresses email jetables ne sont pas acceptées. Utilise ton adresse habituelle.' }

  const key = emailKey(email)
  // Test addresses neither check nor bind the phone (it stays free for a normal sign-up).
  const devices = isUnlimited(email) ? []
    : [...new Set((ctx.deviceIds ?? []).filter(d => typeof d === 'string' && DEVICE_RE.test(d)))]

  return db().tx(async q => {
    // One sign-up at a time per campaign, so two tabs cannot race past the checks below.
    await q.query('SELECT id FROM campaigns WHERE id = $1 FOR UPDATE', [c.id])
    const existing = (await q.query<PlayerRow>(
      'SELECT * FROM players WHERE campaign_id = $1 AND email_key = $2 ORDER BY accepted_at LIMIT 1', [c.id, key])).rows[0]

    if (devices.length) {
      const ph = devices.map((_, i) => `$${i + 2}`).join(', ')
      const owners = (await q.query<{ player_id: string }>(
        `SELECT DISTINCT player_id FROM player_devices WHERE campaign_id = $1 AND device_id IN (${ph})`, [c.id, ...devices])).rows
      if (owners.some(o => o.player_id !== existing?.id)) {
        return { ok: false as const, status: 409, error: 'Ce téléphone a déjà servi à jouer avec une autre adresse email. Une seule participation par personne.' }
      }
    }

    // Same mailbox = same player: keep its token (its other devices stay signed in), refresh
    // the first name and consent.
    const player = existing
      ? (await q.query<PlayerRow>(
          `UPDATE players SET first_name = $2, marketing_opt_in = $3, terms_version = $4 WHERE id = $1 RETURNING *`,
          [existing.id, firstName, b.marketingOptIn === true, TERMS_VERSION])).rows[0]
      : (await q.query<PlayerRow>(
          `INSERT INTO players (campaign_id, token, first_name, email, email_key, marketing_opt_in, terms_version, accepted_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
          [c.id, randomUUID(), firstName, email, key, b.marketingOptIn === true, TERMS_VERSION, now.toISOString()])).rows[0]

    for (const d of devices) {
      await q.query(
        `INSERT INTO player_devices (campaign_id, device_id, player_id, ip, user_agent) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (campaign_id, device_id) DO NOTHING`,
        [c.id, d, player.id, ctx.ip?.slice(0, 64) ?? null, ctx.userAgent?.slice(0, 300) ?? null])
    }
    return { ok: true as const, token: player.token, firstName: player.first_name }
  })
}

/** What the player has used of their participation: plays (total, today) and gift. */
export async function participation(playerId: string, now = new Date()) {
  const r = await db().query<{ total: number; today: number; won: boolean }>(
    `SELECT (SELECT count(*)::int FROM plays WHERE player_id = $1) AS total,
       (SELECT count(*)::int FROM plays WHERE player_id = $1
          AND to_char(started_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD') = $2) AS today,
       EXISTS (SELECT 1 FROM wins WHERE player_id = $1) AS won`, [playerId, parisDay(now)])
  return r.rows[0]
}

export async function findPlayerByToken(token: unknown) {
  if (!isUuid(token)) return null
  const r = await db().query<PlayerRow>('SELECT * FROM players WHERE token = $1', [token])
  return r.rows[0] ?? null
}

// ---- Plays ----

export async function playsToday(playerId: string, now = new Date()) {
  const r = await db().query<{ n: number }>(
    `SELECT count(*)::int AS n FROM plays WHERE player_id = $1
     AND to_char(started_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD') = $2`, [playerId, parisDay(now)])
  return r.rows[0].n
}

export async function startPlay(campaignId: string, playerId: string) {
  const r = await db().query<{ id: string }>(
    'INSERT INTO plays (campaign_id, player_id) VALUES ($1, $2) RETURNING id', [campaignId, playerId])
  return r.rows[0].id
}

export async function endPlay(playId: string) {
  await db().query(`UPDATE plays SET ended_at = now(),
    result = CASE WHEN EXISTS (SELECT 1 FROM wins w WHERE w.play_id = plays.id) THEN 'win'
                  WHEN grabs > 0 THEN 'lose' ELSE 'no_grab' END
    WHERE id = $1 AND ended_at IS NULL`, [playId])
}

// ---- Admin lists ----

const iso = (d: Date | string | null) => (d == null ? null : new Date(d).toISOString())
const like = (q: unknown) => `%${String(q ?? '').trim().toLowerCase().replace(/[\\%_]/g, m => `\\${m}`)}%`

interface WinJoined {
  id: string; player_id: string; won_at: Date; claim_code: string; redeemed_at: Date | null
  prize_name: string; first_name: string; email: string
}

export async function listPlayers(campaignId: string, opts: { q?: unknown; page?: number; pageSize?: number; optInOnly?: boolean } = {}) {
  const params: unknown[] = [campaignId]
  let where = 'p.campaign_id = $1'
  if (typeof opts.q === 'string' && opts.q.trim()) {
    params.push(like(opts.q))
    where += ` AND (lower(p.email) LIKE $${params.length} OR lower(p.first_name) LIKE $${params.length})`
  }
  if (opts.optInOnly) where += ' AND p.marketing_opt_in'
  const total = (await db().query<{ n: number }>(`SELECT count(*)::int AS n FROM players p WHERE ${where}`, params)).rows[0].n

  let limit = ''
  if (opts.pageSize) {
    const size = Math.min(Math.max(1, opts.pageSize), 500)
    const page = Math.max(1, opts.page ?? 1)
    limit = ` LIMIT ${size} OFFSET ${(page - 1) * size}`
  }
  const rows = (await db().query<PlayerRow & { plays: number }>(
    `SELECT p.*, (SELECT count(*)::int FROM plays pl WHERE pl.player_id = p.id) AS plays
     FROM players p WHERE ${where} ORDER BY p.accepted_at DESC, p.email${limit}`, params)).rows

  const winsBy = new Map<string, WinJoined[]>()
  if (rows.length) {
    const ph = rows.map((_, i) => `$${i + 1}`).join(', ')
    const wins = (await db().query<WinJoined>(
      `SELECT w.id, w.player_id, w.won_at, w.claim_code, w.redeemed_at, pr.name AS prize_name, '' AS first_name, '' AS email
       FROM wins w JOIN prizes pr ON pr.id = w.prize_id WHERE w.player_id IN (${ph}) ORDER BY w.won_at`,
      rows.map(r => r.id))).rows
    for (const w of wins) winsBy.set(w.player_id, [...(winsBy.get(w.player_id) ?? []), w])
  }

  return {
    total,
    items: rows.map(p => ({
      id: p.id,
      firstName: p.first_name,
      email: p.email,
      marketingOptIn: p.marketing_opt_in,
      acceptedAt: iso(p.accepted_at),
      plays: p.plays,
      wins: (winsBy.get(p.id) ?? []).map(w => ({
        prizeName: w.prize_name, claimCode: w.claim_code, wonAt: iso(w.won_at), redeemedAt: iso(w.redeemed_at),
      })),
    })),
  }
}

function adminWin(w: WinJoined) {
  return {
    id: w.id,
    wonAt: iso(w.won_at),
    prizeName: w.prize_name,
    claimCode: w.claim_code,
    redeemedAt: iso(w.redeemed_at),
    player: { firstName: w.first_name, email: w.email },
  }
}

const WIN_SELECT = `SELECT w.id, w.player_id, w.won_at, w.claim_code, w.redeemed_at, pr.name AS prize_name, p.first_name, p.email
  FROM wins w JOIN prizes pr ON pr.id = w.prize_id JOIN players p ON p.id = w.player_id`

export async function listWins(campaignId: string, q?: unknown) {
  const params: unknown[] = [campaignId]
  let where = 'w.campaign_id = $1'
  if (typeof q === 'string' && q.trim()) {
    params.push(like(q))
    const n = params.length
    where += ` AND (lower(w.claim_code) LIKE $${n} OR lower(p.email) LIKE $${n} OR lower(p.first_name) LIKE $${n} OR lower(pr.name) LIKE $${n})`
  }
  const r = await db().query<WinJoined>(`${WIN_SELECT} WHERE ${where} ORDER BY w.won_at DESC LIMIT 2000`, params)
  return r.rows.map(adminWin)
}

export async function setRedeemed(winId: string, redeemed: boolean) {
  if (!isUuid(winId)) return null
  const r = await db().query<{ id: string }>(
    `UPDATE wins SET redeemed_at = CASE WHEN $2::boolean THEN coalesce(redeemed_at, now()) ELSE NULL END
     WHERE id = $1 RETURNING id`, [winId, redeemed])
  if (!r.rows[0]) return null
  return adminWin((await db().query<WinJoined>(`${WIN_SELECT} WHERE w.id = $1`, [winId])).rows[0])
}

// ---- CSV ----

// Cells starting with = + - @ (or a tab / CR) would run as formulas when the CSV is opened in a spreadsheet.
export function csvCell(v: string | number | boolean) {
  let s = String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

export function toCsv(rows: (string | number | boolean)[][]) {
  return '﻿' + rows.map(row => row.map(csvCell).join(';')).join('\r\n') + '\r\n'
}

export async function playersCsv(campaignId: string, optInOnly: boolean) {
  const { items } = await listPlayers(campaignId, { optInOnly })
  const rows: (string | number)[][] = [['prenom', 'email', 'offres_acceptees', 'inscrit_le', 'parties', 'gains', 'lots']]
  for (const p of items) {
    rows.push([
      p.firstName, p.email, p.marketingOptIn ? 'oui' : 'non', formatFrStamp(new Date(p.acceptedAt!)),
      p.plays, p.wins.length, p.wins.map(w => `${w.prizeName} (${w.claimCode})`).join(', '),
    ])
  }
  return toCsv(rows)
}

/** A player's own gifts, for their phone ("Mes gains"); no other player's data. */
export async function listPlayerWins(playerId: string) {
  const r = await db().query<{ prize_name: string; description: string; claim_code: string; won_at: Date; redeemed_at: Date | null }>(
    `SELECT pr.name AS prize_name, pr.description, w.claim_code, w.won_at, w.redeemed_at
     FROM wins w JOIN prizes pr ON pr.id = w.prize_id WHERE w.player_id = $1 ORDER BY w.won_at`, [playerId])
  return r.rows.map(w => ({
    prizeName: w.prize_name, description: w.description, claimCode: w.claim_code, wonAt: iso(w.won_at), redeemedAt: iso(w.redeemed_at),
  }))
}
