// DEV-ONLY in-memory mock of the admin API, with realistic French sample data.
// Loaded through a dynamic import guarded by `import.meta.env.DEV`, so it never
// reaches a production bundle. Enable with `/admin?mock=1` (password: anything but "faux").

import { ApiError, emitUnauthorized, type AdminApi } from './api'
import { GAME_TYPES } from './types'
import type {
  Campaign, CampaignInput, CampaignState, CampaignStatus, CampaignSummary, PlayerRow, Prize, Stats, Win,
} from './types'
import { SLUG_RE, addDays, parisDay, parisHour } from './format'

// ---- deterministic PRNG so screenshots are stable
let seed = 20261130
function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0
  return seed / 2 ** 32
}
const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)]
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const r = Math.floor(rand() * 16)
  return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
})
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const claimCode = () => Array.from({ length: 6 }, () => pick(CODE_ALPHABET.split(''))).join('')

const FIRST = ['Camille', 'Léa', 'Manon', 'Chloé', 'Inès', 'Jade', 'Louise', 'Emma', 'Alice', 'Lina', 'Zoé', 'Clara',
  'Hugo', 'Lucas', 'Louis', 'Gabriel', 'Arthur', 'Jules', 'Adam', 'Nathan', 'Théo', 'Raphaël', 'Paul', 'Maël',
  'Élodie', 'Margaux', 'Sacha', 'Noé', 'Anaïs', 'Mathis', 'Bastien', 'Juliette', 'Océane', 'Quentin', 'Romane', 'Yanis']
const LAST = ['martin', 'bernard', 'dubois', 'thomas', 'robert', 'richard', 'petit', 'durand', 'leroy', 'moreau',
  'simon', 'laurent', 'lefebvre', 'michel', 'garcia', 'david', 'bertrand', 'roux', 'vincent', 'fournier', 'morel',
  'girard', 'andre', 'mercier', 'dupont', 'lambert', 'bonnet', 'francois', 'martinez', 'legrand', 'faure', 'rousseau']
const DOMAINS = ['gmail.com', 'gmail.com', 'gmail.com', 'orange.fr', 'free.fr', 'hotmail.fr', 'yahoo.fr', 'outlook.fr', 'laposte.net', 'icloud.com']
const deaccent = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// ---- tables
interface CampaignRow extends Omit<CampaignInput, 'prizes'> { id: string; createdAt: string; updatedAt: string; logoUrl?: string | null }
interface PrizeRow { id: string; campaignId: string; name: string; description: string; stockTotal: number; weight: number; dailyCap: number | null; sortOrder: number; active: boolean }
interface PlayerRec { id: string; campaignId: string; firstName: string; email: string; marketingOptIn: boolean; acceptedAt: string }
interface PlayRec { id: string; campaignId: string; playerId: string; startedAt: string; grabs: number; result: 'win' | 'lose' | 'no_grab' }
interface WinRec { id: string; campaignId: string; playerId: string; playId: string; prizeId: string; wonAt: string; claimCode: string; redeemedAt: string | null }

const db = {
  campaigns: [] as CampaignRow[],
  prizes: [] as PrizeRow[],
  players: [] as PlayerRec[],
  plays: [] as PlayRec[],
  wins: [] as WinRec[],
}

const DAY = 86_400_000
const now = Date.now()
function at(dayOffset: number, hour: number, minute = 0) {
  // Paris wall-clock hour on (today + offset); close enough for sample data (UTC+1 in winter).
  const d = new Date(now + dayOffset * DAY)
  d.setUTCHours(hour - 1, minute, 0, 0)
  return d.toISOString()
}

function addCampaign(c: Omit<CampaignRow, 'id' | 'createdAt' | 'updatedAt'>, prizes: Omit<PrizeRow, 'id' | 'campaignId' | 'sortOrder' | 'active'>[], createdOffset: number) {
  const row: CampaignRow = { ...c, id: uuid(), createdAt: at(createdOffset, 11), updatedAt: at(createdOffset + 2, 16, 20) }
  db.campaigns.push(row)
  prizes.forEach((p, i) => db.prizes.push({ ...p, id: uuid(), campaignId: row.id, sortOrder: i, active: true }))
  return row
}

// Hourly attendance curve for a trade-show stand (Paris time).
const HOUR_WEIGHTS: Record<number, number> = { 9: 2, 10: 5, 11: 8, 12: 10, 13: 9, 14: 7, 15: 8, 16: 10, 17: 11, 18: 9, 19: 5, 20: 2 }
function randomHour() {
  const total = Object.values(HOUR_WEIGHTS).reduce((a, b) => a + b, 0)
  let r = rand() * total
  for (const [h, w] of Object.entries(HOUR_WEIGHTS)) { r -= w; if (r <= 0) return Number(h) }
  return 15
}

function populate(c: CampaignRow, count: number) {
  const start = new Date(c.startsAt).getTime()
  const end = Math.min(new Date(c.endsAt).getTime(), now)
  const days = Math.max(1, Math.ceil((end - start) / DAY))
  const prizes = db.prizes.filter(p => p.campaignId === c.id)
  const wonBy = new Map<string, number>()
  const usedEmails = new Set<string>()
  for (let i = 0; i < count; i++) {
    const first = pick(FIRST)
    let email = `${deaccent(first)}.${pick(LAST)}@${pick(DOMAINS)}`
    while (usedEmails.has(email)) email = email.replace('@', `${Math.floor(rand() * 90 + 10)}@`)
    usedEmails.add(email)
    // more traffic on weekends / later days
    const dayIdx = Math.min(days - 1, Math.floor(Math.pow(rand(), 0.8) * days))
    const t0 = new Date(start + dayIdx * DAY)
    t0.setUTCHours(randomHour() - 1, Math.floor(rand() * 60), Math.floor(rand() * 60))
    let t = t0.getTime()
    // today's visitors arrived some time before now, leaving room for their games
    if (t > end - 30 * 60_000) t = end - (0.6 + rand() * 6) * 3600_000
    t = Math.max(t, start)
    const player: PlayerRec = {
      id: uuid(), campaignId: c.id, firstName: first, email, marketingOptIn: rand() < 0.46, acceptedAt: new Date(t).toISOString(),
    }
    db.players.push(player)
    const nPlays = rand() < 0.08 ? 0 : 1 + Math.floor(Math.pow(rand(), 2.2) * 4)
    for (let k = 0; k < nPlays; k++) {
      t += 60_000 + rand() * 25 * 60_000
      if (t > end) break
      // grabs = balls brought up during the 25 s turn; each one triggers a draw
      const grabs = rand() < 0.42 ? 0 : rand() < 0.82 ? 1 : 2
      const play: PlayRec = { id: uuid(), campaignId: c.id, playerId: player.id, startedAt: new Date(t).toISOString(), grabs, result: grabs ? 'lose' : 'no_grab' }
      db.plays.push(play)
      for (let g = 0; g < grabs; g++) {
        if (rand() >= c.winProbability) continue
        const avail = prizes.filter(p => p.active && (wonBy.get(p.id) ?? 0) < p.stockTotal)
        if (avail.length) {
          const tw = avail.reduce((a, p) => a + p.weight, 0)
          let r = rand() * tw
          const prize = avail.find(p => (r -= p.weight) <= 0) ?? avail[0]
          wonBy.set(prize.id, (wonBy.get(prize.id) ?? 0) + 1)
          play.result = 'win'
          const wonAt = new Date(t + 20_000).toISOString()
          const old = now - t > 3 * 3600_000
          db.wins.push({
            id: uuid(), campaignId: c.id, playerId: player.id, playId: play.id, prizeId: prize.id, wonAt, claimCode: claimCode(),
            redeemedAt: rand() < (old ? 0.86 : 0.4) ? new Date(Math.min(now - 60_000, t + (3 + rand() * 40) * 60_000)).toISOString() : null,
          })
        }
      }
    }
  }
}

function seedData() {
  const bike = addCampaign({
    slug: 'digital-bike', name: 'Digital Bike — lancement', clientName: 'Digital Bike',
    startsAt: at(-18, 10), endsAt: at(16, 20), status: 'active', winProbability: 0.3, gameType: 'claw', maxPlaysPerPlayer: 6, maxPlaysPerPlayerPerDay: 3, ballTheme: 'studio',
  }, [
    { name: 'Casque connecté Lumos', description: 'Casque vélo avec éclairage LED intégré', stockTotal: 6, weight: 1, dailyCap: 1 },
    { name: 'Bon d’achat 50 €', description: 'Valable en boutique Digital Bike', stockTotal: 25, weight: 3, dailyCap: 3 },
    { name: 'Gourde isotherme', description: 'Gourde inox 750 ml gravée', stockTotal: 80, weight: 8, dailyCap: null },
    { name: 'Tote bag Digital Bike', description: 'Coton bio, édition lancement', stockTotal: 120, weight: 10, dailyCap: null },
  ], -24)
  const lyon = addCampaign({
    slug: 'salon-velo-lyon', name: 'Salon du Vélo de Lyon 2026', clientName: 'Rhône Cycles Expo',
    startsAt: at(-62, 9), endsAt: at(-60, 19), status: 'active', winProbability: 0.4, gameType: 'claw', maxPlaysPerPlayer: null, maxPlaysPerPlayerPerDay: null, ballTheme: 'studio',
  }, [
    { name: 'Révision complète offerte', description: 'Dans l’un des 4 ateliers partenaires', stockTotal: 10, weight: 1, dailyCap: 4 },
    { name: 'Kit d’éclairage USB', description: 'Avant + arrière, rechargeable', stockTotal: 40, weight: 4, dailyCap: null },
    { name: 'Porte-clés multi-outils', description: '', stockTotal: 150, weight: 10, dailyCap: null },
  ], -75)
  addCampaign({
    slug: 'marche-de-noel-fauvel', name: 'Marché de Noël', clientName: 'Maison Fauvel',
    startsAt: at(12, 14), endsAt: at(24, 20), status: 'active', winProbability: 0.25, gameType: 'slice', maxPlaysPerPlayer: 3, maxPlaysPerPlayerPerDay: 2, ballTheme: 'studio',
  }, [
    { name: 'Coffret chocolats grands crus', description: '24 bouchées, assortiment de Noël', stockTotal: 30, weight: 2, dailyCap: 3 },
    { name: 'Boule de Noël en verre soufflé', description: 'Pièce unique de l’atelier', stockTotal: 60, weight: 5, dailyCap: null },
  ], -6)
  addCampaign({
    slug: 'soiree-printemps-lumen', name: 'Soirée de printemps', clientName: 'Atelier Lumen',
    startsAt: at(110, 18), endsAt: at(110, 23, 30), status: 'draft', winProbability: 0.35, gameType: 'slice', maxPlaysPerPlayer: null, maxPlaysPerPlayerPerDay: null, ballTheme: 'studio',
  }, [
    { name: 'Lampe Lumen Mini', description: '', stockTotal: 5, weight: 1, dailyCap: null },
  ], -2)
  const test = addCampaign({
    slug: 'test-interne', name: 'Test interne', clientName: 'Claw Game',
    startsAt: at(-95, 10), endsAt: at(-94, 18), status: 'archived', winProbability: 0.5, gameType: 'claw', maxPlaysPerPlayer: null, maxPlaysPerPlayerPerDay: null, ballTheme: 'studio',
  }, [{ name: 'Lot test', description: '', stockTotal: 10, weight: 1, dailyCap: null }], -96)
  populate(bike, 236)
  populate(lyon, 171)
  populate(test, 9)
}
seedData()

// ---- helpers
function stateOf(c: CampaignRow): CampaignState {
  if (c.status === 'archived') return 'archived'
  if (c.status === 'draft') return 'draft'
  const t = Date.now()
  if (t < new Date(c.startsAt).getTime()) return 'upcoming'
  if (t > new Date(c.endsAt).getTime()) return 'ended'
  return 'live'
}
const wonCount = (prizeId: string) => db.wins.filter(w => w.prizeId === prizeId).length

function toCampaign(c: CampaignRow): Campaign {
  const origin = window.location.origin
  const prizes: Prize[] = db.prizes.filter(p => p.campaignId === c.id).sort((a, b) => a.sortOrder - b.sortOrder).map(p => {
    const won = wonCount(p.id)
    return { id: p.id, name: p.name, description: p.description, stockTotal: p.stockTotal, weight: p.weight, dailyCap: p.dailyCap, active: p.active, won, remaining: Math.max(0, p.stockTotal - won) }
  })
  return { ...c, state: stateOf(c), prizes, urls: { screen: `${origin}/game/${c.slug}`, play: `${origin}/play/${c.slug}` } }
}

function summary(c: CampaignRow): CampaignSummary {
  const prizes = db.prizes.filter(p => p.campaignId === c.id && p.active)
  const prizesTotal = prizes.reduce((a, p) => a + p.stockTotal, 0)
  const prizesRemaining = prizes.reduce((a, p) => a + Math.max(0, p.stockTotal - wonCount(p.id)), 0)
  return {
    id: c.id, slug: c.slug, name: c.name, clientName: c.clientName, startsAt: c.startsAt, endsAt: c.endsAt,
    status: c.status, state: stateOf(c), gameType: c.gameType, maxPlaysPerPlayer: c.maxPlaysPerPlayer,
    players: db.players.filter(p => p.campaignId === c.id).length,
    plays: db.plays.filter(p => p.campaignId === c.id).length,
    wins: db.wins.filter(w => w.campaignId === c.id).length,
    prizesRemaining, prizesTotal,
  }
}

function find(id: string) {
  const c = db.campaigns.find(x => x.id === id)
  if (!c) throw new ApiError(404, 'Campagne introuvable.')
  return c
}

function validate(input: CampaignInput, selfId?: string) {
  const fields: Record<string, string> = {}
  if (!input.clientName?.trim()) fields.clientName = 'Indiquez le nom du client.'
  if (!input.name?.trim()) fields.name = 'Indiquez le nom de la campagne.'
  if (!input.slug) fields.slug = "L'identifiant d'URL est obligatoire."
  else if (!SLUG_RE.test(input.slug)) fields.slug = 'Uniquement des minuscules, chiffres et tirets.'
  else if (db.campaigns.some(c => c.slug === input.slug && c.id !== selfId)) fields.slug = 'Cet identifiant est déjà utilisé par une autre campagne.'
  const s = Date.parse(input.startsAt), e = Date.parse(input.endsAt)
  if (isNaN(s)) fields.startsAt = 'Date de début invalide.'
  if (isNaN(e)) fields.endsAt = 'Date de fin invalide.'
  else if (!isNaN(s) && e <= s) fields.endsAt = 'La fin doit être après le début.'
  if (!(input.winProbability >= 0 && input.winProbability <= 1)) fields.winProbability = 'Entre 0 et 100 %.'
  if (input.gameType !== undefined && !GAME_TYPES.includes(input.gameType)) fields.gameType = 'Jeu inconnu : choisissez « Pince » ou « Éclats ».'
  if (input.maxPlaysPerPlayer != null && !(Number.isInteger(input.maxPlaysPerPlayer) && input.maxPlaysPerPlayer >= 1))
    fields.maxPlaysPerPlayer = 'Le nombre total de parties par personne doit être un entier positif, ou vide pour illimité.'
  if (input.maxPlaysPerPlayerPerDay !== null && !(input.maxPlaysPerPlayerPerDay >= 1)) fields.maxPlaysPerPlayerPerDay = 'Au moins 1 partie, ou laissez vide.'
  input.prizes.forEach((p, i) => {
    if (!p.name?.trim()) fields[`prizes.${i}.name`] = 'Nom du cadeau obligatoire.'
    const won = p.id ? wonCount(p.id) : 0
    if (!(p.stockTotal >= 0)) fields[`prizes.${i}.stockTotal`] = 'Stock invalide.'
    else if (p.stockTotal < won) fields[`prizes.${i}.stockTotal`] = `Déjà ${won} gagné(s) : le stock ne peut pas être inférieur.`
    if (!(p.weight >= 0)) fields[`prizes.${i}.weight`] = 'Le poids doit être un entier entre 0 et 10 000.'
    if (p.dailyCap !== null && !(p.dailyCap >= 0)) fields[`prizes.${i}.dailyCap`] = 'Entier positif, ou vide.'
  })
  if (Object.keys(fields).length) throw new ApiError(400, 'Certains champs sont à corriger.', fields)
}

function writePrizes(campaignId: string, list: CampaignInput['prizes']) {
  const existing = db.prizes.filter(p => p.campaignId === campaignId)
  const keep = new Set(list.map(p => p.id).filter(Boolean))
  for (const p of existing) {
    if (keep.has(p.id)) continue
    if (wonCount(p.id) > 0) p.active = false
    else db.prizes.splice(db.prizes.indexOf(p), 1)
  }
  list.forEach((p, i) => {
    const row = p.id ? db.prizes.find(x => x.id === p.id && x.campaignId === campaignId) : undefined
    const data = { name: p.name.trim(), description: p.description ?? '', stockTotal: p.stockTotal, weight: p.weight, dailyCap: p.dailyCap, active: p.active, sortOrder: i }
    if (row) Object.assign(row, data)
    else db.prizes.push({ ...data, id: uuid(), campaignId })
  })
}

function toWin(w: WinRec): Win {
  const p = db.players.find(x => x.id === w.playerId)!
  const prize = db.prizes.find(x => x.id === w.prizeId)!
  return { id: w.id, wonAt: w.wonAt, prizeName: prize.name, claimCode: w.claimCode, redeemedAt: w.redeemedAt, player: { firstName: p.firstName, email: p.email } }
}

function inRange(iso: string, from?: string, to?: string) {
  const d = parisDay(iso)
  return (!from || d >= from) && (!to || d <= to)
}

const csvCell = (v: string) => {
  let s = String(v ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// ---- session
const SESSION_KEY = 'adminMockSession'
let failures = 0
function authed() {
  try { return sessionStorage.getItem(SESSION_KEY) === '1' } catch { return false }
}
function guard() {
  if (!authed()) { emitUnauthorized(); throw new ApiError(401, 'Session expirée. Reconnectez-vous.') }
}
const delay = <T,>(v: T | (() => T), ms = 160 + rand() * 180) =>
  new Promise<T>((resolve, reject) => setTimeout(() => {
    try { resolve(typeof v === 'function' ? (v as () => T)() : v) } catch (e) { reject(e) }
  }, ms))

export function createMockApi(): AdminApi {
  return {
    login: password => delay(() => {
      if (failures >= 5) throw new ApiError(429, 'Trop de tentatives. Réessayez dans 15 minutes.')
      if (!password || password === 'faux') { failures++; throw new ApiError(401, 'Mot de passe incorrect.') }
      failures = 0
      sessionStorage.setItem(SESSION_KEY, '1')
    }, 450),
    logout: () => delay(() => { sessionStorage.removeItem(SESSION_KEY) }),
    me: () => delay(() => authed(), 120),
    listCampaigns: () => delay(() => {
      guard()
      return [...db.campaigns].sort((a, b) => b.startsAt.localeCompare(a.startsAt)).map(summary)
    }),
    getCampaign: id => delay(() => { guard(); return toCampaign(find(id)) }),
    createCampaign: input => delay(() => {
      guard(); validate(input)
      const { prizes, ...rest } = input
      const row: CampaignRow = { ...rest, gameType: rest.gameType ?? 'claw', maxPlaysPerPlayer: rest.maxPlaysPerPlayer ?? null, id: uuid(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
      db.campaigns.push(row)
      writePrizes(row.id, prizes)
      return toCampaign(row)
    }, 400),
    updateCampaign: (id, input) => delay(() => {
      guard()
      const row = find(id)
      validate(input, id)
      const { prizes, ...rest } = input
      // omitted on PUT = unchanged (same contract as the server)
      if (rest.gameType === undefined) delete (rest as Partial<typeof rest>).gameType
      if (rest.maxPlaysPerPlayer === undefined) delete (rest as Partial<typeof rest>).maxPlaysPerPlayer
      Object.assign(row, rest, { updatedAt: new Date().toISOString() })
      writePrizes(id, prizes)
      return toCampaign(row)
    }, 400),
    archiveCampaign: id => delay(() => { guard(); const c = find(id); c.status = 'archived' as CampaignStatus; c.updatedAt = new Date().toISOString() }),
    uploadLogo: async (id, image) => {
      const url = await new Promise<string>(resolve => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsDataURL(image) })
      return delay(() => { guard(); const row = find(id); row.logoUrl = url; row.updatedAt = new Date().toISOString(); return toCampaign(row) }, 300)
    },
    removeLogo: id => delay(() => { guard(); const row = find(id); row.logoUrl = null; row.updatedAt = new Date().toISOString(); return toCampaign(row) }),
    duplicateCampaign: id => delay(() => {
      guard()
      const src = find(id)
      let slug = `${src.slug}-copie`, n = 2
      while (db.campaigns.some(c => c.slug === slug)) slug = `${src.slug}-copie-${n++}`
      const row: CampaignRow = { ...src, id: uuid(), slug, name: `${src.name} (copie)`, status: 'draft', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
      db.campaigns.push(row)
      db.prizes.filter(p => p.campaignId === src.id && p.active).forEach(p => db.prizes.push({ ...p, id: uuid(), campaignId: row.id }))
      return toCampaign(row)
    }),
    stats: (id, range = {}) => delay((): Stats => {
      guard()
      const c = find(id)
      const { from, to } = range
      const players = db.players.filter(p => p.campaignId === id && inRange(p.acceptedAt, from, to))
      const plays = db.plays.filter(p => p.campaignId === id && inRange(p.startedAt, from, to))
      const wins = db.wins.filter(w => w.campaignId === id && inRange(w.wonAt, from, to))
      const optIns = players.filter(p => p.marketingOptIn).length
      const uniquePlayers = new Set(plays.map(p => p.playerId)).size
      const grabs = plays.reduce((a, p) => a + p.grabs, 0)
      const redeemed = wins.filter(w => w.redeemedAt).length
      // byDay spans the requested range, else the campaign (clamped to today)
      const today = parisDay(new Date())
      let d0 = from ?? parisDay(c.startsAt)
      let d1 = to ?? (parisDay(c.endsAt) < today ? parisDay(c.endsAt) : today)
      if (d1 < d0) d1 = d0
      const byDay: Stats['byDay'] = []
      for (let d = d0, guardN = 0; d <= d1 && guardN < 400; d = addDays(d, 1), guardN++) byDay.push({ date: d, players: 0, plays: 0, wins: 0 })
      const idx = new Map(byDay.map((r, i) => [r.date, i]))
      players.forEach(p => { const i = idx.get(parisDay(p.acceptedAt)); if (i !== undefined) byDay[i].players++ })
      plays.forEach(p => { const i = idx.get(parisDay(p.startedAt)); if (i !== undefined) byDay[i].plays++ })
      wins.forEach(w => { const i = idx.get(parisDay(w.wonAt)); if (i !== undefined) byDay[i].wins++ })
      const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, plays: 0 }))
      plays.forEach(p => { byHour[parisHour(p.startedAt)].plays++ })
      const prizes = db.prizes.filter(p => p.campaignId === id).sort((a, b) => a.sortOrder - b.sortOrder).map(p => {
        const all = db.wins.filter(w => w.prizeId === p.id)
        return { id: p.id, name: p.name, stockTotal: p.stockTotal, won: all.length, remaining: Math.max(0, p.stockTotal - all.length), redeemed: all.filter(w => w.redeemedAt).length }
      })
      return {
        totals: {
          players: players.length, optIns, optInRate: players.length ? optIns / players.length : 0,
          plays: plays.length, uniquePlayers, grabs, wins: wins.length, winRate: grabs ? wins.length / grabs : 0, redeemed,
        },
        byDay, byHour, prizes,
      }
    }, 260),
    players: (id, { q = '', page = 1, pageSize = 50 }) => delay(() => {
      guard(); find(id)
      const needle = q.trim().toLowerCase()
      const all = db.players.filter(p => p.campaignId === id && (!needle || p.email.includes(needle) || p.firstName.toLowerCase().includes(needle)))
        .sort((a, b) => b.acceptedAt.localeCompare(a.acceptedAt))
      const items: PlayerRow[] = all.slice((page - 1) * pageSize, page * pageSize).map(p => ({
        id: p.id, firstName: p.firstName, email: p.email, marketingOptIn: p.marketingOptIn, acceptedAt: p.acceptedAt,
        plays: db.plays.filter(x => x.playerId === p.id).length,
        wins: db.wins.filter(w => w.playerId === p.id).map(w => {
          const x = toWin(w)
          return { prizeName: x.prizeName, claimCode: x.claimCode, wonAt: x.wonAt, redeemedAt: x.redeemedAt }
        }),
      }))
      return { total: all.length, items }
    }),
    playersCsv: (id, optInOnly) => delay(() => {
      guard(); find(id)
      const rows = [['prenom', 'email', 'offres_acceptees', 'inscrit_le', 'parties', 'gains', 'lots']]
      db.players.filter(p => p.campaignId === id && (!optInOnly || p.marketingOptIn)).forEach(p => {
        const wins = db.wins.filter(w => w.playerId === p.id).map(toWin)
        rows.push([p.firstName, p.email, p.marketingOptIn ? 'oui' : 'non', p.acceptedAt,
          String(db.plays.filter(x => x.playerId === p.id).length), String(wins.length), wins.map(w => w.prizeName).join(' | ')])
      })
      return new Blob(['﻿' + rows.map(r => r.map(csvCell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
    }),
    wins: (id, q = '') => delay(() => {
      guard(); find(id)
      const needle = q.trim().toLowerCase()
      return db.wins.filter(w => w.campaignId === id).map(toWin)
        .filter(w => !needle || w.claimCode.toLowerCase().includes(needle) || w.player.email.includes(needle) || w.player.firstName.toLowerCase().includes(needle))
        .sort((a, b) => b.wonAt.localeCompare(a.wonAt))
    }),
    redeemWin: (winId, redeemed) => delay(() => {
      guard()
      const w = db.wins.find(x => x.id === winId)
      if (!w) throw new ApiError(404, 'Gain introuvable.')
      w.redeemedAt = redeemed ? new Date().toISOString() : null
      return toWin(w)
    }),
  }
}
