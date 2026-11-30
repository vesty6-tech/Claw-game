import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'net'
import { io as connect, type Socket } from 'socket.io-client'
import type { Db } from '../server/db'
import { createApp } from '../server/app'
import { drawPrize } from '../server/prizes'
import { freshDb, makeCampaign } from './helpers'

// Short turns so timeouts happen within the test.
const TURN = 0.6

let db: Db
let base = ''
let close: () => Promise<void>
const sockets: Socket[] = []

before(async () => {
  db = await freshDb()
  const { httpServer, io, rooms } = createApp({ distDir: '/nonexistent', turnSeconds: TURN })
  await new Promise<void>(r => httpServer.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`
  close = async () => { for (const s of sockets) s.disconnect(); rooms.stopAll(); io.close(); await db.close() }
})
after(async () => { await close() })

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function signUp(slug: string, email: string) {
  const r = await fetch(`${base}/api/campaigns/${slug}/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ firstName: 'Test', email, acceptTerms: true }),
  })
  return (await r.json()) as { token: string }
}

/** A phone that records every event it receives (except the 60 fps state). */
function phone(slug: string, token: string) {
  const events: string[] = []
  const s = connect(base, { query: { type: 'controller', campaign: slug, token }, transports: ['websocket'], reconnection: false })
  s.onAny(ev => { if (ev !== 'state' && ev !== 'prizes') events.push(ev) })
  sockets.push(s)
  const waitFor = async (ev: string, ms = 4000) => {
    const t0 = Date.now()
    while (!events.includes(ev)) {
      if (Date.now() - t0 > ms) throw new Error(`no "${ev}" (got ${events.join(', ')})`)
      await sleep(20)
    }
  }
  return { s, events, waitFor, count: (ev: string) => events.filter(e => e === ev).length }
}

const plays = async (campaignId: string) =>
  (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM plays WHERE campaign_id = $1', [campaignId])).rows[0].n

test('an untouched turn is not a play and ends on "Rejouer", without requeue', async () => {
  const c = await makeCampaign()
  const { token } = await signUp(c.slug, 'idle@ex.com')
  const p = phone(c.slug, token)
  await p.waitFor('assigned')
  await p.waitFor('time_up')
  await sleep(TURN * 3 * 1000)
  assert.equal(p.count('assigned'), 1, 'not recycled into new turns')
  assert.equal(p.count('queue_position'), 0, 'not requeued automatically')
  assert.equal(p.count('time_up'), 1)
  assert.equal(await plays(c.id), 0, 'idle turn not counted')

  p.s.emit('requeue')
  await sleep(300)
  assert.equal(p.count('assigned'), 2, '"Rejouer" brings the player back')
})

test('a turn counts once the player moves; an active player alone keeps playing, then idles out', async () => {
  const c = await makeCampaign()
  const { token } = await signUp(c.slug, 'active@ex.com')
  const p = phone(c.slug, token)
  await p.waitFor('assigned')
  p.s.emit('move', { dir: 'left' })
  await sleep(50)
  p.s.emit('move', { dir: 'stop' })
  await sleep(TURN * 1000 + 300) // first turn ends: rolls over since nobody waits
  assert.equal(p.count('time_up'), 0)
  assert.equal(await plays(c.id), 1)
  await p.waitFor('time_up') // the untouched second turn ends the session
  assert.equal(await plays(c.id), 1, 'the untouched second turn is not a play')
  const row = (await db.query<{ ended_at: Date | null; result: string }>('SELECT ended_at, result FROM plays WHERE campaign_id = $1', [c.id])).rows[0]
  assert.ok(row.ended_at)
  assert.equal(row.result, 'no_grab')
})

test('daily limit counts real plays only', async () => {
  const c = await makeCampaign({ maxPlaysPerPlayerPerDay: 1 })
  const { token } = await signUp(c.slug, 'limit@ex.com')
  const p = phone(c.slug, token)
  await p.waitFor('assigned')
  await p.waitFor('time_up') // idle turn: free
  p.s.emit('requeue')
  await sleep(200)
  assert.equal(p.count('assigned'), 2, 'an idle turn did not use the daily play')
  p.s.emit('move', { dir: 'right' })
  await p.waitFor('limit_reached')
  assert.equal(await plays(c.id), 1)
  p.s.emit('requeue')
  await sleep(200)
  assert.equal(p.count('assigned'), 2, 'no further turn once the limit is used')
})

test('with someone waiting, the active player gets "Rejouer" and the next one plays', async () => {
  const c = await makeCampaign()
  const tokens = await Promise.all([1, 2, 3, 4].map(i => signUp(c.slug, `q${i}@ex.com`)))
  const phones = tokens.map(t => phone(c.slug, t.token))
  await Promise.all(phones.slice(0, 3).map(p => p.waitFor('assigned')))
  await phones[3].waitFor('queue_position')
  phones[0].s.emit('move', { dir: 'left' })
  await phones[3].waitFor('assigned')
  await phones[0].waitFor('time_up')
  await sleep(200)
  assert.equal(phones[0].count('queue_position'), 0, 'the timed-out player is not requeued')
})

test('GET /api/campaigns/:slug/me/wins returns the player\'s own gifts', async () => {
  const c = await makeCampaign({ prizes: [{ name: 'Gourde', description: 'Inox', stockTotal: 5 }] })
  const other = await makeCampaign()
  const { token } = await signUp(c.slug, 'winner@ex.com')
  const otherToken = (await signUp(other.slug, 'winner@ex.com')).token
  const player = (await db.query<{ id: string }>('SELECT id FROM players WHERE token = $1', [token])).rows[0]
  const won = await drawPrize({ campaignId: c.id, playerId: player.id, playId: null })
  assert.ok(won)

  const url = `${base}/api/campaigns/${c.slug}/me/wins`
  const ok = await fetch(url, { headers: { 'X-Player-Token': token } })
  assert.equal(ok.status, 200)
  const body = await ok.json()
  assert.equal(body.wins.length, 1)
  assert.deepEqual({ ...body.wins[0], wonAt: undefined }, { prizeName: 'Gourde', description: 'Inox', claimCode: won.claimCode, wonAt: undefined, redeemedAt: null })
  assert.equal((await fetch(url, { headers: { authorization: `Bearer ${token}` } })).status, 200)
  assert.equal((await fetch(url)).status, 401)
  assert.equal((await fetch(url, { headers: { 'X-Player-Token': otherToken } })).status, 401, 'token of another campaign')
})

test('a screen waiting for the opening flips to live at the start time', async () => {
  const startsAt = new Date(Date.now() + 1200)
  const c = await makeCampaign({ startsAt: startsAt.toISOString(), endsAt: new Date(Date.now() + 3600_000).toISOString() })
  const states: { state: string; at: number }[] = []
  const screen = connect(base, { query: { type: 'screen', campaign: c.slug }, transports: ['websocket'], reconnection: false })
  sockets.push(screen)
  screen.on('campaign', (info: { state: string }) => states.push({ state: info.state, at: Date.now() }))
  const t0 = Date.now()
  while (!states.some(s => s.state === 'live') && Date.now() - t0 < 4000) await sleep(20)
  assert.equal(states[0]?.state, 'upcoming')
  const live = states.find(s => s.state === 'live')
  assert.ok(live, 'switched to live without waiting for the 10 s refresh')
  assert.ok(live.at >= startsAt.getTime() && live.at - startsAt.getTime() < 1000, `flipped ${live.at - startsAt.getTime()} ms after the start`)
})
