import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'net'
import type { Db } from '../server/db'
import { createApp } from '../server/app'
import { freshDb } from './helpers'

let db: Db
let base = ''
let close: () => Promise<void>

before(async () => {
  process.env.ADMIN_PASSWORD = 'secret-test'
  process.env.SESSION_SECRET = 'dev'
  db = await freshDb()
  const { httpServer, io, rooms } = createApp({ distDir: '/nonexistent' })
  await new Promise<void>(r => httpServer.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`
  close = async () => { rooms.stopAll(); io.close(); await db.close() }
})
after(async () => { await close() })

const json = (body: unknown, cookie?: string) => ({
  method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body),
})

test('admin endpoints need a session', async () => {
  for (const p of ['/api/admin/me', '/api/admin/campaigns', '/api/admin/campaigns/00000000-0000-4000-8000-000000000000/stats', '/api/admin/whatever']) {
    const r = await fetch(base + p)
    assert.equal(r.status, 401, p)
  }
  const forged = await fetch(base + '/api/admin/me', { headers: { cookie: `claw_admin=${Date.now() + 1e9}.forged` } })
  assert.equal(forged.status, 401)
})

test('login, cookie flags, CRUD, validation and logout', async () => {
  assert.equal((await fetch(base + '/api/admin/login', json({ password: 'nope' }))).status, 401)
  const ok = await fetch(base + '/api/admin/login', json({ password: 'secret-test' }))
  assert.equal(ok.status, 204)
  const setCookie = ok.headers.get('set-cookie') ?? ''
  assert.match(setCookie, /claw_admin=/)
  assert.match(setCookie, /HttpOnly/i)
  assert.match(setCookie, /SameSite=Lax/i)
  const cookie = setCookie.split(';')[0]

  assert.equal((await fetch(base + '/api/admin/me', { headers: { cookie } })).status, 200)

  const bad = await fetch(base + '/api/admin/campaigns', json({ slug: 'Pas Bon', name: '', startsAt: '2026-12-02T10:00:00Z', endsAt: '2026-12-01T10:00:00Z' }, cookie))
  assert.equal(bad.status, 400)
  const badBody = await bad.json()
  assert.ok(badBody.fields.slug && badBody.fields.name && badBody.fields.clientName && badBody.fields.endsAt)

  const input = {
    slug: 'salon-velo-lyon', name: 'Salon du vélo', clientName: 'Vélo Lyon',
    startsAt: new Date(Date.now() - 3600_000).toISOString(), endsAt: new Date(Date.now() + 86400_000).toISOString(),
    status: 'active', winProbability: 0.3, maxPlaysPerPlayerPerDay: null, ballTheme: 'studio',
    prizes: [{ name: 'Gourde', description: 'Inox', stockTotal: 10, weight: 2, dailyCap: null, active: true }],
  }
  const created = await fetch(base + '/api/admin/campaigns', json(input, cookie))
  assert.equal(created.status, 201)
  const c = await created.json()
  assert.equal(c.gameType, 'claw', 'old clients default to the claw')
  assert.equal(c.maxPlaysPerPlayer, null)
  assert.equal(c.state, 'live')
  assert.equal(c.winProbability, 0.3)
  assert.match(c.urls.play, /\/play\/salon-velo-lyon$/)
  assert.equal(c.prizes[0].remaining, 10)

  const dup = await fetch(base + '/api/admin/campaigns', json(input, cookie))
  assert.equal(dup.status, 400)
  assert.ok((await dup.json()).fields.slug)
  const badGame = await fetch(base + `/api/admin/campaigns/${c.id}`, { ...json({ ...input, gameType: null }, cookie), method: 'PUT' })
  assert.equal(badGame.status, 400)
  assert.ok((await badGame.json()).fields.gameType)

  const pub = await (await fetch(base + '/api/campaigns/salon-velo-lyon')).json()
  assert.equal(pub.gameType, 'claw')
  assert.deepEqual(pub.prizes.map((p: { name: string }) => p.name), ['Gourde'])
  assert.deepEqual(await (await fetch(base + '/api/game-type?campaign=salon-velo-lyon')).json(),
    { slug: input.slug, gameType: 'claw' })
  const oldDefault = process.env.DEFAULT_CAMPAIGN
  process.env.DEFAULT_CAMPAIGN = input.slug
  try {
    assert.deepEqual(await (await fetch(base + '/api/game-type')).json(), { slug: input.slug, gameType: 'claw' })
    assert.equal((await (await fetch(base + '/api/default-campaign')).json()).gameType, 'claw')
  } finally {
    if (oldDefault === undefined) delete process.env.DEFAULT_CAMPAIGN
    else process.env.DEFAULT_CAMPAIGN = oldDefault
  }
  assert.equal((await fetch(base + '/api/game-type?campaign=missing')).status, 404)

  const reg = await (await fetch(base + '/api/campaigns/salon-velo-lyon/register', json({ firstName: 'Zoé', email: 'zoe@ex.com', acceptTerms: true, marketingOptIn: true }))).json()
  assert.equal(reg.ok, true)

  const copy = await (await fetch(base + `/api/admin/campaigns/${c.id}/duplicate`, { method: 'POST', headers: { cookie } })).json()
  assert.equal(copy.slug, 'salon-velo-lyon-copie')
  assert.equal(copy.status, 'draft')
  assert.equal(copy.gameType, 'claw')
  assert.equal(copy.prizes.length, 1)
  assert.equal((await fetch(base + '/api/campaigns/salon-velo-lyon-copie')).status, 404, 'drafts are not public')
  assert.deepEqual(await (await fetch(base + '/api/game-type?campaign=salon-velo-lyon-copie')).json(),
    { slug: copy.slug, gameType: 'claw' }, 'screens can resolve draft games')

  const put = await fetch(base + `/api/admin/campaigns/${c.id}`, { ...json({ ...input, gameType: 'slice', maxPlaysPerPlayer: 2, prizes: [] }, cookie), method: 'PUT' })
  assert.equal(put.status, 200)
  const edited = await put.json()
  assert.equal(edited.prizes.length, 0, 'prize without wins is deleted')
  assert.equal(edited.gameType, 'slice')
  assert.equal(edited.maxPlaysPerPlayer, 2)
  const unchanged = await fetch(base + `/api/admin/campaigns/${c.id}`, { ...json({ ...input, prizes: [] }, cookie), method: 'PUT' })
  assert.equal(unchanged.status, 200)
  assert.equal((await unchanged.json()).gameType, 'slice', 'omitted gameType on PUT preserves it')
  const list = await (await fetch(base + '/api/admin/campaigns', { headers: { cookie } })).json()
  const item = list.find((v: { id: string }) => v.id === c.id)
  assert.equal(item.gameType, 'slice')
  assert.equal(item.maxPlaysPerPlayer, 2)
  assert.equal((await (await fetch(base + '/api/campaigns/salon-velo-lyon')).json()).gameType, 'slice')
  assert.deepEqual(await (await fetch(base + '/api/game-type?campaign=salon-velo-lyon')).json(),
    { slug: input.slug, gameType: 'slice' })
  const sliceCopy = await (await fetch(base + `/api/admin/campaigns/${c.id}/duplicate`, { method: 'POST', headers: { cookie } })).json()
  assert.equal(sliceCopy.gameType, 'slice', 'duplicate carries game type')
  assert.equal(sliceCopy.maxPlaysPerPlayer, 2)

  const stats = await (await fetch(base + `/api/admin/campaigns/${c.id}/stats`, { headers: { cookie } })).json()
  assert.equal(stats.totals.players, 1)
  assert.equal(stats.totals.optIns, 1)
  assert.equal(stats.byHour.length, 24)

  const players = await (await fetch(base + `/api/admin/campaigns/${c.id}/players?q=zo`, { headers: { cookie } })).json()
  assert.equal(players.total, 1)
  assert.equal(players.items[0].email, 'zoe@ex.com')

  const csv = await fetch(base + `/api/admin/campaigns/${c.id}/players.csv?optIn=1`, { headers: { cookie } })
  assert.match(csv.headers.get('content-type') ?? '', /text\/csv/)
  assert.ok((await csv.text()).includes('zoe@ex.com'))

  assert.equal((await fetch(base + `/api/admin/campaigns/${c.id}`, { method: 'DELETE', headers: { cookie } })).status, 204)
  assert.equal((await fetch(base + '/api/campaigns/salon-velo-lyon')).status, 404, 'archived campaigns are not public')
  assert.equal((await fetch(base + '/api/game-type?campaign=salon-velo-lyon')).status, 404)

  const out = await fetch(base + '/api/admin/logout', { method: 'POST', headers: { cookie } })
  assert.equal(out.status, 204)
  assert.match(out.headers.get('set-cookie') ?? '', /claw_admin=;/)
})

test('admin disabled without ADMIN_PASSWORD', async () => {
  const saved = process.env.ADMIN_PASSWORD
  delete process.env.ADMIN_PASSWORD
  try {
    const r = await fetch(base + '/api/admin/login', json({ password: '' }))
    assert.equal(r.status, 503)
    assert.match((await r.json()).error, /désactivée/)
  } finally {
    process.env.ADMIN_PASSWORD = saved
  }
})

test('login is rate limited', async () => {
  let last = 0
  for (let i = 0; i < 12; i++) last = (await fetch(base + '/api/admin/login', json({ password: 'wrong' }))).status
  assert.equal(last, 429)
})
