import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'net'
import { io as connect, type Socket } from 'socket.io-client'
import type { Db } from '../server/db'
import { createApp } from '../server/app'
import type { Rooms } from '../server/rooms'
import { SliceRoom } from '../server/sliceRoom'
import { ASPECT, G, findSlashHits, isGone, positionAt, tossObject, type SliceObject } from '../server/slice'
import { freshDb, makeCampaign } from './helpers'

// ---- Slash geometry (pure) ----

const ball = (over: Partial<SliceObject> = {}): SliceObject =>
  ({ id: 1, kind: 'pearl', x0: 0.5, y0: 0.5, vx: 0, vy: 0, r: 0.04, t0: 0, ...over })

test('slash geometry: a fast segment through the object at that time cuts it', () => {
  const o = ball({ y0: 0.2, vy: 1.2 }) // rising: y(0.25 s) = 0.2 + 0.3 − 0.05 = 0.45
  const at = 250
  const y = positionAt(o, at).y
  assert.ok(Math.abs(y - 0.45) < 1e-9)
  const r = findSlashHits({ x: 0.42, y, t: at - 30 }, { x: 0.58, y, t: at }, [o])
  assert.ok(r)
  assert.equal(r.hits.length, 1)
  assert.equal(r.hits[0].object.id, 1)
  assert.ok(Math.abs(r.angle) < 1e-9, 'left to right = angle 0')
  // Same blade, but at a time the object is elsewhere (still low).
  const early = findSlashHits({ x: 0.42, y, t: 0 }, { x: 0.58, y, t: 30 }, [o])
  assert.deepEqual(early?.hits, [])
})

test('slash geometry: too slow is no cut', () => {
  const o = ball()
  // 0.16 × 16/9 ≈ 0.28 stage heights in 300 ms ≈ 0.95 / s < 1.2 / s
  const r = findSlashHits({ x: 0.42, y: 0.5, t: 0 }, { x: 0.58, y: 0.5, t: 300 }, [o])
  assert.equal(r, null)
})

test('slash geometry: a segment longer than 0.5 stage heights is a reposition', () => {
  const o = ball()
  // 0.3 × 16/9 ≈ 0.53 > 0.5: teleport, whatever the speed
  assert.equal(findSlashHits({ x: 0.35, y: 0.5, t: 0 }, { x: 0.65, y: 0.5, t: 20 }, [o]), null)
  // Vertical 0.45 is fine (y is already in stage heights)
  assert.equal(findSlashHits({ x: 0.5, y: 0.3, t: 0 }, { x: 0.5, y: 0.75, t: 20 }, [o])?.hits.length, 1)
})

test('slash geometry: radius in stage heights, x aspect-corrected', () => {
  const o = ball({ r: 0.04 })
  // A vertical blade 0.04 stage heights to the right of the centre (+ tolerance 0.01) cuts…
  const dx = 0.045 / ASPECT
  assert.equal(findSlashHits({ x: 0.5 + dx, y: 0.3, t: 0 }, { x: 0.5 + dx, y: 0.7, t: 40 }, [o])?.hits.length, 1)
  // …0.06 stage heights away does not (it would in uncorrected units: 0.06 / ASPECT < 0.05).
  const far = 0.06 / ASPECT
  assert.equal(findSlashHits({ x: 0.5 + far, y: 0.3, t: 0 }, { x: 0.5 + far, y: 0.7, t: 40 }, [o])?.hits.length, 0)
})

test('slash geometry: an object that has fallen back is gone', () => {
  const o = tossObject(1, 'gold', 0, () => 0.5)
  const flight = (2 * o.vy / G) * 1000
  assert.equal(isGone(o, 10), false, 'rising from below the edge is not gone')
  assert.equal(isGone(o, flight / 2), false)
  const late = flight + 200
  assert.equal(isGone(o, late), true)
  const p = positionAt(o, late)
  const r = findSlashHits({ x: p.x - 0.05, y: p.y, t: late - 20 }, { x: p.x + 0.05, y: p.y, t: late }, [o])
  assert.deepEqual(r?.hits, [], 'no cut once fallen, even right on it')
})

// ---- Slice room over sockets ----

const ROUND = 1.5

let db: Db
let base = ''
let rooms: Rooms
let close: () => Promise<void>
const sockets: Socket[] = []

before(async () => {
  db = await freshDb()
  const app = createApp({ distDir: '/nonexistent', roundSeconds: ROUND, slice: { autoSpawn: false } })
  rooms = app.rooms
  await new Promise<void>(r => app.httpServer.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(app.httpServer.address() as AddressInfo).port}`
  close = async () => { for (const s of sockets) s.disconnect(); rooms.stopAll(); app.io.close(); await db.close() }
})
after(async () => { await close() })

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function signUp(slug: string, email: string) {
  const r = await fetch(`${base}/api/campaigns/${slug}/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ firstName: email.split('@')[0], email, acceptTerms: true }),
  })
  return ((await r.json()) as { token: string }).token
}

type Ev = { ev: string; arg: any } // eslint-disable-line @typescript-eslint/no-explicit-any

function client(query: Record<string, string>) {
  const events: Ev[] = []
  const s = connect(base, { query, transports: ['websocket'], reconnection: false })
  s.onAny((ev, arg) => events.push({ ev, arg }))
  sockets.push(s)
  const all = (ev: string) => events.filter(e => e.ev === ev).map(e => e.arg)
  const waitFor = async (ev: string, pred: (a: any) => boolean = () => true, ms = 4000) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const t0 = Date.now()
    for (;;) {
      const hit = events.find(e => e.ev === ev && pred(e.arg))
      if (hit) return hit.arg
      if (Date.now() - t0 > ms) throw new Error(`no "${ev}" (got ${[...new Set(events.map(e => e.ev))].join(', ')})`)
      await sleep(15)
    }
  }
  return { s, events, all, waitFor }
}

const phone = (slug: string, token: string) => client({ type: 'controller', campaign: slug, token })
const screen = (slug: string) => client({ type: 'screen', campaign: slug })
const roomOf = (id: string) => rooms.get(id) as SliceRoom

/** A horizontal blade through the object where it is now: 3 samples 30 ms apart. */
async function slash(p: { s: Socket }, o: SliceObject) {
  const xs = [-0.09, 0, 0.09]
  for (const dx of xs) {
    const { x, y } = positionAt(o, Date.now())
    p.s.emit('aim', { x: x + dx, y })
    await sleep(30)
  }
}

const plays = async (campaignId: string) =>
  (await db.query<{ n: number; grabs: number }>('SELECT count(*)::int AS n, coalesce(sum(grabs), 0)::int AS grabs FROM plays WHERE campaign_id = $1', [campaignId])).rows[0]

/** Near its apex for the next second: barely moves while the blade goes through. */
const floating = { x0: 0.5, y0: 0.5, vx: 0, vy: 0.4, r: 0.045 }

test('slice room: config on join, first blade wins, score in state, blades only to screens', async () => {
  const c = await makeCampaign({ gameType: 'slice' })
  assert.equal(c.game_type, 'slice')
  const tv = screen(c.slug)
  const cfg = await tv.waitFor('slice_config')
  assert.deepEqual(Object.keys(cfg).sort(), ['G', 'now', 'roundSeconds', 'slashSpeed'])
  assert.equal(cfg.roundSeconds, ROUND)
  assert.ok(Math.abs(cfg.now - Date.now()) < 1000)
  assert.equal((await tv.waitFor('campaign')).gameType, 'slice')

  const a = phone(c.slug, await signUp(c.slug, 'ana@ex.com'))
  const b = phone(c.slug, await signUp(c.slug, 'bob@ex.com'))
  const sa = (await a.waitFor('assigned')).slot
  const sb = (await b.waitFor('assigned')).slot
  await a.waitFor('slice_config')

  const [o] = roomOf(c.id).inject([{ kind: 'pearl', ...floating }])
  const spawn = await tv.waitFor('slice_spawn')
  assert.deepEqual(spawn.objects[0], o)
  assert.deepEqual(Object.keys(o).sort(), ['id', 'kind', 'r', 't0', 'vx', 'vy', 'x0', 'y0'])

  await slash(a, o)
  await slash(b, o)
  const hit = await tv.waitFor('slice_hit')
  assert.equal(hit.id, o.id)
  assert.equal(hit.slot, sa)
  assert.equal(hit.kind, 'pearl')
  assert.equal(hit.points, 1)
  assert.ok(Math.abs(hit.angle) < 0.2, 'left-to-right blade')
  assert.deepEqual(Object.keys(hit).sort(), ['angle', 'id', 'kind', 'points', 'slot', 't', 'x', 'y'])
  await sleep(150)
  assert.equal(tv.all('slice_hit').length, 1, 'only the first blade gets it')
  assert.equal(b.all('slice_hit').length, 1, 'the room sees the hit')

  const st = await tv.waitFor('state', s => s.players.some((p: { slot: number; score: number }) => p.slot === sa && p.score === 1))
  assert.equal(st.players.find((p: { slot: number }) => p.slot === sb).score, 0)
  assert.equal(st.playerCount, 2)
  assert.deepEqual(Object.keys(st.players[0]).sort(), ['combo', 'name', 'score', 'slot', 'timeLeft'])

  const blades = tv.all('blade')
  assert.ok(blades.length >= 4, 'screens get the blades')
  assert.deepEqual(Object.keys(blades[0]).sort(), ['slot', 't', 'x', 'y'])
  assert.equal(a.all('blade').length, 0, 'phones do not')
  assert.equal((await plays(c.id)).n, 2, 'both turns are plays once aimed')

  // An onyx costs 3 points, floor 0, and resets the combo.
  const [onyx] = roomOf(c.id).inject([{ kind: 'onyx', ...floating }])
  await slash(a, onyx)
  const oh = await tv.waitFor('slice_hit', h => h.id === onyx.id)
  assert.equal(oh.points, -3)
  await tv.waitFor('state', s => s.players.some((p: { slot: number; score: number; combo: number }) => p.slot === sa && p.score === 0 && p.combo === 0))
  for (const s of [a, b, tv]) s.s.disconnect()
})

test('slice room: an untouched round ends on time_up and is not a play', async () => {
  const c = await makeCampaign({ gameType: 'slice' })
  const p = phone(c.slug, await signUp(c.slug, 'idle@ex.com'))
  await p.waitFor('assigned')
  await p.waitFor('time_up')
  await sleep(ROUND * 1000)
  assert.equal(p.all('assigned').length, 1, 'not recycled')
  assert.equal(p.all('queue_position').length, 0, 'not requeued')
  assert.equal((await plays(c.id)).n, 0)
  p.s.emit('requeue')
  await p.waitFor('assigned', () => p.all('assigned').length === 2)
  p.s.disconnect()
})

test('slice room: cutting a joyau draws the gift; a won gift ends the participation', async () => {
  const c = await makeCampaign({ gameType: 'slice', winProbability: 1, prizes: [{ name: 'Bracelet', description: 'Or', stockTotal: 5 }] })
  const tv = screen(c.slug)
  const a = phone(c.slug, await signUp(c.slug, 'gem@ex.com'))
  const b = phone(c.slug, await signUp(c.slug, 'other@ex.com'))
  const slot = (await a.waitFor('assigned')).slot
  await b.waitFor('assigned')
  await tv.waitFor('slice_config')

  const [j] = roomOf(c.id).inject([{ kind: 'joyau', ...floating }])
  await slash(a, j)
  const hit = await tv.waitFor('slice_hit')
  assert.equal(hit.kind, 'joyau')
  assert.equal(hit.points, 5)

  const res = await a.waitFor('result')
  assert.equal(res.gift.name, 'Bracelet')
  assert.match(res.claimCode, /^[A-HJKMNP-Z2-9]{6}$/)
  const win = await tv.waitFor('win')
  assert.deepEqual(win, { slot, name: 'gem', score: 5, gift: { name: 'Bracelet' } })
  assert.ok(!JSON.stringify(win).includes(res.claimCode), 'no claim code in the broadcast')
  await sleep(100)
  assert.equal(b.all('result').length, 0, 'result only to the winner\'s phone')

  assert.deepEqual(await a.waitFor('limit_reached'), { reason: 'won', max: 1 })
  assert.equal(a.all('time_up').length, 0)
  a.s.emit('requeue')
  await sleep(150)
  assert.equal(a.all('assigned').length, 1, 'no new turn after the gift')

  const st = await plays(c.id)
  assert.equal(st.grabs, 1, 'a cut joyau is one grab')
  const w = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM wins WHERE campaign_id = $1 AND play_id IS NOT NULL', [c.id])).rows[0]
  assert.equal(w.n, 1, 'the win is tied to the play')
  for (const s of [a, b, tv]) s.s.disconnect()
})

test('slice room: objects that fall back are announced gone', async () => {
  const c = await makeCampaign({ gameType: 'slice' })
  const tv = screen(c.slug)
  await tv.waitFor('slice_config')
  const [o] = roomOf(c.id).inject([{ kind: 'chrome', x0: 0.5, y0: 0.1, vx: 0, vy: 0, r: 0.04 }])
  // Falls 0.14 in sqrt(2·0.14/1.6) ≈ 0.42 s
  const gone = await tv.waitFor('slice_gone', g => g.ids.includes(o.id), 2000)
  assert.deepEqual(gone, { ids: [o.id] })
  assert.equal(roomOf(c.id).liveObjects.length, 0)
  tv.s.disconnect()
})

test('slice room: points stay fixed when a combo grows', async () => {
  const c = await makeCampaign({ gameType: 'slice' })
  const tv = screen(c.slug)
  const p = phone(c.slug, await signUp(c.slug, 'combo@ex.com'))
  await p.waitFor('assigned')
  for (const kind of ['pearl', 'gold', 'chrome'] as const) {
    const [o] = roomOf(c.id).inject([{ kind, ...floating }])
    await slash(p, o)
    assert.equal((await tv.waitFor('slice_hit', h => h.id === o.id)).points, 1)
  }
  const state = await tv.waitFor('state', s => s.players.some((v: { score: number; combo: number }) => v.score === 3 && v.combo === 3))
  assert.equal(state.players[0].score, 3)
  p.s.disconnect(); tv.s.disconnect()
})

test('slice room: two phones of one person share the total play cap', async () => {
  const c = await makeCampaign({ gameType: 'slice', maxPlaysPerPlayer: 1 })
  const token = await signUp(c.slug, 'same@ex.com')
  const a = phone(c.slug, token), b = phone(c.slug, token)
  await a.waitFor('assigned'); await b.waitFor('assigned')
  a.s.emit('aim', { x: 0.4, y: 0.5 })
  await sleep(50)
  b.s.emit('aim', { x: 0.4, y: 0.5 })
  assert.deepEqual(await b.waitFor('limit_reached'), { reason: 'total', max: 1 })
  await sleep(60)
  assert.equal((await plays(c.id)).n, 1)
  a.s.disconnect(); b.s.disconnect()
})

test('a game type switch retires the old room and new screens join Éclats', async () => {
  const c = await makeCampaign()
  const tv = screen(c.slug)
  assert.equal((await tv.waitFor('campaign')).gameType, 'claw')
  assert.equal(rooms.get(c.id)?.gameType, 'claw')
  const disconnected = new Promise<void>(resolve => tv.s.once('disconnect', () => resolve()))
  await db.query("UPDATE campaigns SET game_type = 'slice' WHERE id = $1", [c.id])
  rooms.refresh(c.id)
  await tv.waitFor('campaign', v => v.gameType === 'slice')
  await disconnected
  const next = screen(c.slug)
  await next.waitFor('slice_config')
  assert.equal(rooms.get(c.id)?.gameType, 'slice')
  next.s.disconnect()
})
