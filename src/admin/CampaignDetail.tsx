import { useCallback, useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { api } from './api'
import type { Campaign, Stats, StatsRange } from './types'
import { linkProps, navigate, paths, type Tab } from './router'
import { Confirm, GameBadge, Icon, Loading, StateBadge, copyText, downloadBlob, gameOf, useToast } from './ui'
import { DailyChart, HourChart } from './charts'
import { addDays, fmtDateLong, fmtInt, fmtPct, fmtRange, fmtTime, fmtTotalCap, parisDay, todayParis } from './format'
import PlayersTab from './PlayersTab'
import ClaimsTab from './ClaimsTab'

export default function CampaignDetail({ id, tab }: { id: string; tab: Tab }) {
  const toast = useToast()
  const [c, setC] = useState<Campaign | null>(null)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)

  useEffect(() => {
    api.getCampaign(id).then(x => { setC(x); document.title = `${x.name} · Back-office` }).catch(e => setError(e.message))
  }, [id])

  if (error) return (
    <>
      <div className="crumbs"><a {...linkProps(paths.list())}>Campagnes</a></div>
      <div className="alert err" role="alert">{error}</div>
    </>
  )
  if (!c) return <Loading />

  const duplicate = async () => {
    try {
      const d = await api.duplicateCampaign(c.id)
      toast('Campagne dupliquée en brouillon.')
      navigate(paths.edit(d.id))
    } catch (e) { toast((e as Error).message, 'err') }
  }
  const archive = async () => {
    try {
      await api.archiveCampaign(c.id)
      toast('Campagne archivée.')
      navigate(paths.list())
    } catch (e) { toast((e as Error).message, 'err') }
    setConfirm(false)
  }
  const setTab = (t: Tab) => navigate(paths.detail(c.id, t), { replace: true })

  return (
    <>
      <div className="crumbs"><a {...linkProps(paths.list())}>Campagnes</a><span aria-hidden="true">/</span><span>{c.clientName}</span></div>
      <div className="ph">
        <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 16 }}>
          {c.logoUrl && <img className="ph-logo" src={c.logoUrl} alt={`Logo ${c.clientName}`} />}
          <div style={{ minWidth: 0 }}>
          <h1>{c.name}</h1>
          <div className="meta">
            <StateBadge state={c.state} />
            <GameBadge game={gameOf(c.gameType)} />
            <span>{c.clientName}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="cal" size={14} />{fmtRange(c.startsAt, c.endsAt)}</span>
            <span>Gain : {Math.round(c.winProbability * 100)} %</span>
            {c.maxPlaysPerPlayer ? <span>{fmtTotalCap(c.maxPlaysPerPlayer)}</span> : null}
            {c.maxPlaysPerPlayerPerDay ? <span>{c.maxPlaysPerPlayerPerDay} parties / joueur / jour</span>
              : !c.maxPlaysPerPlayer ? <span>Parties illimitées</span> : null}
          </div>
          </div>
        </div>
        <div className="actions">
          <a className="btn primary" {...linkProps(paths.edit(c.id))}><Icon name="edit" />Modifier</a>
          <button className="btn" onClick={duplicate}><Icon name="dup" />Dupliquer</button>
          {c.status !== 'archived' && <button className="btn danger" onClick={() => setConfirm(true)}><Icon name="archive" />Archiver</button>}
        </div>
      </div>

      <Links c={c} />

      <div className="tabs" role="tablist" aria-label="Sections de la campagne">
        {([['stats', 'Tableau de bord'], ['players', 'Joueurs'], ['claims', 'Cadeaux remis']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`panel-${k}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'stats' && <Dashboard c={c} />}
        {tab === 'players' && <PlayersTab c={c} />}
        {tab === 'claims' && <ClaimsTab c={c} />}
      </div>

      {confirm && (
        <Confirm title="Archiver la campagne ?" danger confirmLabel="Archiver"
          body={<>« {c.name} » ne sera plus jouable et quittera la liste principale. Les inscrits et statistiques sont conservés.</>}
          onConfirm={archive} onCancel={() => setConfirm(false)} />
      )}
    </>
  )
}

// ---------------------------------------------------------------- links + QR
function Links({ c }: { c: Campaign }) {
  const toast = useToast()
  const [qr, setQr] = useState('')
  useEffect(() => {
    QRCode.toDataURL(c.urls.play, { margin: 1, width: 200, color: { dark: '#1C1A17', light: '#FFFFFF' } }).then(setQr).catch(() => setQr(''))
  }, [c.urls.play])

  const copy = async (url: string, what: string) => {
    toast(await copyText(url) ? `Lien ${what} copié.` : 'Copie impossible.', 'ok')
  }
  const download = async () => {
    try {
      const data = await QRCode.toDataURL(c.urls.play, { margin: 4, width: 1200, errorCorrectionLevel: 'M', color: { dark: '#1C1A17', light: '#FFFFFF' } })
      const blob = await (await fetch(data)).blob()
      downloadBlob(blob, `qr-${c.slug}.png`)
    } catch { toast('Génération du QR code impossible.', 'err') }
  }

  return (
    <div className="links">
      <div className="card link-box">
        <span className="lbl" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Icon name="screen" size={14} />Écran du jeu (TV)</span>
        <div className="link-row">
          <a className="url" href={c.urls.screen} target="_blank" rel="noopener noreferrer">{c.urls.screen}</a>
          <button className="btn ghost icon" onClick={() => copy(c.urls.screen, 'de l’écran')} aria-label="Copier le lien de l’écran"><Icon name="copy" /></button>
          <a className="btn ghost icon" href={c.urls.screen} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir l’écran dans un nouvel onglet"><Icon name="ext" /></a>
        </div>
      </div>
      <div className="card link-box">
        <span className="lbl" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Icon name="phone" size={14} />Page joueur (cible du QR)</span>
        <div className="link-row">
          <a className="url" href={c.urls.play} target="_blank" rel="noopener noreferrer">{c.urls.play}</a>
          <button className="btn ghost icon" onClick={() => copy(c.urls.play, 'joueur')} aria-label="Copier le lien joueur"><Icon name="copy" /></button>
          <a className="btn ghost icon" href={c.urls.play} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir la page joueur dans un nouvel onglet"><Icon name="ext" /></a>
        </div>
      </div>
      <div className="card qr-box">
        {qr ? <img src={qr} alt={`QR code vers ${c.urls.play}`} /> : <div className="skel" style={{ width: 84, height: 84 }} />}
        <div className="qr-side">
          <span className="card-sub">QR code joueur</span>
          <button className="btn sm" onClick={download}><Icon name="down" />PNG pour impression</button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- dashboard
type Preset = 'all' | 'today' | 'yesterday' | '7d' | 'custom'

function Dashboard({ c }: { c: Campaign }) {
  const [preset, setPreset] = useState<Preset>('all')
  const [range, setRange] = useState<StatsRange>({})
  const [stats, setStats] = useState<Stats | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback((r: StatsRange) => {
    setLoading(true); setError('')
    api.stats(c.id, r).then(s => setStats(s)).catch(e => setError(e.message)).finally(() => setLoading(false))
  }, [c.id])
  useEffect(() => { load(range) }, [load, range])

  const today = todayParis()
  const choose = (p: Preset) => {
    setPreset(p)
    if (p === 'all') setRange({})
    if (p === 'today') setRange({ from: today, to: today })
    if (p === 'yesterday') setRange({ from: addDays(today, -1), to: addDays(today, -1) })
    if (p === '7d') setRange({ from: addDays(today, -6), to: today })
    if (p === 'custom') setRange(r => ({ from: r.from ?? parisDay(c.startsAt), to: r.to ?? (today < parisDay(c.endsAt) ? today : parisDay(c.endsAt)) }))
  }

  const t = stats?.totals
  const grabWord = gameOf(c.gameType) === 'slice' ? 'joyaux tranchés' : 'balles remontées'
  return (
    <>
      <div className="range-bar">
        <div className="seg" role="group" aria-label="Période">
          {([['all', 'Toute la campagne'], ['today', 'Aujourd’hui'], ['yesterday', 'Hier'], ['7d', '7 jours'], ['custom', 'Personnalisée']] as [Preset, string][]).map(([k, l]) => (
            <button key={k} aria-pressed={preset === k} onClick={() => choose(k)}>{l}</button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="dates">
            <label className="lbl" htmlFor="rf">Du</label>
            <input id="rf" className="inp" type="date" value={range.from ?? ''} max={range.to} onChange={e => setRange(r => ({ ...r, from: e.target.value || undefined }))} />
            <label className="lbl" htmlFor="rt">au</label>
            <input id="rt" className="inp" type="date" value={range.to ?? ''} min={range.from} onChange={e => setRange(r => ({ ...r, to: e.target.value || undefined }))} />
          </div>
        )}
        {loading && stats && <span className="spin" role="status" aria-label="Mise à jour" />}
      </div>

      {error && <div className="alert err" role="alert" style={{ marginBottom: 16 }}>{error}</div>}
      {!stats && !error && <Loading />}
      {stats && t && (
        <div style={{ opacity: loading ? 0.6 : 1, transition: 'opacity .2s' }}>
          {(c.state === 'draft' || c.state === 'upcoming') && t.players === 0 && (
            <div className="alert info" style={{ marginBottom: 16 }}>
              {c.state === 'draft'
                ? 'Brouillon : passez la campagne en « Active » pour qu’elle ouvre aux dates prévues. Les statistiques apparaîtront dès les premières inscriptions.'
                : `La campagne ouvrira le ${fmtDateLong(c.startsAt)} à ${fmtTime(c.startsAt)}. Les statistiques apparaîtront dès les premières inscriptions.`}
            </div>
          )}
          <div className="kpis">
            <Kpi label="Inscrits" value={fmtInt(t.players)} />
            <Kpi label="Opt-in offres" value={fmtPct(t.optInRate)} sub={`${fmtInt(t.optIns)} contact${t.optIns > 1 ? "s" : ""} marketing`} />
            <Kpi label="Parties" value={fmtInt(t.plays)} sub={t.uniquePlayers ? `${(t.plays / t.uniquePlayers).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} par joueur` : undefined} />
            <Kpi label="Joueurs uniques" value={fmtInt(t.uniquePlayers)} sub={t.players ? `${fmtPct(t.uniquePlayers / t.players)} des inscrits` : undefined} />
            <Kpi label="Prises" value={fmtInt(t.grabs)} sub={t.plays ? `${grabWord} · ${(t.grabs / t.plays).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} par partie` : grabWord} />
            <Kpi label="Gains" value={fmtInt(t.wins)} />
            <Kpi label="Taux de gain" value={fmtPct(t.winRate, 1)} sub="gains / prises" />
            <Kpi label="Cadeaux remis" value={fmtInt(t.redeemed)} sub={t.wins ? `${fmtPct(t.redeemed / t.wins)} des gains · ${fmtInt(t.wins - t.redeemed)} à remettre` : undefined} />
          </div>

          <div className="charts">
            <section className="card">
              <div className="card-h"><h2>Activité par jour</h2></div>
              <div className="card-b"><DailyChart data={stats.byDay} /></div>
            </section>
            <section className="card">
              <div className="card-h"><h2>Parties par heure</h2></div>
              <div className="card-b"><HourChart data={stats.byHour} /></div>
            </section>
          </div>

          <section className="card">
            <div className="card-h"><h2>Cadeaux</h2><span className="card-sub">Sur toute la campagne</span></div>
            {stats.prizes.length === 0 ? <div className="empty">Aucun cadeau configuré.</div> : (
              <div className="tbl-wrap">
                <table className="tbl">
                  <thead><tr>
                    <th>Cadeau</th><th className="r hide-sm">Stock</th><th className="r">Gagnés</th><th className="r">Restants</th><th className="r">Remis</th>
                    <th className="hide-sm" style={{ width: '28%' }}>Progression</th>
                  </tr></thead>
                  <tbody>
                    {stats.prizes.map(p => {
                      const wonR = p.stockTotal ? p.won / p.stockTotal : 0
                      const redR = p.stockTotal ? p.redeemed / p.stockTotal : 0
                      return (
                        <tr key={p.id}>
                          <td style={{ fontWeight: 600 }}>{p.name}</td>
                          <td className="r hide-sm">{fmtInt(p.stockTotal)}</td>
                          <td className="r">{fmtInt(p.won)}</td>
                          <td className="r" style={p.remaining === 0 ? { color: '#8E2A30', fontWeight: 600 } : undefined}>{p.remaining === 0 ? 'Épuisé' : fmtInt(p.remaining)}</td>
                          <td className="r">{fmtInt(p.redeemed)}</td>
                          <td className="hide-sm">
                            <div className="bar" role="img" aria-label={`${fmtPct(wonR)} du stock gagné, ${fmtPct(redR)} remis`} title={`${fmtPct(wonR)} gagné · ${fmtPct(redR)} remis`}>
                              <i style={{ width: `${wonR * 100}%` }} />
                              <i className="redeemed" style={{ width: `${redR * 100}%` }} />
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="legend" style={{ padding: '10px 14px', borderTop: '1px solid var(--line)' }}>
              <span><i className="dot" style={{ background: 'var(--gold)' }} />Gagnés</span>
              <span><i className="dot" style={{ background: 'var(--s-green)' }} />Remis</span>
            </div>
          </section>
        </div>
      )}
    </>
  )
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="kpi">
      <span className="kpi-l">{label}</span>
      <span className="kpi-v">{value}</span>
      {sub && <span className="kpi-s">{sub}</span>}
    </div>
  )
}
