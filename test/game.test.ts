import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { openDb, type Db } from '../server/db'
import { migrate } from '../server/migrations'
import { campaignState, listPrizes } from '../server/campaigns'
import { pickPrize, drawPrize, claimCode, type DrawCandidate } from '../server/prizes'
import { register, csvCell, playersCsv } from '../server/players'
import { bootstrapData } from '../server/legacy'
import { freshDb, makeCampaign, makePlayer } from './helpers'

let db: Db
before(async () => { db = await freshDb() })
after(async () => { await db.close() })

const DAY = 24 * 3600_000

test('campaign state: draft, archived, upcoming, live, ended', () => {
  const now = new Date('2026-12-12T13:00:00Z')
  const c = (status: 'draft' | 'active' | 'archived', s: string, e: string) => ({ status, starts_at: new Date(s), ends_at: new Date(e) })
  assert.equal(campaignState(c('draft', '2026-12-01', '2026-12-31'), now), 'draft')
  assert.equal(campaignState(c('archived', '2026-12-01', '2026-12-31'), now), 'archived')
  assert.equal(campaignState(c('active', '2026-12-12T14:00:00Z', '2026-12-31'), now), 'upcoming')
  assert.equal(campaignState(c('active', '2026-12-12T13:00:00Z', '2026-12-31'), now), 'live')
  assert.equal(campaignState(c('active', '2026-12-01', '2026-12-12T13:00:00Z'), now), 'ended')
})

test('pickPrize: respects win probability, stock, daily cap and weights', () => {
  const cands: DrawCandidate[] = [
    { id: 'a', name: 'A', description: '', weight: 3, remaining: 100, dailyLeft: null },
    { id: 'b', name: 'B', description: '', weight: 1, remaining: 100, dailyLeft: 5 },
    { id: 'none', name: 'Épuisé', description: '', weight: 50, remaining: 0, dailyLeft: null },
    { id: 'cap', name: 'Plafonné', description: '', weight: 50, remaining: 10, dailyLeft: 0 },
  ]
  assert.equal(pickPrize(0, cands), null)
  const counts: Record<string, number> = {}
  const N = 20000
  for (let i = 0; i < N; i++) {
    const p = pickPrize(1, cands)
    assert.ok(p)
    counts[p.id] = (counts[p.id] ?? 0) + 1
  }
  assert.equal(counts.none, undefined, 'out-of-stock prize drawn')
  assert.equal(counts.cap, undefined, 'capped prize drawn')
  const shareA = counts.a / N
  assert.ok(shareA > 0.72 && shareA < 0.78, `weight 3:1 should give ~75 %, got ${shareA}`)

  let wins = 0
  for (let i = 0; i < N; i++) if (pickPrize(0.3, cands)) wins++
  assert.ok(Math.abs(wins / N - 0.3) < 0.02, `win rate ~30 %, got ${wins / N}`)

  assert.equal(pickPrize(1, cands.slice(2)), null, 'nothing drawable → no gift')
})

test('claim codes: 6 unambiguous characters', () => {
  for (let i = 0; i < 500; i++) assert.match(claimCode(), /^[A-HJKMNP-Z2-9]{6}$/)
})

test('drawPrize: concurrent draws never exceed stock', async () => {
  const c = await makeCampaign({ prizes: [
    { name: 'Gourde', stockTotal: 5, weight: 1 },
    { name: 'Casquette', stockTotal: 3, weight: 1 },
  ] })
  // One gift per person: 60 different people grabbing at once.
  const players = await Promise.all(Array.from({ length: 60 }, () => makePlayer(c.id)))
  const results = await Promise.all(players.map(p => drawPrize({ campaignId: c.id, playerId: p.id, playId: null })))
  const won = results.filter(Boolean)
  assert.equal(won.length, 8, 'exactly the 8 units in stock are given')
  const prizes = await listPrizes(c.id)
  for (const p of prizes) assert.equal(p.won, p.stock_total, `${p.name} over-allocated`)
  const codes = new Set(won.map(w => w!.claimCode))
  assert.equal(codes.size, 8, 'claim codes unique')
})

test('drawPrize: daily cap resets the next Paris day; grabs counted on the play', async () => {
  const c = await makeCampaign({ prizes: [{ name: 'Tee-shirt', stockTotal: 10, weight: 1, dailyCap: 2 }] })
  const day1 = new Date('2026-12-12T10:00:00Z'), day2 = new Date(day1.getTime() + DAY)
  const drawDay = async (day: Date) => {
    const out = []
    for (let i = 0; i < 5; i++) out.push(await drawPrize({ campaignId: c.id, playerId: (await makePlayer(c.id)).id, playId: null }, Math.random, day))
    return out.filter(Boolean).length
  }
  assert.equal(await drawDay(day1), 2)
  assert.equal(await drawDay(day2), 2)

  // Every ball brought up counts as a grab on the play, gift or not.
  const p = await makePlayer(c.id)
  const play = (await db.query<{ id: string }>('INSERT INTO plays (campaign_id, player_id) VALUES ($1, $2) RETURNING id', [c.id, p.id])).rows[0]
  for (let i = 0; i < 3; i++) await drawPrize({ campaignId: c.id, playerId: p.id, playId: play.id }, Math.random, day2)
  const g = (await db.query<{ grabs: number }>('SELECT grabs FROM plays WHERE id = $1', [play.id])).rows[0]
  assert.equal(g.grabs, 3)
})

test('registration: refused unless the campaign is live; same email = same player', async () => {
  const body = { firstName: 'Léa', email: 'Lea@Example.com', acceptTerms: true, marketingOptIn: false }
  const upcoming = await makeCampaign({ startsAt: new Date(Date.now() + DAY).toISOString(), endsAt: new Date(Date.now() + 2 * DAY).toISOString() })
  const ended = await makeCampaign({ startsAt: new Date(Date.now() - 2 * DAY).toISOString(), endsAt: new Date(Date.now() - DAY).toISOString() })
  const draft = await makeCampaign({ status: 'draft' })
  const live = await makeCampaign()

  const ru = await register(upcoming.slug, body)
  assert.equal(ru.ok, false)
  assert.match((ru as { error: string }).error, /ouvre le/)
  const re = await register(ended.slug, body)
  assert.equal(re.ok, false)
  assert.match((re as { error: string }).error, /terminé/)
  const rd = await register(draft.slug, body)
  assert.equal(rd.ok, false)
  assert.equal((rd as { status: number }).status, 404)

  const a = await register(live.slug, body)
  const b = await register(live.slug, { ...body, firstName: 'Léa B', marketingOptIn: true })
  assert.ok(a.ok && b.ok)
  assert.equal(a.token, b.token)
  assert.equal(b.firstName, 'Léa B')
  const rows = (await db.query<{ email: string; marketing_opt_in: boolean }>('SELECT email, marketing_opt_in FROM players WHERE campaign_id = $1', [live.id])).rows
  assert.deepEqual(rows, [{ email: 'lea@example.com', marketing_opt_in: true }])
})

test('CSV: formula injection is neutralised, BOM and ; separator', async () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`)
  assert.equal(csvCell('+33 6'), `"'+33 6"`)
  assert.equal(csvCell('-1'), `"'-1"`)
  assert.equal(csvCell('@SUM(A1)'), `"'@SUM(A1)"`)
  assert.equal(csvCell('Léa'), '"Léa"')

  const c = await makeCampaign({ prizes: [{ name: '=cmd|calc', stockTotal: 1 }] })
  await register(c.slug, { firstName: '=1+1', email: 'evil@ex.com', acceptTerms: true, marketingOptIn: true })
  await register(c.slug, { firstName: 'Bob', email: 'bob@ex.com', acceptTerms: true, marketingOptIn: false })
  const p = (await db.query<{ id: string }>(`SELECT id FROM players WHERE email = 'evil@ex.com'`)).rows[0]
  await drawPrize({ campaignId: c.id, playerId: p.id, playId: null })
  const csv = await playersCsv(c.id, false)
  assert.ok(csv.startsWith('﻿"prenom";"email";"offres_acceptees";"inscrit_le";"parties";"gains";"lots"'))
  assert.ok(csv.includes(`"'=1+1";"evil@ex.com";"oui"`))
  assert.match(csv, /"'=cmd\|calc \([A-Z2-9]{6}\)"/)
  const optIn = await playersCsv(c.id, true)
  assert.ok(!optIn.includes('bob@ex.com') && optIn.includes('evil@ex.com'))
})

test('legacy import: registrations.jsonl becomes campaign digital-bike', async () => {
  const other = await openDb({}) // a fresh database with no campaign
  await migrate(other)
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-legacy-'))
    const t1 = '11111111-1111-4111-8111-111111111111', t2 = '22222222-2222-4222-8222-222222222222'
    const lines = [
      { id: 'a', token: t1, firstName: 'Ana', email: 'ana@ex.com', marketingOptIn: true, termsVersion: '2026-11-28', acceptedAt: '2026-11-28T10:00:00Z', wins: [] },
      { id: 'a', token: t1, firstName: 'Ana', email: 'ana@ex.com', marketingOptIn: true, termsVersion: '2026-11-28', acceptedAt: '2026-11-28T10:00:00Z', wins: [{ at: '2026-11-28T10:05:00Z', color: '#c8a46a', kind: 'ball' }] },
      { id: 'b', token: t2, firstName: 'Ben', email: 'BEN@ex.com', marketingOptIn: false, termsVersion: '2026-11-28', acceptedAt: '2026-11-29T09:00:00Z', wins: [] },
    ]
    fs.writeFileSync(path.join(dir, 'registrations.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n{"torn')
    const out = await bootstrapData(other, dir)
    assert.deepEqual(out, { imported: true, players: 2, wins: 1 })
    const c = (await other.query<{ id: string; status: string }>(`SELECT id, status FROM campaigns WHERE slug = 'digital-bike'`)).rows[0]
    assert.equal(c.status, 'active')
    const players = (await other.query<{ email: string; token: string }>('SELECT email, token FROM players ORDER BY email')).rows
    assert.deepEqual(players.map(p => p.email), ['ana@ex.com', 'ben@ex.com'])
    assert.equal(players[0].token, t1, 'old phones keep their token')
    const w = (await other.query<{ name: string }>('SELECT pr.name FROM wins w JOIN prizes pr ON pr.id = w.prize_id')).rows
    assert.deepEqual(w, [{ name: 'Lot historique' }])
    assert.deepEqual(await bootstrapData(other, dir), { imported: false }, 'runs once')
  } finally {
    await other.close()
  }
})
