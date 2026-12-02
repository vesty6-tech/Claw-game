import { db, isUuid, type Queryable } from './db'
import { isTheme } from './themes'

export type CampaignStatus = 'draft' | 'active' | 'archived'
export type CampaignState = 'draft' | 'upcoming' | 'live' | 'ended' | 'archived'
/** Which game the campaign runs: the claw ("pince") or Éclats (slice). */
export type GameType = 'claw' | 'slice'
export const isGameType = (v: unknown): v is GameType => v === 'claw' || v === 'slice'

export interface CampaignRow {
  id: string
  slug: string
  client_name: string
  name: string
  starts_at: Date
  ends_at: Date
  status: CampaignStatus
  win_probability: number
  max_plays_per_player_per_day: number | null
  /** Plays per person over the whole campaign (null = no cap). */
  max_plays_per_player: number | null
  ball_theme: string
  game_type: GameType
  /** When the client logo last changed (null = no logo). */
  logo_updated_at: Date | null
  created_at: Date
  updated_at: Date
}

export interface PrizeRow {
  id: string
  campaign_id: string
  name: string
  description: string
  stock_total: number
  weight: number
  daily_cap: number | null
  sort_order: number
  active: boolean
  won: number
}

export function campaignState(c: Pick<CampaignRow, 'status' | 'starts_at' | 'ends_at'>, now = new Date()): CampaignState {
  if (c.status === 'archived') return 'archived'
  if (c.status === 'draft') return 'draft'
  if (now < new Date(c.starts_at)) return 'upcoming'
  if (now >= new Date(c.ends_at)) return 'ended'
  return 'live'
}

// `real` comes back as 0.30000001192092896; nobody typed that.
export const roundProb = (p: number) => Math.round(Number(p) * 1e4) / 1e4

const iso = (d: Date | string | null) => (d == null ? null : new Date(d).toISOString())

// ---- Reads ----

export async function getCampaignById(id: string, q: Queryable = db()) {
  if (!isUuid(id)) return null
  const r = await q.query<CampaignRow>('SELECT * FROM campaigns WHERE id = $1', [id])
  return r.rows[0] ?? null
}

export async function getCampaignBySlug(slug: unknown, q: Queryable = db()) {
  if (typeof slug !== 'string' || !slug) return null
  const r = await q.query<CampaignRow>('SELECT * FROM campaigns WHERE slug = $1', [slug.toLowerCase()])
  return r.rows[0] ?? null
}

export async function listPrizes(campaignId: string, q: Queryable = db()) {
  const r = await q.query<PrizeRow>(
    `SELECT p.*, (SELECT count(*)::int FROM wins w WHERE w.prize_id = p.id) AS won
     FROM prizes p WHERE p.campaign_id = $1 ORDER BY p.sort_order, p.name`, [campaignId])
  return r.rows
}

/**
 * Campaign used by the legacy /game and /controller URLs: env DEFAULT_CAMPAIGN, else the most
 * recently started live campaign, else `digital-bike`.
 */
export async function resolveDefaultCampaign(now = new Date()) {
  const env = process.env.DEFAULT_CAMPAIGN?.trim()
  if (env) {
    const c = await getCampaignBySlug(env)
    if (c && c.status !== 'archived') return c
  }
  const r = await db().query<CampaignRow>(
    `SELECT * FROM campaigns WHERE status = 'active' AND starts_at <= $1 AND ends_at > $1
     ORDER BY starts_at DESC LIMIT 1`, [now.toISOString()])
  if (r.rows[0]) return r.rows[0]
  return getCampaignBySlug('digital-bike')
}

// ---- Client logo ----

/** Versioned address of the campaign's client logo, or null when it has none. */
export const logoUrl = (c: Pick<CampaignRow, 'slug' | 'logo_updated_at'>) =>
  c.logo_updated_at ? `/api/campaigns/${c.slug}/logo?v=${new Date(c.logo_updated_at).getTime()}` : null

export const LOGO_MAX_BYTES = 3 * 1024 * 1024

/** PNG, JPEG or WebP, told by the file's own signature (not the declared type). */
export function logoMime(data: Buffer): string | null {
  if (data.length > 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg'
  if (data.length > 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

export async function setLogo(id: string, mime: string, data: Buffer) {
  if (!isUuid(id)) return null
  return db().tx(async q => {
    const c = (await q.query<CampaignRow>(
      'UPDATE campaigns SET logo_updated_at = now(), updated_at = now() WHERE id = $1 RETURNING *', [id])).rows[0]
    if (!c) return null
    await q.query(`INSERT INTO campaign_logos (campaign_id, mime, data) VALUES ($1, $2, $3)
      ON CONFLICT (campaign_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data`, [id, mime, data])
    return c
  })
}

export async function removeLogo(id: string) {
  if (!isUuid(id)) return null
  return db().tx(async q => {
    await q.query('DELETE FROM campaign_logos WHERE campaign_id = $1', [id])
    const r = await q.query<CampaignRow>(
      'UPDATE campaigns SET logo_updated_at = NULL, updated_at = now() WHERE id = $1 RETURNING *', [id])
    return r.rows[0] ?? null
  })
}

export async function getLogoBySlug(slug: unknown) {
  if (typeof slug !== 'string' || !slug) return null
  const r = await db().query<{ mime: string; data: Uint8Array }>(
    `SELECT l.mime, l.data FROM campaign_logos l JOIN campaigns c ON c.id = l.campaign_id WHERE c.slug = $1`, [slug.toLowerCase()])
  const row = r.rows[0]
  return row ? { mime: row.mime, data: Buffer.from(row.data) } : null
}

// ---- Public shape ----

export async function publicCampaign(c: CampaignRow) {
  // Only gifts that can still come out: active, with stock left.
  const prizes = (await listPrizes(c.id)).filter(p => p.active && p.stock_total > p.won)
  return {
    slug: c.slug,
    name: c.name,
    clientName: c.client_name,
    startsAt: iso(c.starts_at),
    endsAt: iso(c.ends_at),
    state: campaignState(c),
    gameType: c.game_type,
    logoUrl: logoUrl(c),
    winProbability: roundProb(c.win_probability),
    prizes: prizes.map(p => ({ id: p.id, name: p.name, description: p.description })),
  }
}

/** What the game room sends to screens and phones (`campaign` socket event). */
export function campaignInfo(c: CampaignRow) {
  return {
    slug: c.slug,
    name: c.name,
    clientName: c.client_name,
    startsAt: iso(c.starts_at),
    endsAt: iso(c.ends_at),
    state: campaignState(c),
    gameType: c.game_type,
    logoUrl: logoUrl(c),
  }
}

// ---- Admin shape ----

export function adminPrize(p: PrizeRow) {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    stockTotal: p.stock_total,
    weight: p.weight,
    dailyCap: p.daily_cap,
    active: p.active,
    sortOrder: p.sort_order,
    won: p.won,
    remaining: Math.max(0, p.stock_total - p.won),
  }
}

export async function adminCampaign(c: CampaignRow, baseUrl: string, q: Queryable = db()) {
  const prizes = await listPrizes(c.id, q)
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    clientName: c.client_name,
    startsAt: iso(c.starts_at),
    endsAt: iso(c.ends_at),
    status: c.status,
    state: campaignState(c),
    winProbability: roundProb(c.win_probability),
    maxPlaysPerPlayerPerDay: c.max_plays_per_player_per_day,
    maxPlaysPerPlayer: c.max_plays_per_player,
    ballTheme: c.ball_theme,
    gameType: c.game_type,
    logoUrl: logoUrl(c),
    createdAt: iso(c.created_at),
    updatedAt: iso(c.updated_at),
    prizes: prizes.map(adminPrize),
    urls: { screen: `${baseUrl}/game/${c.slug}`, play: `${baseUrl}/play/${c.slug}` },
  }
}

export async function listCampaignsSummary() {
  const r = await db().query<CampaignRow & {
    players: number; plays: number; wins: number; prizes_total: number; prizes_remaining: number
  }>(`
    SELECT c.*,
      (SELECT count(*)::int FROM players p WHERE p.campaign_id = c.id) AS players,
      (SELECT count(*)::int FROM plays p WHERE p.campaign_id = c.id) AS plays,
      (SELECT count(*)::int FROM wins w WHERE w.campaign_id = c.id) AS wins,
      (SELECT coalesce(sum(pr.stock_total), 0)::int FROM prizes pr WHERE pr.campaign_id = c.id) AS prizes_total,
      (SELECT coalesce(sum(greatest(pr.stock_total - (SELECT count(*) FROM wins w WHERE w.prize_id = pr.id), 0)), 0)::int
         FROM prizes pr WHERE pr.campaign_id = c.id AND pr.active) AS prizes_remaining
    FROM campaigns c ORDER BY c.created_at DESC`)
  return r.rows.map(c => ({
    id: c.id,
    slug: c.slug,
    name: c.name,
    clientName: c.client_name,
    startsAt: iso(c.starts_at),
    endsAt: iso(c.ends_at),
    status: c.status,
    state: campaignState(c),
    gameType: c.game_type,
    maxPlaysPerPlayer: c.max_plays_per_player,
    logoUrl: logoUrl(c),
    players: c.players,
    plays: c.plays,
    wins: c.wins,
    prizesRemaining: c.prizes_remaining,
    prizesTotal: c.prizes_total,
  }))
}

// ---- Validation ----

export interface PrizeInput {
  id?: string
  name: string
  description: string
  stockTotal: number
  weight: number
  dailyCap: number | null
  active: boolean
}

export interface CampaignInput {
  slug: string
  name: string
  clientName: string
  startsAt: Date
  endsAt: Date
  status: CampaignStatus
  winProbability: number
  maxPlaysPerPlayerPerDay: number | null
  /** undefined = not sent: keep the current value on update, none on create. */
  maxPlaysPerPlayer?: number | null
  ballTheme: string
  /** undefined = not sent: keep the current game on update, the claw on create. */
  gameType?: GameType
  prizes: PrizeInput[]
}

export class ValidationError extends Error {
  constructor(public fields: Record<string, string>) {
    super(Object.values(fields)[0] ?? 'Données invalides.')
  }
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const STATUSES: CampaignStatus[] = ['draft', 'active', 'archived']
const text = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : ''
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

/** Shape and range checks; uniqueness and "stock ≥ already won" need the database (checked in save). */
export function parseCampaignInput(body: unknown): CampaignInput {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const f: Record<string, string> = {}

  const slug = typeof b.slug === 'string' ? b.slug.trim().toLowerCase() : ''
  if (!slug) f.slug = "L'identifiant d'URL est obligatoire."
  else if (slug.length < 2 || slug.length > 60) f.slug = "L'identifiant d'URL doit faire entre 2 et 60 caractères."
  else if (!SLUG_RE.test(slug)) f.slug = 'Utilisez uniquement des minuscules sans accents, des chiffres et des tirets (ex. salon-velo-lyon).'

  const name = text(b.name, 120)
  if (!name) f.name = 'Le nom de la campagne est obligatoire.'
  const clientName = text(b.clientName, 120)
  if (!clientName) f.clientName = 'Le nom du client est obligatoire.'

  const startsAt = typeof b.startsAt === 'string' ? new Date(b.startsAt) : new Date(NaN)
  const endsAt = typeof b.endsAt === 'string' ? new Date(b.endsAt) : new Date(NaN)
  if (Number.isNaN(startsAt.getTime())) f.startsAt = 'Date de début invalide.'
  if (Number.isNaN(endsAt.getTime())) f.endsAt = 'Date de fin invalide.'
  else if (!f.startsAt && endsAt <= startsAt) f.endsAt = 'La fin doit être postérieure au début.'

  const status = (b.status ?? 'draft') as CampaignStatus
  if (!STATUSES.includes(status)) f.status = 'Statut inconnu (brouillon, active ou archivée).'

  const winProbability = b.winProbability === undefined ? 0.3 : Number(b.winProbability)
  if (typeof b.winProbability !== 'number' && b.winProbability !== undefined) f.winProbability = 'La probabilité de gain doit être un nombre entre 0 et 1.'
  else if (!(winProbability >= 0 && winProbability <= 1)) f.winProbability = 'La probabilité de gain doit être comprise entre 0 et 1 (ex. 0,3 pour 30 %).'

  const maxPlays = b.maxPlaysPerPlayerPerDay ?? null
  if (maxPlays !== null && !(isInt(maxPlays) && maxPlays >= 1 && maxPlays <= 1000))
    f.maxPlaysPerPlayerPerDay = 'Le nombre de parties par jour doit être un entier positif, ou vide pour illimité.'

  const maxTotal = b.maxPlaysPerPlayer
  if (maxTotal !== undefined && maxTotal !== null && !(isInt(maxTotal) && maxTotal >= 1 && maxTotal <= 1000))
    f.maxPlaysPerPlayer = 'Le nombre total de parties par personne doit être un entier positif, ou vide pour illimité.'

  const ballTheme = b.ballTheme === undefined || b.ballTheme === '' ? 'studio' : b.ballTheme
  if (!isTheme(ballTheme)) f.ballTheme = 'Thème de balles inconnu.'

  const gameType = b.gameType
  if (gameType !== undefined && !isGameType(gameType)) f.gameType = 'Jeu inconnu : choisissez « Pince » ou « Éclats ».'

  const prizes: PrizeInput[] = []
  const rawPrizes = b.prizes === undefined ? [] : b.prizes
  if (!Array.isArray(rawPrizes)) f.prizes = 'La liste des lots est invalide.'
  else if (rawPrizes.length > 100) f.prizes = '100 lots au maximum.'
  else rawPrizes.forEach((raw, i) => {
    const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const k = `prizes.${i}`
    const id = p.id === undefined || p.id === null || p.id === '' ? undefined : p.id
    if (id !== undefined && !isUuid(id)) f[`${k}.id`] = 'Identifiant de lot invalide.'
    const pname = text(p.name, 120)
    if (!pname) f[`${k}.name`] = 'Le nom du lot est obligatoire.'
    const stockTotal = p.stockTotal
    if (!(isInt(stockTotal) && stockTotal >= 0 && stockTotal <= 1_000_000)) f[`${k}.stockTotal`] = 'Le stock doit être un entier positif ou nul.'
    const weight = p.weight === undefined ? 1 : p.weight
    if (!(isInt(weight) && weight >= 0 && weight <= 10_000)) f[`${k}.weight`] = 'Le poids doit être un entier entre 0 et 10 000.'
    const dailyCap = p.dailyCap ?? null
    if (dailyCap !== null && !(isInt(dailyCap) && dailyCap >= 0)) f[`${k}.dailyCap`] = 'Le plafond journalier doit être un entier positif, ou vide pour aucun plafond.'
    prizes.push({
      id: id as string | undefined,
      name: pname,
      description: text(p.description, 500),
      stockTotal: stockTotal as number,
      weight: weight as number,
      dailyCap: dailyCap as number | null,
      active: p.active === undefined ? true : p.active === true,
    })
  })
  const ids = prizes.map(p => p.id).filter(Boolean)
  if (new Set(ids).size !== ids.length) f.prizes = 'Un même lot apparaît deux fois.'

  if (Object.keys(f).length) throw new ValidationError(f)
  return {
    slug, name, clientName, startsAt, endsAt, status,
    winProbability, maxPlaysPerPlayerPerDay: maxPlays as number | null,
    maxPlaysPerPlayer: maxTotal as number | null | undefined, ballTheme: ballTheme as string,
    gameType: gameType as GameType | undefined, prizes,
  }
}

// ---- Writes ----

async function assertSlugFree(q: Queryable, slug: string, exceptId?: string) {
  const r = await q.query<{ id: string }>('SELECT id FROM campaigns WHERE slug = $1', [slug])
  if (r.rows[0] && r.rows[0].id !== exceptId) throw new ValidationError({ slug: 'Cet identifiant d\'URL est déjà utilisé par une autre campagne.' })
}

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === '23505'

export async function createCampaign(input: CampaignInput) {
  try {
    return await db().tx(async q => {
      await assertSlugFree(q, input.slug)
      const r = await q.query<CampaignRow>(
        `INSERT INTO campaigns (slug, client_name, name, starts_at, ends_at, status, win_probability, max_plays_per_player_per_day, ball_theme, max_plays_per_player, game_type)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [input.slug, input.clientName, input.name, input.startsAt.toISOString(), input.endsAt.toISOString(), input.status,
          input.winProbability, input.maxPlaysPerPlayerPerDay, input.ballTheme, input.maxPlaysPerPlayer ?? null, input.gameType ?? 'claw'])
      const c = r.rows[0]
      await replacePrizes(q, c.id, input.prizes)
      return c
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new ValidationError({ slug: 'Cet identifiant d\'URL est déjà utilisé par une autre campagne.' })
    throw e
  }
}

export async function updateCampaign(id: string, input: CampaignInput) {
  try {
    return await db().tx(async q => {
      const cur = await q.query<CampaignRow>('SELECT * FROM campaigns WHERE id = $1 FOR UPDATE', [id])
      if (!cur.rows[0]) return null
      await assertSlugFree(q, input.slug, id)
      const r = await q.query<CampaignRow>(
        `UPDATE campaigns SET slug = $2, client_name = $3, name = $4, starts_at = $5, ends_at = $6, status = $7,
           win_probability = $8, max_plays_per_player_per_day = $9, ball_theme = $10,
           max_plays_per_player = CASE WHEN $11::boolean THEN $12::int ELSE max_plays_per_player END,
           game_type = coalesce($13::text, game_type), updated_at = now()
         WHERE id = $1 RETURNING *`,
        [id, input.slug, input.clientName, input.name, input.startsAt.toISOString(), input.endsAt.toISOString(), input.status,
          input.winProbability, input.maxPlaysPerPlayerPerDay, input.ballTheme,
          input.maxPlaysPerPlayer !== undefined, input.maxPlaysPerPlayer ?? null, input.gameType ?? null])
      await replacePrizes(q, id, input.prizes)
      return r.rows[0]
    })
  } catch (e) {
    if (isUniqueViolation(e)) throw new ValidationError({ slug: 'Cet identifiant d\'URL est déjà utilisé par une autre campagne.' })
    throw e
  }
}

/**
 * The submitted list replaces the campaign's prizes: listed ones are updated or created, missing
 * ones are deleted, or only deactivated when someone already won them.
 * Runs inside the campaign transaction, with the campaign row locked so no draw runs meanwhile.
 */
async function replacePrizes(q: Queryable, campaignId: string, prizes: PrizeInput[]) {
  const existing = await listPrizes(campaignId, q)
  const byId = new Map(existing.map(p => [p.id, p]))
  const fields: Record<string, string> = {}
  prizes.forEach((p, i) => {
    if (!p.id) return
    const cur = byId.get(p.id)
    if (!cur) fields[`prizes.${i}.id`] = "Ce lot n'appartient pas à cette campagne."
    else if (p.stockTotal < cur.won) fields[`prizes.${i}.stockTotal`] = `Le stock ne peut pas être inférieur aux ${cur.won} lot(s) déjà gagné(s).`
  })
  if (Object.keys(fields).length) throw new ValidationError(fields)

  const kept = new Set(prizes.map(p => p.id).filter(Boolean))
  for (const cur of existing) {
    if (kept.has(cur.id)) continue
    if (cur.won > 0) await q.query('UPDATE prizes SET active = false WHERE id = $1', [cur.id])
    else await q.query('DELETE FROM prizes WHERE id = $1', [cur.id])
  }
  let order = 0
  for (const p of prizes) {
    const vals = [p.name, p.description, p.stockTotal, p.weight, p.dailyCap, order++, p.active]
    if (p.id) {
      await q.query(`UPDATE prizes SET name = $2, description = $3, stock_total = $4, weight = $5, daily_cap = $6,
        sort_order = $7, active = $8 WHERE id = $1`, [p.id, ...vals])
    } else {
      await q.query(`INSERT INTO prizes (campaign_id, name, description, stock_total, weight, daily_cap, sort_order, active)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [campaignId, ...vals])
    }
  }
  // Inactive prizes kept only for their history go last.
  for (const cur of existing) {
    if (!kept.has(cur.id) && cur.won > 0) await q.query('UPDATE prizes SET sort_order = $2 WHERE id = $1', [cur.id, order++])
  }
}

export async function archiveCampaign(id: string) {
  if (!isUuid(id)) return false
  const r = await db().query<{ id: string }>(
    `UPDATE campaigns SET status = 'archived', updated_at = now() WHERE id = $1 RETURNING id`, [id])
  return r.rows.length > 0
}

export async function duplicateCampaign(id: string) {
  return db().tx(async q => {
    const src = (await q.query<CampaignRow>('SELECT * FROM campaigns WHERE id = $1', [id])).rows[0]
    if (!src) return null
    const base = `${src.slug}-copie`.slice(0, 54)
    let slug = base
    for (let n = 2; (await q.query('SELECT 1 FROM campaigns WHERE slug = $1', [slug])).rows.length; n++) slug = `${base}-${n}`
    const c = (await q.query<CampaignRow>(
      `INSERT INTO campaigns (slug, client_name, name, starts_at, ends_at, status, win_probability, max_plays_per_player_per_day, ball_theme, max_plays_per_player, game_type, logo_updated_at)
       VALUES ($1, $2, $3, $4, $5, 'draft', $6, $7, $8, $9, $10, $11) RETURNING *`,
      [slug, src.client_name, `${src.name} (copie)`.slice(0, 120), src.starts_at, src.ends_at, src.win_probability,
        src.max_plays_per_player_per_day, src.ball_theme, src.max_plays_per_player, src.game_type, src.logo_updated_at])).rows[0]
    await q.query(`INSERT INTO campaign_logos (campaign_id, mime, data)
      SELECT $1, mime, data FROM campaign_logos WHERE campaign_id = $2`, [c.id, src.id])
    await q.query(`INSERT INTO prizes (campaign_id, name, description, stock_total, weight, daily_cap, sort_order, active)
      SELECT $1, name, description, stock_total, weight, daily_cap, sort_order, active FROM prizes
      WHERE campaign_id = $2`, [c.id, src.id])
    return c
  })
}
