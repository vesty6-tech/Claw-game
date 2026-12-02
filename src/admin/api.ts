// Typed client for the back-office API (/api/admin/*). Follows the shared contract.
// In dev only, `?mock=1` (or localStorage.adminMock = '1') swaps in an in-memory mock;
// the guard is `import.meta.env.DEV && …`, so production builds drop the mock entirely.

import type {
  Campaign, CampaignInput, CampaignSummary, PlayersPage, Stats, StatsRange, Win,
} from './types'

export class ApiError extends Error {
  status: number
  fields: Record<string, string>
  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

export interface AdminApi {
  login(password: string): Promise<void>
  logout(): Promise<void>
  me(): Promise<boolean>
  listCampaigns(): Promise<CampaignSummary[]>
  getCampaign(id: string): Promise<Campaign>
  createCampaign(input: CampaignInput): Promise<Campaign>
  updateCampaign(id: string, input: CampaignInput): Promise<Campaign>
  archiveCampaign(id: string): Promise<void>
  duplicateCampaign(id: string): Promise<Campaign>
  stats(id: string, range?: StatsRange): Promise<Stats>
  players(id: string, opts: { q?: string; page?: number; pageSize?: number }): Promise<PlayersPage>
  playersCsv(id: string, optInOnly: boolean): Promise<Blob>
  wins(id: string, q?: string): Promise<Win[]>
  redeemWin(winId: string, redeemed: boolean): Promise<Win>
  /** Client logo: PNG, JPEG or WebP bytes (the form converts other formats first). */
  uploadLogo(id: string, image: Blob): Promise<Campaign>
  removeLogo(id: string): Promise<Campaign>
}

// ---- 401 handling: any call that comes back unauthorized sends the app back to login.
type Listener = () => void
const unauthorizedListeners = new Set<Listener>()
export function onUnauthorized(fn: Listener) {
  unauthorizedListeners.add(fn)
  return () => { unauthorizedListeners.delete(fn) }
}
export function emitUnauthorized() { unauthorizedListeners.forEach(fn => fn()) }

// ---- HTTP implementation
const BASE = '/api/admin'

async function request<T>(method: string, path: string, body?: unknown, opts: { raw?: boolean; quiet401?: boolean } = {}): Promise<T> {
  let res: Response
  const blob = body instanceof Blob
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': blob ? body.type || 'application/octet-stream' : 'application/json' },
      body: body === undefined ? undefined : blob ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'Connexion au serveur impossible. Vérifiez votre réseau.')
  }
  if (res.status === 401 && !opts.quiet401) emitUnauthorized()
  if (!res.ok) {
    let message = defaultMessage(res.status)
    let fields: Record<string, string> = {}
    try {
      const data = await res.json()
      if (data && typeof data.error === 'string') message = data.error
      if (data && data.fields && typeof data.fields === 'object') fields = data.fields
    } catch { /* not JSON */ }
    throw new ApiError(res.status, message, fields)
  }
  if (opts.raw) return (await res.blob()) as T
  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

function defaultMessage(status: number) {
  if (status === 401) return 'Session expirée. Reconnectez-vous.'
  if (status === 404) return 'Élément introuvable.'
  if (status === 429) return 'Trop de tentatives. Réessayez dans quelques minutes.'
  if (status === 503) return "L'administration est désactivée sur ce serveur."
  if (status >= 500) return 'Erreur du serveur. Réessayez dans un instant.'
  return 'La requête a échoué.'
}

function qs(params: Record<string, string | number | undefined | null>) {
  const s = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v))
  const str = s.toString()
  return str ? '?' + str : ''
}

const enc = encodeURIComponent

export const httpApi: AdminApi = {
  login: password => request('POST', '/login', { password }, { quiet401: true }),
  logout: () => request('POST', '/logout'),
  me: async () => {
    try { await request('GET', '/me', undefined, { quiet401: true }); return true }
    catch (e) { if (e instanceof ApiError && e.status === 401) return false; throw e }
  },
  listCampaigns: () => request('GET', '/campaigns'),
  getCampaign: id => request('GET', `/campaigns/${enc(id)}`),
  createCampaign: input => request('POST', '/campaigns', input),
  updateCampaign: (id, input) => request('PUT', `/campaigns/${enc(id)}`, input),
  archiveCampaign: id => request('DELETE', `/campaigns/${enc(id)}`),
  duplicateCampaign: id => request('POST', `/campaigns/${enc(id)}/duplicate`),
  stats: (id, range = {}) => request('GET', `/campaigns/${enc(id)}/stats${qs({ from: range.from, to: range.to })}`),
  players: (id, o) => request('GET', `/campaigns/${enc(id)}/players${qs({ q: o.q, page: o.page ?? 1, pageSize: o.pageSize ?? 50 })}`),
  playersCsv: (id, optInOnly) => request('GET', `/campaigns/${enc(id)}/players.csv${optInOnly ? '?optIn=1' : ''}`, undefined, { raw: true }),
  wins: (id, q) => request('GET', `/campaigns/${enc(id)}/wins${qs({ q })}`),
  redeemWin: (winId, redeemed) => request('POST', `/wins/${enc(winId)}/redeem`, { redeemed }),
  uploadLogo: (id, image) => request('PUT', `/campaigns/${enc(id)}/logo`, image),
  removeLogo: id => request('DELETE', `/campaigns/${enc(id)}/logo`),
}

// ---- Implementation selection (mock in dev only)
function mockRequested(): boolean {
  try {
    const p = new URLSearchParams(window.location.search).get('mock')
    if (p === '1') localStorage.setItem('adminMock', '1')
    if (p === '0') localStorage.removeItem('adminMock')
    return localStorage.getItem('adminMock') === '1'
  } catch {
    return false
  }
}

export const usingMock: boolean = import.meta.env.DEV && mockRequested()

const impl: Promise<AdminApi> = import.meta.env.DEV && usingMock
  ? import('./mock').then(m => m.createMockApi())
  : Promise.resolve(httpApi)

// Proxy so callers just `api.listCampaigns()` regardless of the backing implementation.
export const api: AdminApi = new Proxy({} as AdminApi, {
  get(_t, key: keyof AdminApi) {
    return (...args: unknown[]) => impl.then(a => (a[key] as (...x: unknown[]) => unknown)(...args))
  },
})
