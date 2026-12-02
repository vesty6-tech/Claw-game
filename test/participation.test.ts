import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'net'
import { io as connect } from 'socket.io-client'
import type { Db } from '../server/db'
import { createApp } from '../server/app'
import { emailKey, isDisposable } from '../server/email'
import { drawPrize } from '../server/prizes'
import { register } from '../server/players'
import { freshDb, makeCampaign } from './helpers'

let db: Db
let base = ''
let close: () => Promise<void>

before(async () => {
  db = await freshDb()
  const { httpServer, io, rooms } = createApp({ distDir: '/nonexistent', turnSeconds: 0.6 })
  await new Promise<void>(r => httpServer.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`
  close = async () => { rooms.stopAll(); io.close(); await db.close() }
})
after(async () => { await close() })

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const person = (email: string, extra: Record<string, unknown> = {}) => ({ firstName: 'Léa', email, acceptTerms: true, ...extra })

test('email variants collapse to one mailbox', () => {
  assert.equal(emailKey('Jean.Dupont+promo@GoogleMail.com'), 'jeandupont@gmail.com')
  assert.equal(emailKey('j.e.a.n.dupont@gmail.com'), 'jeandupont@gmail.com')
  assert.equal(emailKey('lea+2@outlook.fr'), 'lea@outlook.fr')
  assert.equal(emailKey('jean.dupont@orange.fr'), 'jean.dupont@orange.fr', 'dots matter outside Gmail')
})

test('throwaway mailboxes are refused', async () => {
  assert.ok(isDisposable('x@yopmail.com'))
  assert.ok(isDisposable('x@mail.yopmail.fr'))
  assert.ok(!isDisposable('x@gmail.com'))
  const c = await makeCampaign()
  const r = await register(c.slug, person('lea@yopmail.com'))
  assert.equal(r.ok, false)
  assert.match((r as { error: string }).error, /jetables/)
})

test('an email variant is the same player; a phone cannot sign up a second address', async () => {
  const c = await makeCampaign()
  const a = await register(c.slug, person('lea.martin@gmail.com'), { deviceIds: ['phone-aaaa-1111'] })
  const b = await register(c.slug, person('leamartin+bis@gmail.com'), { deviceIds: ['phone-bbbb-2222'] })
  assert.ok(a.ok && b.ok)
  assert.equal(a.token, b.token, 'same mailbox, same player, same quota')

  const other = await register(c.slug, person('autre.adresse@gmail.com'), { deviceIds: ['phone-aaaa-1111'] })
  assert.equal(other.ok, false)
  assert.equal((other as { status: number }).status, 409)
  // Either id of the phone is enough: cookie kept, page storage cleared (or the reverse).
  const other2 = await register(c.slug, person('autre.adresse@gmail.com'), { deviceIds: ['new-page-id-9999', 'phone-bbbb-2222'] })
  assert.equal(other2.ok, false)
  // Back to the first address on that phone: fine (same person).
  assert.equal((await register(c.slug, person('lea.martin@gmail.com'), { deviceIds: ['phone-aaaa-1111'] })).ok, true)
})

test('the phone cookie set by the server binds the phone over HTTP', async () => {
  const c = await makeCampaign()
  const first = await fetch(`${base}/api/campaigns/${c.slug}`)
  const cookie = (first.headers.get('set-cookie') ?? '').split(';')[0]
  assert.match(cookie, /^claw_dev=/)
  assert.match(first.headers.get('set-cookie') ?? '', /HttpOnly/i)
  const post = (email: string, deviceId?: string) => fetch(`${base}/api/campaigns/${c.slug}/register`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(person(email, { deviceId })),
  })
  assert.equal((await post('one@ex.com')).status, 200)
  const second = await post('two@ex.com', 'fresh-local-id-123')
  assert.equal(second.status, 409, 'new email, same phone (VPN changes nothing here)')
  assert.match((await second.json()).error, /Une seule participation/)
})

test('one gift per player, whatever the stock', async () => {
  const c = await makeCampaign({ prizes: [{ name: 'Gourde', stockTotal: 10 }] })
  const r = await register(c.slug, person('gift@ex.com'))
  assert.ok(r.ok)
  const p = (await db.query<{ id: string }>('SELECT id FROM players WHERE token = $1', [r.token])).rows[0]
  const results = await Promise.all(Array.from({ length: 6 }, () => drawPrize({ campaignId: c.id, playerId: p.id, playId: null })))
  assert.equal(results.filter(Boolean).length, 1)
})

function phone(slug: string, token: string) {
  const events: { ev: string; arg: unknown }[] = []
  const s = connect(base, { query: { type: 'controller', campaign: slug, token }, transports: ['websocket'], reconnection: false })
  s.onAny((ev, arg) => { if (ev !== 'state' && ev !== 'prizes') events.push({ ev, arg }) })
  const waitFor = async (ev: string, ms = 4000) => {
    const t0 = Date.now()
    for (;;) {
      const hit = events.find(e => e.ev === ev)
      if (hit) return hit.arg
      if (Date.now() - t0 > ms) throw new Error(`no "${ev}" (got ${events.map(e => e.ev).join(', ')})`)
      await sleep(20)
    }
  }
  return { s, waitFor, has: (ev: string) => events.some(e => e.ev === ev) }
}

test('once the total plays are used, the person cannot play again (reconnect, Rejouer, same email)', async () => {
  const c = await makeCampaign({ maxPlaysPerPlayer: 1 })
  const r = await register(c.slug, person('total@ex.com'))
  assert.ok(r.ok)
  const a = phone(c.slug, r.token)
  await a.waitFor('assigned')
  a.s.emit('move', { dir: 'left' })
  assert.deepEqual(await a.waitFor('limit_reached'), { reason: 'total', max: 1 })
  a.s.emit('requeue')
  await sleep(200)
  a.s.disconnect()

  const again = await register(c.slug, person('total+2@ex.com'))
  assert.ok(again.ok && again.token === r.token, 'same mailbox → same, finished, player')
  const b = phone(c.slug, again.token)
  assert.deepEqual(await b.waitFor('limit_reached'), { reason: 'total', max: 1 })
  await sleep(100)
  assert.equal(b.has('assigned'), false)
  b.s.disconnect()
})

test('a person who already won is refused a new turn', async () => {
  const c = await makeCampaign({ prizes: [{ name: 'Gourde', stockTotal: 10 }] })
  const r = await register(c.slug, person('winner@ex.com'))
  assert.ok(r.ok)
  const p = (await db.query<{ id: string }>('SELECT id FROM players WHERE token = $1', [r.token])).rows[0]
  assert.ok(await drawPrize({ campaignId: c.id, playerId: p.id, playId: null }))
  const ph = phone(c.slug, r.token)
  assert.equal((await ph.waitFor('limit_reached') as { reason: string }).reason, 'won')
  await sleep(100)
  assert.equal(ph.has('assigned'), false)
  ph.s.disconnect()
})

test('admin: maxPlaysPerPlayer is optional and kept when not sent', async () => {
  const c = await makeCampaign({ maxPlaysPerPlayer: 3 })
  assert.equal(c.max_plays_per_player, 3)
  const { updateCampaign, parseCampaignInput } = await import('../server/campaigns')
  const input = parseCampaignInput({
    slug: c.slug, name: c.name, clientName: c.client_name, startsAt: new Date(c.starts_at).toISOString(),
    endsAt: new Date(c.ends_at).toISOString(), status: 'active', winProbability: 1, prizes: [],
  })
  assert.equal((await updateCampaign(c.id, input))!.max_plays_per_player, 3)
  assert.equal((await updateCampaign(c.id, { ...input, maxPlaysPerPlayer: null }))!.max_plays_per_player, null)
})

test('UNLIMITED_EMAILS: a test address ignores the limits, wins again and does not bind the phone', async () => {
  const prev = process.env.UNLIMITED_EMAILS
  process.env.UNLIMITED_EMAILS = 'testeur@example.com, autre@example.com'
  try {
    const c = await makeCampaign({ maxPlaysPerPlayer: 1, prizes: [{ name: 'Gourde', stockTotal: 10 }] })
    const r = await register(c.slug, person('Testeur+x@example.com'), { deviceIds: ['test-phone-0001'] })
    assert.ok(r.ok)
    const p = (await db.query<{ id: string }>('SELECT id FROM players WHERE token = $1', [r.token])).rows[0]
    const draw = () => drawPrize({ campaignId: c.id, playerId: p.id, playId: null, unlimited: true })
    assert.ok(await draw())
    assert.ok(await draw(), 'a second gift for the test address')

    // Already won and over the total cap, still gets a turn, and plays.
    await db.query('INSERT INTO plays (campaign_id, player_id) VALUES ($1, $2)', [c.id, p.id])
    const ph = phone(c.slug, r.token)
    await ph.waitFor('assigned')
    ph.s.emit('move', { dir: 'left' })
    await sleep(150)
    assert.equal(ph.has('limit_reached'), false)
    ph.s.disconnect()

    // The phone stays free for someone else.
    assert.equal((await register(c.slug, person('quelquun@ex.com'), { deviceIds: ['test-phone-0001'] })).ok, true)
  } finally {
    if (prev === undefined) delete process.env.UNLIMITED_EMAILS
    else process.env.UNLIMITED_EMAILS = prev
  }
})
