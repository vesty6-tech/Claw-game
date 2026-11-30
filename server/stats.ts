import { db } from './db'
import type { CampaignRow } from './campaigns'
import { daysBetween, isDay, parisDay } from './time'

const PARIS_DAY = (col: string) => `to_char(${col} AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD')`
const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1e4) / 1e4 : 0)

/**
 * Campaign statistics over an optional range of Paris days (inclusive). Without a range: from
 * the campaign's first day to its last day, or today if it is still running.
 * Totals and series respect the range; `prizes` is stock-level and always covers the whole campaign.
 */
export async function campaignStats(c: CampaignRow, fromQ?: unknown, toQ?: unknown) {
  const today = parisDay()
  const from = isDay(fromQ) ? fromQ : parisDay(new Date(c.starts_at))
  let to = isDay(toQ) ? toQ : parisDay(new Date(c.ends_at))
  if (!isDay(toQ) && to > today && from <= today) to = today
  const range = (col: string, first: number) => `${PARIS_DAY(col)} BETWEEN $${first} AND $${first + 1}`
  const p = [c.id, from, to]

  const [players, plays, wins, byDayPlayers, byDayPlays, byDayWins, byHour, prizes] = await Promise.all([
    db().query<{ players: number; opt_ins: number }>(
      `SELECT count(*)::int AS players, count(*) FILTER (WHERE marketing_opt_in)::int AS opt_ins
       FROM players WHERE campaign_id = $1 AND ${range('accepted_at', 2)}`, p),
    db().query<{ plays: number; unique_players: number; grabs: number }>(
      `SELECT count(*)::int AS plays, count(DISTINCT player_id)::int AS unique_players, coalesce(sum(grabs), 0)::int AS grabs
       FROM plays WHERE campaign_id = $1 AND ${range('started_at', 2)}`, p),
    db().query<{ wins: number; redeemed: number }>(
      `SELECT count(*)::int AS wins, count(redeemed_at)::int AS redeemed
       FROM wins WHERE campaign_id = $1 AND ${range('won_at', 2)}`, p),
    db().query<{ day: string; n: number }>(
      `SELECT ${PARIS_DAY('accepted_at')} AS day, count(*)::int AS n FROM players
       WHERE campaign_id = $1 AND ${range('accepted_at', 2)} GROUP BY 1`, p),
    db().query<{ day: string; n: number }>(
      `SELECT ${PARIS_DAY('started_at')} AS day, count(*)::int AS n FROM plays
       WHERE campaign_id = $1 AND ${range('started_at', 2)} GROUP BY 1`, p),
    db().query<{ day: string; n: number }>(
      `SELECT ${PARIS_DAY('won_at')} AS day, count(*)::int AS n FROM wins
       WHERE campaign_id = $1 AND ${range('won_at', 2)} GROUP BY 1`, p),
    db().query<{ hour: number; n: number }>(
      `SELECT extract(hour FROM started_at AT TIME ZONE 'Europe/Paris')::int AS hour, count(*)::int AS n FROM plays
       WHERE campaign_id = $1 AND ${range('started_at', 2)} GROUP BY 1`, p),
    db().query<{ id: string; name: string; stock_total: number; won: number; redeemed: number }>(
      `SELECT pr.id, pr.name, pr.stock_total,
         (SELECT count(*)::int FROM wins w WHERE w.prize_id = pr.id) AS won,
         (SELECT count(redeemed_at)::int FROM wins w WHERE w.prize_id = pr.id) AS redeemed
       FROM prizes pr WHERE pr.campaign_id = $1 ORDER BY pr.sort_order, pr.name`, [c.id]),
  ])

  const t = { ...players.rows[0], ...plays.rows[0], ...wins.rows[0] }
  const map = (rows: { day: string; n: number }[]) => new Map(rows.map(r => [r.day, r.n]))
  const dp = map(byDayPlayers.rows), dpl = map(byDayPlays.rows), dw = map(byDayWins.rows)
  const hours = new Map(byHour.rows.map(r => [r.hour, r.n]))

  return {
    range: { from, to },
    totals: {
      players: t.players,
      optIns: t.opt_ins,
      optInRate: ratio(t.opt_ins, t.players),
      plays: t.plays,
      uniquePlayers: t.unique_players,
      grabs: t.grabs,
      wins: t.wins,
      winRate: ratio(t.wins, t.grabs),
      redeemed: t.redeemed,
    },
    byDay: from <= to
      ? daysBetween(from, to).map(date => ({ date, players: dp.get(date) ?? 0, plays: dpl.get(date) ?? 0, wins: dw.get(date) ?? 0 }))
      : [],
    byHour: Array.from({ length: 24 }, (_, hour) => ({ hour, plays: hours.get(hour) ?? 0 })),
    prizes: prizes.rows.map(r => ({
      id: r.id, name: r.name, stockTotal: r.stock_total, won: r.won, remaining: Math.max(0, r.stock_total - r.won), redeemed: r.redeemed,
    })),
  }
}
