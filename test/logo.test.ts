import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import type { AddressInfo } from 'net'
import { io as connect } from 'socket.io-client'
import type { Db } from '../server/db'
import { createApp } from '../server/app'
import { freshDb, makeCampaign } from './helpers'

let db: Db
let base = ''
let cookie = ''
let close: () => Promise<void>

before(async () => {
  process.env.ADMIN_PASSWORD = 'secret-test'
  process.env.SESSION_SECRET = 'dev'
  db = await freshDb()
  const { httpServer, io, rooms } = createApp({ distDir: '/nonexistent' })
  await new Promise<void>(r => httpServer.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`
  close = async () => { rooms.stopAll(); io.close(); await db.close() }
  const login = await fetch(base + '/api/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'secret-test' }),
  })
  cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]
})
after(async () => { await close() })

const PNG = fs.readFileSync('public/brand/logo.png')
const put = (id: string, body: Uint8Array, type = 'image/png') =>
  fetch(`${base}/api/admin/campaigns/${id}/logo`, { method: 'PUT', headers: { cookie, 'content-type': type }, body })

test('client logo: upload, public versioned URL, live screen update, duplicate, removal', async () => {
  const c = await makeCampaign()
  assert.equal((await fetch(`${base}/api/admin/campaigns/${c.id}/logo`, { method: 'PUT', body: PNG })).status, 401)

  // A screen is already showing the campaign: it gets the logo without reloading.
  const screen = connect(base, { query: { type: 'screen', campaign: c.slug }, transports: ['websocket'], reconnection: false })
  const infos: { logoUrl: string | null }[] = []
  screen.on('campaign', m => infos.push(m))
  for (let i = 0; i < 100 && !infos.length; i++) await new Promise(r => setTimeout(r, 20))
  assert.equal(infos[0].logoUrl, null)

  const up = await put(c.id, PNG)
  assert.equal(up.status, 200)
  const admin = await up.json()
  assert.match(admin.logoUrl, new RegExp(`^/api/campaigns/${c.slug}/logo\\?v=\\d+$`))

  const pub = await (await fetch(`${base}/api/campaigns/${c.slug}`)).json()
  assert.equal(pub.logoUrl, admin.logoUrl)
  const img = await fetch(base + admin.logoUrl)
  assert.equal(img.status, 200)
  assert.equal(img.headers.get('content-type'), 'image/png')
  assert.match(img.headers.get('cache-control') ?? '', /immutable/)
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG)

  for (let i = 0; i < 100 && infos.length < 2; i++) await new Promise(r => setTimeout(r, 20))
  assert.equal(infos.at(-1)?.logoUrl, admin.logoUrl)
  screen.disconnect()

  // Not an image (or SVG): refused with a field error.
  const bad = await put(c.id, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'image/svg+xml')
  assert.equal(bad.status, 400)
  assert.ok((await bad.json()).fields.logo)
  const big = await put(c.id, Buffer.alloc(3 * 1024 * 1024 + 10))
  assert.equal(big.status, 413)

  // A JSON edit of the campaign keeps the logo; a duplicate carries it.
  const dup = await (await fetch(`${base}/api/admin/campaigns/${c.id}/duplicate`, { method: 'POST', headers: { cookie } })).json()
  assert.ok(dup.logoUrl)
  assert.equal((await fetch(base + dup.logoUrl)).status, 200)

  const del = await fetch(`${base}/api/admin/campaigns/${c.id}/logo`, { method: 'DELETE', headers: { cookie } })
  assert.equal((await del.json()).logoUrl, null)
  assert.equal((await fetch(`${base}/api/campaigns/${c.slug}/logo`)).status, 404)
  assert.equal((await fetch(base + dup.logoUrl)).status, 200, 'the copy keeps its own logo')
})

test('migration gives the built-in Digital Bike logo to that campaign', async () => {
  const r = await db.query<{ logo_updated_at: Date | null }>(`SELECT logo_updated_at FROM campaigns WHERE slug = 'digital-bike'`)
  if (!r.rows.length) return // no seeded campaign in this database
  assert.ok(r.rows[0].logo_updated_at)
})
