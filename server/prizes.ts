import { randomInt } from 'crypto'
import { db, type Queryable } from './db'
import { parisDay } from './time'

export interface DrawCandidate {
  id: string
  name: string
  description: string
  weight: number
  remaining: number
  /** null = no daily cap */
  dailyLeft: number | null
}

export interface DrawResult {
  winId: string
  prize: { id: string; name: string; description: string }
  claimCode: string
}

// No 0/O, 1/I/L: codes are read aloud at a stand.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export function claimCode(rand: (n: number) => number = randomInt) {
  let s = ''
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[rand(CODE_ALPHABET.length)]
  return s
}

/**
 * Pure draw: does this grab win, and which prize. `rand()` returns [0, 1).
 * Only prizes with stock left, under their daily cap and with weight > 0 can come out,
 * picked proportionally to weight.
 */
export function pickPrize(winProbability: number, candidates: DrawCandidate[], rand: () => number = Math.random) {
  if (!(rand() < winProbability)) return null
  const pool = candidates.filter(c => c.weight > 0 && c.remaining > 0 && (c.dailyLeft === null || c.dailyLeft > 0))
  const total = pool.reduce((s, c) => s + c.weight, 0)
  if (total <= 0) return null
  let roll = rand() * total
  for (const c of pool) {
    roll -= c.weight
    if (roll < 0) return c
  }
  return pool[pool.length - 1]
}

/**
 * Draw for one ball brought up, and record it. One transaction that locks the campaign row,
 * so concurrent draws of the same campaign (3 claws, several screens, several server
 * processes) run one after the other and stock / daily caps can never be exceeded.
 * Also counts the grab on the play. A player who already won gets nothing more.
 */
export async function drawPrize(
  args: { campaignId: string; playerId: string; playId: string | null; unlimited?: boolean },
  rand: () => number = Math.random,
  now = new Date(),
): Promise<DrawResult | null> {
  return db().tx(async q => {
    const c = (await q.query<{ win_probability: number }>(
      'SELECT win_probability FROM campaigns WHERE id = $1 FOR UPDATE', [args.campaignId])).rows[0]
    if (!c) return null
    if (args.playId) await q.query('UPDATE plays SET grabs = grabs + 1 WHERE id = $1', [args.playId])
    // One gift per person and campaign; checked under the campaign lock, so it holds even if the
    // same player plays from two phones at once.
    // Test addresses (UNLIMITED_EMAILS) may win again.
    if (!args.unlimited) {
      const already = await q.query('SELECT 1 FROM wins WHERE campaign_id = $1 AND player_id = $2 LIMIT 1', [args.campaignId, args.playerId])
      if (already.rows.length) return null
    }

    const candidates = await loadCandidates(q, args.campaignId, now)
    const picked = pickPrize(c.win_probability, candidates, rand)
    if (!picked) return null

    for (let attempt = 0; ; attempt++) {
      const code = claimCode()
      const exists = await q.query('SELECT 1 FROM wins WHERE campaign_id = $1 AND claim_code = $2', [args.campaignId, code])
      if (exists.rows.length && attempt < 20) continue
      const w = (await q.query<{ id: string }>(
        `INSERT INTO wins (campaign_id, player_id, play_id, prize_id, won_at, claim_code)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [args.campaignId, args.playerId, args.playId, picked.id, now.toISOString(), code])).rows[0]
      return { winId: w.id, prize: { id: picked.id, name: picked.name, description: picked.description }, claimCode: code }
    }
  })
}

async function loadCandidates(q: Queryable, campaignId: string, now: Date): Promise<DrawCandidate[]> {
  const today = parisDay(now)
  const r = await q.query<{
    id: string; name: string; description: string; weight: number; stock_total: number; daily_cap: number | null
    won: number; won_today: number
  }>(`
    SELECT p.id, p.name, p.description, p.weight, p.stock_total, p.daily_cap,
      (SELECT count(*)::int FROM wins w WHERE w.prize_id = p.id) AS won,
      (SELECT count(*)::int FROM wins w WHERE w.prize_id = p.id
         AND to_char(w.won_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD') = $2) AS won_today
    FROM prizes p WHERE p.campaign_id = $1 AND p.active ORDER BY p.sort_order`, [campaignId, today])
  return r.rows.map(p => ({
    id: p.id,
    name: p.name,
    description: p.description,
    weight: p.weight,
    remaining: p.stock_total - p.won,
    dailyLeft: p.daily_cap === null ? null : p.daily_cap - p.won_today,
  }))
}
