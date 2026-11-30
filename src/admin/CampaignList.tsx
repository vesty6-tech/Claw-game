import { useEffect, useMemo, useState } from 'react'
import { api } from './api'
import type { CampaignState, CampaignSummary } from './types'
import { linkProps, paths } from './router'
import { GameBadge, Icon, Loading, StateBadge, gameOf } from './ui'
import { fmtInt, fmtRange, fmtTotalCap } from './format'

type Filter = 'all' | CampaignState
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Toutes' },
  { key: 'live', label: 'En cours' },
  { key: 'upcoming', label: 'À venir' },
  { key: 'draft', label: 'Brouillons' },
  { key: 'ended', label: 'Terminées' },
  { key: 'archived', label: 'Archivées' },
]

export default function CampaignList() {
  const [items, setItems] = useState<CampaignSummary[] | null>(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')

  useEffect(() => {
    document.title = 'Campagnes · Back-office'
    api.listCampaigns().then(setItems).catch(e => setError(e.message))
  }, [])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: 0 }
    for (const it of items ?? []) {
      c[it.state] = (c[it.state] ?? 0) + 1
      if (it.state !== 'archived') c.all++
    }
    return c
  }, [items])

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    // Live first, then upcoming, drafts, ended, archived; API order (newest first) within each group.
    const rank: Record<CampaignState, number> = { live: 0, upcoming: 1, draft: 2, ended: 3, archived: 4 }
    return (items ?? []).map((it, i) => ({ it, i })).sort((a, b) => rank[a.it.state] - rank[b.it.state] || a.i - b.i).map(x => x.it).filter(it => {
      if (filter === 'all' ? it.state === 'archived' : it.state !== filter) return false
      if (!needle) return true
      const hay = `${it.clientName} ${it.name} ${it.slug}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      return hay.includes(needle)
    })
  }, [items, filter, q])

  return (
    <>
      <div className="ph">
        <div>
          <h1>Campagnes</h1>
          <div className="meta">
            {items && <span>{counts.live ?? 0} en cours · {counts.upcoming ?? 0} à venir · {items.length} au total</span>}
          </div>
        </div>
        <div className="actions">
          <a className="btn primary" {...linkProps(paths.new())}><Icon name="plus" />Nouvelle campagne</a>
        </div>
      </div>

      <div className="toolbar">
        <div className="search">
          <Icon name="search" />
          <input className="inp" type="search" placeholder="Rechercher un client, une campagne…" value={q} onChange={e => setQ(e.target.value)}
            aria-label="Rechercher une campagne" />
        </div>
        <div className="seg" role="group" aria-label="Filtrer par état">
          {FILTERS.map(f => (
            <button key={f.key} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
              {f.label}<span className="tab-n">{counts[f.key] ?? 0}</span>
            </button>
          ))}
        </div>
      </div>

      {error && <div className="alert err" role="alert">{error}</div>}
      {!items && !error && <Loading />}
      {items && shown.length === 0 && (
        <div className="card empty">
          {items.length === 0 ? (
            <>
              <b>Aucune campagne pour l'instant</b>
              <p style={{ marginBottom: 16 }}>Créez une première campagne pour un client : dates, cadeaux, QR code.</p>
              <a className="btn primary" {...linkProps(paths.new())}><Icon name="plus" />Nouvelle campagne</a>
            </>
          ) : (
            <><b>Aucun résultat</b>Aucune campagne ne correspond à ces critères.</>
          )}
        </div>
      )}
      {shown.length > 0 && (
        <div className="camp-grid">
          {shown.map(c => <CampaignCard key={c.id} c={c} />)}
        </div>
      )}
    </>
  )
}

function CampaignCard({ c }: { c: CampaignSummary }) {
  const ratio = c.prizesTotal ? c.prizesRemaining / c.prizesTotal : 0
  return (
    <a className="card camp" {...linkProps(paths.detail(c.id))} aria-label={`${c.clientName} — ${c.name}`}>
      <div className="camp-top">
        <div style={{ minWidth: 0 }}>
          <div className="client">{c.clientName}</div>
          <h3>{c.name}</h3>
        </div>
        <StateBadge state={c.state} />
      </div>
      <div className="camp-meta">
        <div className="dates"><Icon name="cal" size={14} />{fmtRange(c.startsAt, c.endsAt)}</div>
        <div className="game-info">
          {c.maxPlaysPerPlayer ? <span>{fmtTotalCap(c.maxPlaysPerPlayer)}</span> : null}
          <GameBadge game={gameOf(c.gameType)} />
        </div>
      </div>
      <div className="camp-stats">
        <div><b>{fmtInt(c.players)}</b><span>Inscrits</span></div>
        <div><b>{fmtInt(c.plays)}</b><span>Parties</span></div>
        <div><b>{fmtInt(c.wins)}</b><span>Gains</span></div>
        <div>
          <b>{fmtInt(c.prizesRemaining)}<span style={{ fontSize: 12, fontWeight: 500 }}> / {fmtInt(c.prizesTotal)}</span></b>
          <span>Cadeaux restants</span>
          <div className="bar" aria-hidden="true"><i className={ratio < 0.15 && c.prizesTotal ? 'low' : ''} style={{ width: `${ratio * 100}%` }} /></div>
        </div>
      </div>
    </a>
  )
}
