import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { api, ApiError } from './api'
import { BALL_THEMES, GAME_TYPES, type Campaign, type CampaignInput, type CampaignStatus, type GameType } from './types'
import { linkProps, navigate, paths } from './router'
import { Confirm, Field, GAME_LABEL, Icon, Loading, StateBadge, Toggle, gameOf, useToast } from './ui'
import { SLUG_RE, fmtInt, fmtPct, fromParisInput, slugify, toParisInput } from './format'

interface PrizeDraft {
  key: string
  id?: string
  name: string
  description: string
  stockTotal: string
  weight: string
  dailyCap: string
  active: boolean
  won: number
}

interface Draft {
  clientName: string
  name: string
  slug: string
  startsAt: string // Paris wall time "YYYY-MM-DDTHH:mm"
  endsAt: string
  status: CampaignStatus
  winPct: number
  gameType: GameType
  maxTotal: string // total plays per person over the campaign ('' = unlimited)
  maxPlays: string // per day
  ballTheme: string
  /** Current logo URL, a freshly chosen image (data: URL), or null for none. */
  logo: string | null
  prizes: PrizeDraft[]
}

let keySeq = 0
const newKey = () => `p${++keySeq}`
const emptyPrize = (): PrizeDraft => ({ key: newKey(), name: '', description: '', stockTotal: '10', weight: '1', dailyCap: '', active: true, won: 0 })

function nextHour(offsetDays: number, hour: number) {
  const d = new Date(Date.now() + offsetDays * 86_400_000)
  const day = toParisInput(d.toISOString()).slice(0, 10)
  return `${day}T${String(hour).padStart(2, '0')}:00`
}

function blankDraft(): Draft {
  return {
    clientName: '', name: '', slug: '', startsAt: nextHour(7, 10), endsAt: nextHour(9, 19), status: 'draft',
    winPct: 30, gameType: 'claw', maxTotal: '', maxPlays: '', ballTheme: 'studio', logo: null, prizes: [emptyPrize()],
  }
}

function fromCampaign(c: Campaign): Draft {
  return {
    clientName: c.clientName, name: c.name, slug: c.slug, startsAt: toParisInput(c.startsAt), endsAt: toParisInput(c.endsAt),
    status: c.status, winPct: Math.round(c.winProbability * 100), gameType: gameOf(c.gameType),
    maxTotal: c.maxPlaysPerPlayer == null ? '' : String(c.maxPlaysPerPlayer), maxPlays: c.maxPlaysPerPlayerPerDay == null ? '' : String(c.maxPlaysPerPlayerPerDay),
    ballTheme: c.ballTheme || 'studio',
    logo: c.logoUrl ?? null,
    prizes: c.prizes.map(p => ({
      key: newKey(), id: p.id, name: p.name, description: p.description ?? '', stockTotal: String(p.stockTotal), weight: String(p.weight),
      dailyCap: p.dailyCap == null ? '' : String(p.dailyCap), active: p.active, won: p.won,
    })),
  }
}

/** Comparable snapshot of a draft (ignores React keys). */
const snap = (d: Draft) => JSON.stringify({ ...d, prizes: d.prizes.map(({ key: _k, ...p }) => p) })

const toInt = (s: string) => (s.trim() === '' ? NaN : Number(s))
const isInt = (n: number) => Number.isInteger(n)

function toInput(d: Draft): CampaignInput {
  return {
    slug: d.slug.trim(), name: d.name.trim(), clientName: d.clientName.trim(),
    startsAt: fromParisInput(d.startsAt), endsAt: fromParisInput(d.endsAt), status: d.status,
    winProbability: d.winPct / 100,
    gameType: d.gameType,
    maxPlaysPerPlayer: d.maxTotal.trim() === '' ? null : toInt(d.maxTotal),
    maxPlaysPerPlayerPerDay: d.maxPlays.trim() === '' ? null : toInt(d.maxPlays),
    ballTheme: d.ballTheme,
    prizes: d.prizes.map(p => ({
      ...(p.id ? { id: p.id } : {}),
      name: p.name.trim(), description: p.description.trim(), stockTotal: toInt(p.stockTotal), weight: toInt(p.weight),
      dailyCap: p.dailyCap.trim() === '' ? null : toInt(p.dailyCap), active: p.active,
    })),
  }
}

function validate(d: Draft): Record<string, string> {
  const f: Record<string, string> = {}
  if (!d.clientName.trim()) f.clientName = 'Indiquez le nom du client.'
  if (!d.name.trim()) f.name = 'Indiquez le nom de la campagne.'
  if (!d.slug.trim()) f.slug = "L'identifiant d'URL est obligatoire."
  else if (d.slug.trim().length < 2) f.slug = 'Au moins 2 caractères.'
  else if (!SLUG_RE.test(d.slug.trim())) f.slug = 'Uniquement des minuscules non accentuées, des chiffres et des tirets.'
  const s = fromParisInput(d.startsAt), e = fromParisInput(d.endsAt)
  if (!s) f.startsAt = 'Date de début requise.'
  if (!e) f.endsAt = 'Date de fin requise.'
  else if (s && e <= s) f.endsAt = 'La fin doit être après le début.'
  if (!GAME_TYPES.includes(d.gameType)) f.gameType = 'Choisissez le jeu.'
  if (d.maxTotal.trim() !== '') {
    const n = toInt(d.maxTotal)
    if (!isInt(n) || n < 1) f.maxPlaysPerPlayer = 'Nombre entier ≥ 1, ou laissez vide pour illimité.'
  }
  if (d.maxPlays.trim() !== '') {
    const n = toInt(d.maxPlays)
    if (!isInt(n) || n < 1) f.maxPlaysPerPlayerPerDay = 'Nombre entier ≥ 1, ou laissez vide pour illimité.'
  }
  d.prizes.forEach((p, i) => {
    if (!p.name.trim()) f[`prizes.${i}.name`] = 'Nom requis.'
    const st = toInt(p.stockTotal)
    if (!isInt(st) || st < 0) f[`prizes.${i}.stockTotal`] = 'Entier ≥ 0.'
    else if (st < p.won) f[`prizes.${i}.stockTotal`] = `Min. ${p.won} (déjà gagnés).`
    const w = toInt(p.weight)
    if (!isInt(w) || w < 0 || w > 10_000) f[`prizes.${i}.weight`] = 'Entier de 0 à 10 000.'
    if (p.dailyCap.trim() !== '') {
      const c = toInt(p.dailyCap)
      if (!isInt(c) || c < 0) f[`prizes.${i}.dailyCap`] = 'Entier ≥ 0.'
    }
  })
  return f
}

/** Field keys the form shows next to their control; anything else goes in the top alert. */
const INLINE = /^(clientName|name|slug|logo|startsAt|endsAt|status|winProbability|gameType|maxPlaysPerPlayer|maxPlaysPerPlayerPerDay|ballTheme|prizes|prizes\.\d+\.(name|stockTotal|weight|dailyCap))$/

const GAME_INFO: Record<GameType, string> = {
  claw: 'La pince attrape des balles dans la vitrine ; chaque balle remontée tente un lot.',
  slice: 'On tranche au geste des sphères lancées en l’air ; chaque joyau tranché tente un lot.',
}

const THEME_LABEL: Record<string, string> = {
  studio: 'Studio — perle, or, chrome', neon: 'Néon — couleurs vives', pastel: 'Pastel — tons doux', silver: 'Argent — métal',
}

const LOGO_MAX_SIDE = 1600
const LOGO_MAX_BYTES = 2.8 * 1024 * 1024

/**
 * Any image the browser can open (PNG, JPEG, WebP, SVG…) → a PNG of at most 1600 px a side,
 * as a data: URL; WebP when the PNG would be too heavy (photos). Transparency is kept.
 */
async function prepareLogo(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choisissez une image (PNG, JPG, WebP ou SVG).')
  if (file.size > 20 * 1024 * 1024) throw new Error('Image trop lourde (20 Mo maximum).')
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error('Image illisible. Essayez un PNG ou un JPG.'))
      i.src = url
    })
    // SVG without width/height: give it a working size.
    let w = img.naturalWidth || 1200, h = img.naturalHeight || Math.round(w / 3)
    const k = Math.min(1, LOGO_MAX_SIDE / Math.max(w, h))
    w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k))
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const g = c.getContext('2d')!
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, 0, 0, w, h)
    let out = c.toDataURL('image/png')
    if (out.length * 0.75 > LOGO_MAX_BYTES) out = c.toDataURL('image/webp', 0.9)
    if (out.length * 0.75 > LOGO_MAX_BYTES) throw new Error('Image trop détaillée : utilisez un logo plus simple ou plus petit.')
    return out
  } finally {
    URL.revokeObjectURL(url)
  }
}

function LogoField({ value, error, onChange, onError }: {
  value: string | null; error?: string; onChange: (v: string | null) => void; onError: (msg: string) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try { onChange(await prepareLogo(file)) } catch (e) { onError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Field label="Logo du client" error={error}
      hint="PNG, JPG, WebP ou SVG, fond transparent de préférence. Affiché au fond de la vitrine (Pince) ou au centre de la scène (Éclats).">
      {p => (
        <div className={`logo-pick ${value ? 'has' : ''}`}
          onDragOver={e => { e.preventDefault() }}
          onDrop={e => { e.preventDefault(); pick(e.dataTransfer.files[0]) }}>
          <div className="logo-prev" aria-hidden={!value}>
            {value ? <img src={value} alt="Logo du client" /> : <span>Aucun logo</span>}
          </div>
          <div className="logo-act">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden
              onChange={e => { pick(e.target.files?.[0]); e.target.value = '' }} />
            <button {...p} type="button" className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? 'Préparation…' : value ? 'Remplacer…' : 'Choisir une image…'}
            </button>
            {value && <button type="button" className="btn ghost" onClick={() => onChange(null)}>Retirer</button>}
            <span className="logo-drop">ou glissez l’image ici</span>
          </div>
        </div>
      )}
    </Field>
  )
}

/** Server field keys may be "prizes[0].stockTotal" or "prizes.0.stockTotal". */
const normFields = (fields: Record<string, string>) =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k.replace(/\[(\d+)\]/g, '.$1'), v]))

function probHelp(pct: number, game: GameType) {
  if (pct <= 0) return 'Aucune prise ne donnera de cadeau.'
  if (pct >= 100) return `Chaque ${game === 'slice' ? 'joyau tranché' : 'balle remontée'} donne un cadeau (tant qu’il reste du stock).`
  const in10 = pct / 10
  const txt = Number.isInteger(in10) ? String(in10) : in10.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
  if (pct < 10) {
    const oneIn = Math.round(100 / pct)
    return `≈ 1 prise sur ${oneIn} donne un cadeau.`
  }
  return `≈ ${txt} prise${in10 >= 2 ? 's' : ''} sur 10 donne${in10 >= 2 ? 'nt' : ''} un cadeau.`
}

export default function CampaignForm({ id }: { id?: string }) {
  const editing = !!id
  const toast = useToast()
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [initDraft] = useState<Draft | null>(() => (editing ? null : blankDraft()))
  const [draft, setDraft] = useState<Draft | null>(initDraft)
  const [initial, setInitial] = useState<string>(() => (initDraft ? snap(initDraft) : ''))
  const [slugTouched, setSlugTouched] = useState(editing)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState<null | 'archive'>(null)
  const errRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.title = `${editing ? 'Modifier la campagne' : 'Nouvelle campagne'} · Back-office`
    if (!id) return
    api.getCampaign(id).then(c => {
      setCampaign(c)
      const d = fromCampaign(c)
      setDraft(d)
      setInitial(snap(d))
    }).catch(e => setLoadError(e.message))
  }, [id, editing])

  const dirty = useMemo(() => (draft ? snap(draft) !== initial : false), [draft, initial])

  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  if (loadError) return <div className="alert err" role="alert">{loadError}</div>
  if (!draft) return <Loading />

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft(d => {
      if (!d) return d
      const next = { ...d, [k]: v }
      if (k === 'name' && !slugTouched) next.slug = slugify(v as string)
      return next
    })
    const fk = k === 'maxPlays' ? 'maxPlaysPerPlayerPerDay' : k === 'maxTotal' ? 'maxPlaysPerPlayer' : k === 'winPct' ? 'winProbability' : k
    if (errors[fk as string] || (k === 'name' && errors.slug && !slugTouched)) setErrors(e => { const n = { ...e }; delete n[fk as string]; if (k === 'name') delete n.slug; return n })
  }
  const setPrize = (i: number, patch: Partial<PrizeDraft>) => {
    setDraft(d => d && { ...d, prizes: d.prizes.map((p, j) => (j === i ? { ...p, ...patch } : p)) })
    const keys = Object.keys(patch).map(k => `prizes.${i}.${k}`)
    if (keys.some(k => errors[k])) setErrors(e => { const n = { ...e }; keys.forEach(k => delete n[k]); return n })
  }
  const movePrize = (i: number, dir: -1 | 1) => {
    setDraft(d => {
      if (!d) return d
      const ps = [...d.prizes]
      const j = i + dir
      if (j < 0 || j >= ps.length) return d
      ;[ps[i], ps[j]] = [ps[j], ps[i]]
      return { ...d, prizes: ps }
    })
    setErrors(e => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith('prizes.'))))
  }
  const removePrize = (i: number) => {
    setDraft(d => d && { ...d, prizes: d.prizes.filter((_, j) => j !== i) })
    setErrors(e => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith('prizes.'))))
  }

  const activeWeights = draft.prizes.filter(p => p.active).reduce((a, p) => a + (isInt(toInt(p.weight)) && toInt(p.weight) > 0 ? toInt(p.weight) : 0), 0)
  const totalStock = draft.prizes.filter(p => p.active).reduce((a, p) => a + (isInt(toInt(p.stockTotal)) ? toInt(p.stockTotal) : 0), 0)
  const totalWon = draft.prizes.reduce((a, p) => a + p.won, 0)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const f = validate(draft)
    setErrors(f)
    setFormError('')
    if (Object.keys(f).length) {
      setFormError('Certains champs sont à corriger.')
      requestAnimationFrame(() => errRef.current?.focus())
      return
    }
    setSaving(true)
    try {
      const input = toInput(draft)
      const saved = editing ? await api.updateCampaign(id!, input) : await api.createCampaign(input)
      let logoError = ''
      if (draft.logo !== (saved.logoUrl ?? null)) {
        try {
          if (draft.logo?.startsWith('data:')) await api.uploadLogo(saved.id, await (await fetch(draft.logo)).blob())
          else if (!draft.logo) await api.removeLogo(saved.id)
        } catch (err) { logoError = (err as Error).message }
      }
      setInitial(snap(draft))
      if (logoError) toast(`Campagne enregistrée, mais le logo n’a pas pu être envoyé : ${logoError}`, 'err')
      else toast(editing ? 'Campagne enregistrée.' : 'Campagne créée.')
      navigate(paths.detail(saved.id))
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) {
        const fields = normFields(err.fields)
        setErrors(fields)
        const stray = Object.entries(fields).filter(([k]) => !INLINE.test(k)).map(([, v]) => v)
        setFormError(['Certains champs sont à corriger.', ...stray].join(' '))
      } else {
        setFormError((err as Error).message)
      }
      requestAnimationFrame(() => errRef.current?.focus())
    } finally {
      setSaving(false)
    }
  }

  const duplicate = async () => {
    try {
      const c = await api.duplicateCampaign(id!)
      toast('Campagne dupliquée en brouillon.')
      navigate(paths.edit(c.id))
    } catch (e) { toast((e as Error).message, 'err') }
  }
  const archive = async () => {
    try {
      await api.archiveCampaign(id!)
      toast('Campagne archivée.')
      navigate(paths.list())
    } catch (e) { toast((e as Error).message, 'err') }
    setConfirm(null)
  }

  const origin = window.location.origin
  const slugChanged = editing && campaign && draft.slug !== campaign.slug

  return (
    <form onSubmit={submit} noValidate>
      <div className="crumbs">
        <a {...linkProps(paths.list())}>Campagnes</a><span aria-hidden="true">/</span>
        {editing && campaign ? <><a {...linkProps(paths.detail(campaign.id))}>{campaign.name}</a><span aria-hidden="true">/</span><span>Modifier</span></> : <span>Nouvelle</span>}
      </div>
      <div className="ph">
        <div>
          <h1>{editing ? 'Modifier la campagne' : 'Nouvelle campagne'}</h1>
          {campaign && <div className="meta"><StateBadge state={campaign.state} /><span>{campaign.clientName}</span></div>}
        </div>
        {editing && (
          <div className="actions">
            <button type="button" className="btn" onClick={duplicate}><Icon name="dup" />Dupliquer</button>
            {campaign?.status !== 'archived' && <button type="button" className="btn danger" onClick={() => setConfirm('archive')}><Icon name="archive" />Archiver</button>}
          </div>
        )}
      </div>

      {formError && <div ref={errRef} tabIndex={-1} className="alert err" role="alert" style={{ marginBottom: 16 }}>{formError}</div>}

      <div className="form-grid">
        <div className="form-col">
          <section className="card">
            <div className="card-h"><h2>Identité</h2></div>
            <div className="card-b stack">
              <div className="row2">
                <Field label="Client" error={errors.clientName}>
                  {p => <input {...p} className="inp" value={draft.clientName} onChange={e => set('clientName', e.target.value)} placeholder="Ex. Digital Bike" maxLength={80} />}
                </Field>
                <Field label="Nom de la campagne" error={errors.name}>
                  {p => <input {...p} className="inp" value={draft.name} onChange={e => set('name', e.target.value)} placeholder="Ex. Salon du Vélo de Lyon" maxLength={100} />}
                </Field>
              </div>
              <Field label="Identifiant d'URL" error={errors.slug}
                hint={<>
                  <span className="slug-prev">{origin}/play/<b>{draft.slug || '…'}</b></span>
                  {slugChanged && <span className="alert warn" style={{ display: 'block', marginTop: 6 }}>Attention : les liens et QR codes déjà diffusés pour « {campaign!.slug} » ne fonctionneront plus.</span>}
                </>}>
                {p => (
                  <input {...p} className="inp" value={draft.slug} spellCheck={false} autoCapitalize="off" maxLength={60}
                    onChange={e => { setSlugTouched(true); set('slug', e.target.value.toLowerCase().replace(/\s+/g, '-')) }}
                    onBlur={() => draft.slug && set('slug', slugify(draft.slug))} placeholder="salon-velo-lyon" />
                )}
              </Field>
              <LogoField value={draft.logo} error={errors.logo} onChange={v => set('logo', v)}
                onError={msg => setErrors(e => ({ ...e, logo: msg }))} />
            </div>
          </section>

          <section className="card">
            <div className="card-h"><h2>Jeu</h2><span className="card-sub">Ce que voient l’écran et les téléphones</span></div>
            <div className="card-b">
              <div className="game-pick" role="radiogroup" aria-label="Jeu" aria-describedby={errors.gameType ? 'game-err' : undefined}
                aria-invalid={errors.gameType ? true : undefined}>
                {GAME_TYPES.map(g => (
                  <label key={g} className={`game-opt ${g}`}>
                    <input type="radio" name="gameType" value={g} checked={draft.gameType === g} onChange={() => set('gameType', g)} />
                    <span className="g-art" aria-hidden="true"><GameArt game={g} /></span>
                    <span className="g-txt">
                      <b>{GAME_LABEL[g]}</b>
                      <span>{GAME_INFO[g]}</span>
                    </span>
                    <span className="g-tick" aria-hidden="true"><Icon name="check" size={12} /></span>
                  </label>
                ))}
              </div>
              {errors.gameType && <span id="game-err" className="ferr" role="alert" style={{ display: 'block', marginTop: 8 }}>{errors.gameType}</span>}
              {editing && campaign && gameOf(campaign.gameType) !== draft.gameType && (
                <div className="alert warn" style={{ marginTop: 10 }}>
                  Changer de jeu ferme la partie en cours : l’écran et les téléphones connectés se rechargeront.
                </div>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-h"><h2>Période & publication</h2><span className="card-sub">Heure de Paris</span></div>
            <div className="card-b stack">
              <div className="row2">
                <Field label="Début" error={errors.startsAt}>
                  {p => <input {...p} className="inp" type="datetime-local" value={draft.startsAt} onChange={e => set('startsAt', e.target.value)} />}
                </Field>
                <Field label="Fin" error={errors.endsAt}>
                  {p => <input {...p} className="inp" type="datetime-local" value={draft.endsAt} min={draft.startsAt} onChange={e => set('endsAt', e.target.value)} />}
                </Field>
              </div>
              <Field label="Statut" error={errors.status}
                hint={draft.status === 'draft' ? 'Brouillon : invisible pour les joueurs, même pendant les dates.'
                  : draft.status === 'active' ? 'Active : le jeu ouvre automatiquement aux dates prévues.'
                    : 'Archivée : retirée de la liste, plus jouable.'}>
                {p => (
                  <select {...p} className="sel" value={draft.status} onChange={e => set('status', e.target.value as CampaignStatus)}>
                    <option value="draft">Brouillon</option>
                    <option value="active">Active</option>
                    <option value="archived">Archivée</option>
                  </select>
                )}
              </Field>
            </div>
          </section>
        </div>

        <div className="form-col">
          <section className="card">
            <div className="card-h"><h2>Règles du jeu</h2></div>
            <div className="card-b stack">
              <div className="field">
                <div className="prob-out">
                  <label className="lbl" htmlFor="winp">Probabilité de gain</label>
                  <b className="num">{draft.winPct} %</b>
                </div>
                <input id="winp" className="range" type="range" min={0} max={100} step={1} value={draft.winPct}
                  style={{ ['--p' as string]: `${draft.winPct}%` }} aria-describedby="winp-h" aria-valuetext={`${draft.winPct} %`}
                  onChange={e => set('winPct', Number(e.target.value))} />
                <div id="winp-h" className="prob-help">{probHelp(draft.winPct, draft.gameType)}</div>
                {errors.winProbability && <span className="ferr" role="alert">{errors.winProbability}</span>}
              </div>
              {draft.gameType === 'claw' && (
                <Field label="Thème des balles" error={errors.ballTheme}>
                  {p => (
                    <select {...p} className="sel" value={draft.ballTheme} onChange={e => set('ballTheme', e.target.value)}>
                      {BALL_THEMES.map(t => <option key={t} value={t}>{THEME_LABEL[t]}</option>)}
                      {!(BALL_THEMES as readonly string[]).includes(draft.ballTheme) && <option value={draft.ballTheme}>{draft.ballTheme}</option>}
                    </select>
                  )}
                </Field>
              )}
              <Field label="Parties au total par personne" error={errors.maxPlaysPerPlayer}
                hint={<>Laissez vide pour illimité.<br />Un seul lot par personne et par campagne.</>}>
                {p => <input {...p} className="inp num" inputMode="numeric" value={draft.maxTotal} placeholder="Illimité"
                  onChange={e => set('maxTotal', e.target.value.replace(/[^\d]/g, ''))} />}
              </Field>
              <Field label="Parties max. par joueur et par jour" error={errors.maxPlaysPerPlayerPerDay} hint="Laissez vide pour illimité.">
                {p => <input {...p} className="inp num" inputMode="numeric" value={draft.maxPlays} placeholder="Illimité"
                  onChange={e => set('maxPlays', e.target.value.replace(/[^\d]/g, ''))} />}
              </Field>
            </div>
          </section>
          <section className="card">
            <div className="card-h"><h2>Récapitulatif</h2></div>
            <div className="card-b stack" style={{ gap: 8, fontSize: 13.5 }}>
              <Recap label="Cadeaux actifs" value={`${draft.prizes.filter(p => p.active).length} / ${draft.prizes.length}`} />
              <Recap label="Stock total" value={fmtInt(totalStock)} />
              {editing && <Recap label="Déjà gagnés" value={fmtInt(totalWon)} />}
              <Recap label="Jeu" value={GAME_LABEL[draft.gameType]} />
              <Recap label={draft.gameType === 'slice' ? 'Gain par joyau tranché' : 'Gain par balle remontée'} value={`${draft.winPct} %`} />
            </div>
          </section>
        </div>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-h">
          <h2>Cadeaux</h2>
          <span className="card-sub">Tirage pondéré parmi les cadeaux actifs ayant du stock</span>
        </div>
        {errors.prizes && <div className="alert err" role="alert" style={{ margin: '12px 18px 0' }}>{errors.prizes}</div>}
        <div className="prizes" role="list">
          <div className="prize head" aria-hidden="true">
            <span /><span>Cadeau</span><span>Stock</span><span>Poids</span><span>Max / jour</span><span>Actif</span><span />
          </div>
          {draft.prizes.map((p, i) => {
            const w = toInt(p.weight)
            const share = p.active && activeWeights > 0 && isInt(w) && w > 0 ? w / activeWeights : 0
            const e = (k: string) => errors[`prizes.${i}.${k}`]
            const label = p.name.trim() || `Cadeau ${i + 1}`
            return (
              <div key={p.key} className={`prize ${p.active ? '' : 'off'}`} role="listitem" aria-label={label}>
                <div className="reorder">
                  <button type="button" onClick={() => movePrize(i, -1)} disabled={i === 0} aria-label={`Monter ${label}`}><Icon name="up" size={14} /></button>
                  <button type="button" onClick={() => movePrize(i, 1)} disabled={i === draft.prizes.length - 1} aria-label={`Descendre ${label}`}><Icon name="dn" size={14} /></button>
                </div>
                <div className="p-main">
                  <input className="inp" value={p.name} placeholder="Nom du cadeau" aria-label={`Nom du cadeau ${i + 1}`} maxLength={80}
                    aria-invalid={e('name') ? true : undefined} onChange={ev => setPrize(i, { name: ev.target.value })} />
                  {e('name') && <span className="ferr" role="alert">{e('name')}</span>}
                  <textarea className="ta" rows={1} value={p.description} placeholder="Description (facultatif, affichée au gagnant)" maxLength={200}
                    aria-label={`Description du cadeau ${i + 1}`} onChange={ev => setPrize(i, { description: ev.target.value })} />
                </div>
                <div className="c-stock">
                  <span className="cell-l">Stock</span>
                  <input className="inp num" inputMode="numeric" value={p.stockTotal} aria-label={`Stock de ${label}`}
                    aria-invalid={e('stockTotal') ? true : undefined} onChange={ev => setPrize(i, { stockTotal: ev.target.value.replace(/[^\d]/g, '') })} />
                  {e('stockTotal') ? <div className="ferr" role="alert">{e('stockTotal')}</div>
                    : p.won > 0 ? <div className={`won ${p.won >= toInt(p.stockTotal) ? 'full' : ''}`}>{fmtInt(p.won)} gagné{p.won > 1 ? 's' : ''}</div> : null}
                </div>
                <div className="c-weight">
                  <span className="cell-l">Poids</span>
                  <input className="inp num" inputMode="numeric" value={p.weight} aria-label={`Poids de ${label}`}
                    aria-invalid={e('weight') ? true : undefined} onChange={ev => setPrize(i, { weight: ev.target.value.replace(/[^\d]/g, '') })} />
                  {e('weight') ? <div className="ferr" role="alert">{e('weight')}</div>
                    : <div className="pct" title="Part de ce cadeau dans le tirage">{!p.active ? '—' : w === 0 ? 'jamais tiré' : fmtPct(share)}</div>}
                </div>
                <div className="c-cap">
                  <span className="cell-l">Max / jour</span>
                  <input className="inp num" inputMode="numeric" value={p.dailyCap} placeholder="—" aria-label={`Maximum par jour pour ${label} (vide = illimité)`}
                    aria-invalid={e('dailyCap') ? true : undefined} onChange={ev => setPrize(i, { dailyCap: ev.target.value.replace(/[^\d]/g, '') })} />
                  {e('dailyCap') && <div className="ferr" role="alert">{e('dailyCap')}</div>}
                </div>
                <div className="p-state" style={{ paddingTop: 7 }}>
                  <Toggle checked={p.active} onChange={v => setPrize(i, { active: v })} label={`${label} actif`} hideLabel />
                </div>
                <div className="act-cell">
                  <button type="button" className="btn ghost icon" onClick={() => (p.won > 0 ? setPrize(i, { active: false }) : removePrize(i))}
                    disabled={p.won > 0 && !p.active}
                    title={p.won > 0 ? 'Déjà gagné : ce cadeau ne peut qu’être désactivé' : 'Supprimer'}
                    aria-label={p.won > 0 ? `Désactiver ${label} (déjà gagné)` : `Supprimer ${label}`}>
                    <Icon name={p.won > 0 ? 'archive' : 'trash'} />
                  </button>
                </div>
              </div>
            )
          })}
          {draft.prizes.length === 0 && <div className="empty" style={{ padding: 24 }}>Aucun cadeau : chaque prise affichera « Pas de chance ».</div>}
        </div>
        <div className="prizes-foot">
          <button type="button" className="btn sm" onClick={() => setDraft(d => d && { ...d, prizes: [...d.prizes, emptyPrize()] })}>
            <Icon name="plus" />Ajouter un cadeau
          </button>
          <span className="card-sub">Le poids est relatif : un cadeau de poids 2 sort deux fois plus souvent qu’un cadeau de poids 1 ; 0 = jamais tiré.</span>
        </div>
      </section>

      <div className="sticky-actions">
        <span className="dirty">{dirty ? 'Modifications non enregistrées' : editing ? 'Aucune modification' : ''}</span>
        <div className="grow" />
        <a className="btn ghost" {...linkProps(editing ? paths.detail(id!) : paths.list())}>Annuler</a>
        <button className="btn primary" type="submit" disabled={saving}>{saving ? 'Enregistrement…' : editing ? 'Enregistrer' : 'Créer la campagne'}</button>
      </div>

      {confirm === 'archive' && (
        <Confirm title="Archiver la campagne ?" danger confirmLabel="Archiver"
          body={<>La campagne « {campaign?.name} » ne sera plus jouable et quittera la liste principale. Les inscrits et statistiques sont conservés.</>}
          onConfirm={archive} onCancel={() => setConfirm(null)} />
      )}
    </form>
  )
}

/** Small Luxe clair vignettes: a claw over a pearl, a sphere split by a gold stroke. */
function GameArt({ game }: { game: GameType }) {
  if (game === 'claw') return (
    <svg viewBox="0 0 56 56" width="56" height="56">
      <defs>
        <radialGradient id="ga-pearl" cx="38%" cy="34%" r="70%"><stop offset="0" stopColor="#FFFFFF" /><stop offset=".55" stopColor="#F1EADF" /><stop offset="1" stopColor="#CFC3AE" /></radialGradient>
      </defs>
      <path d="M28 4v14" stroke="#8A6A3A" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="23.5" y="17" width="9" height="5" rx="1.5" fill="#B08D57" />
      <path d="M25 22 17 31c-1.6 1.8-1.4 4 .4 5.6l2.4 2" stroke="#8A6A3A" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M31 22l8 9c1.6 1.8 1.4 4-.4 5.6l-2.4 2" stroke="#8A6A3A" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="28" cy="40" r="8" fill="url(#ga-pearl)" stroke="rgba(28,26,23,.12)" />
      <path d="M12 51h32" stroke="rgba(176,141,87,.45)" strokeWidth="1" strokeLinecap="round" />
    </svg>
  )
  return (
    <svg viewBox="0 0 56 56" width="56" height="56">
      <defs>
        <radialGradient id="ga-gold" cx="36%" cy="32%" r="72%"><stop offset="0" stopColor="#F3E2B8" /><stop offset=".5" stopColor="#C9A465" /><stop offset="1" stopColor="#8A6A3A" /></radialGradient>
      </defs>
      <g transform="rotate(-42 28 30)">
        <path d="M19 28a10 10 0 0 1 20 0z" fill="url(#ga-gold)" transform="translate(0 -2.2)" />
        <path d="M19 30a10 10 0 0 0 20 0z" fill="url(#ga-gold)" transform="translate(0 2.2)" />
      </g>
      <path d="M9 47 47 13" stroke="#B08D57" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M9 47 47 13" stroke="#FFFFFF" strokeWidth=".5" strokeLinecap="round" opacity=".8" />
      <circle cx="14" cy="16" r="1.2" fill="#D9C08C" /><circle cx="44" cy="42" r="1" fill="#D9C08C" /><circle cx="41" cy="8" r=".8" fill="#D9C08C" />
    </svg>
  )
}

function Recap({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
      <span style={{ color: 'var(--muted-ink)' }}>{label}</span><b className="num" style={{ fontWeight: 600 }}>{value}</b>
    </div>
  )
}
