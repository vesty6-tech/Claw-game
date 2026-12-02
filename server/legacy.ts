import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'
import type { Db } from './db'
import { claimCode } from './prizes'
import { TERMS_VERSION } from './players'
import { emailKey } from './email'
import { seedBuiltInLogo } from './migrations'

interface LegacyRegistration {
  id: string
  token: string
  firstName: string
  email: string
  marketingOptIn: boolean
  termsVersion: string
  acceptedAt: string
  wins: { at: string; color: string; kind: string }[]
}

const DAY = 24 * 3600 * 1000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Reads the append-only jsonl of the single-campaign version (later lines win per token). */
export function readLegacyFile(file: string) {
  const byToken = new Map<string, LegacyRegistration>()
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const r = JSON.parse(line) as LegacyRegistration
      if (r && typeof r.token === 'string' && typeof r.email === 'string') byToken.set(r.token, r)
    } catch {
      // A torn last line from a crash mid-write; the earlier snapshot of that record still stands.
    }
  }
  return [...byToken.values()]
}

/**
 * First boot of the multi-campaign version. With no campaign yet:
 *  - if DATA_DIR/registrations.jsonl exists, its players (and wins) become campaign `digital-bike`;
 *  - otherwise `digital-bike` is created empty, so the legacy /game and /controller URLs keep working.
 */
export async function bootstrapData(db: Db, dataDir: string, now = new Date()) {
  const any = await db.query('SELECT 1 FROM campaigns LIMIT 1')
  if (any.rows.length) return { imported: false as const }

  const file = path.join(dataDir, 'registrations.jsonl')
  const regs = fs.existsSync(file) ? readLegacyFile(file) : []

  return db.tx(async q => {
    await q.query('SELECT pg_advisory_xact_lock(724114)')
    if ((await q.query('SELECT 1 FROM campaigns LIMIT 1')).rows.length) return { imported: false as const }

    const times = regs.map(r => Date.parse(r.acceptedAt)).filter(t => !Number.isNaN(t))
    const start = times.length ? new Date(Math.min(...times)) : now
    const lastSeen = times.length ? Math.max(...times, now.getTime()) : now.getTime()
    const c = (await q.query<{ id: string }>(
      `INSERT INTO campaigns (slug, client_name, name, starts_at, ends_at, status)
       VALUES ('digital-bike', 'Digital Bike', 'Digital Bike — lancement', $1, $2, 'active') RETURNING id`,
      [start.toISOString(), new Date(lastSeen + 30 * DAY).toISOString()])).rows[0]
    await seedBuiltInLogo(q)
    if (!regs.length) {
      console.log('[legacy] no registrations.jsonl: created an empty "digital-bike" campaign')
      return { imported: true as const, players: 0, wins: 0 }
    }

    // The old version allowed one email to register several times: merge by email, keep the
    // first registration date and the latest name, consent and token.
    const byEmail = new Map<string, LegacyRegistration & { allWins: LegacyRegistration['wins']; first: string }>()
    for (const r of [...regs].sort((a, b) => a.acceptedAt.localeCompare(b.acceptedAt))) {
      const email = r.email.trim().toLowerCase()
      const prev = byEmail.get(email)
      byEmail.set(email, { ...r, email, first: prev?.first ?? r.acceptedAt, allWins: [...(prev?.allWins ?? []), ...(r.wins ?? [])] })
    }

    const totalWins = [...byEmail.values()].reduce((s, r) => s + r.allWins.length, 0)
    let prizeId: string | null = null
    if (totalWins) {
      prizeId = (await q.query<{ id: string }>(
        `INSERT INTO prizes (campaign_id, name, description, stock_total, weight, sort_order, active)
         VALUES ($1, 'Lot historique', 'Gain enregistré avant le back-office.', $2, 0, 0, false) RETURNING id`,
        [c.id, totalWins])).rows[0].id
    }

    const codes = new Set<string>()
    for (const r of byEmail.values()) {
      const p = (await q.query<{ id: string }>(
        `INSERT INTO players (campaign_id, token, first_name, email, email_key, marketing_opt_in, terms_version, accepted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [c.id, UUID.test(r.token) ? r.token : randomUUID(), String(r.firstName ?? '').slice(0, 40) || 'Joueur', r.email,
          emailKey(r.email), r.marketingOptIn === true, r.termsVersion || TERMS_VERSION, r.first])).rows[0]
      for (const w of r.allWins) {
        let code = claimCode()
        while (codes.has(code)) code = claimCode()
        codes.add(code)
        await q.query(
          `INSERT INTO wins (campaign_id, player_id, play_id, prize_id, won_at, claim_code) VALUES ($1, $2, NULL, $3, $4, $5)`,
          [c.id, p.id, prizeId, w.at, code])
      }
    }
    console.log(`[legacy] imported ${byEmail.size} player(s) and ${totalWins} win(s) into "digital-bike"`)
    return { imported: true as const, players: byEmail.size, wins: totalWins }
  })
}
