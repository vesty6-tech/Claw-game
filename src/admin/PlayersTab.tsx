import { useEffect, useState } from 'react'
import { api } from './api'
import type { Campaign, PlayersPage } from './types'
import { Icon, Loading, downloadBlob, useDebounced, useToast } from './ui'
import { fmtDateTime, fmtInt } from './format'

const PAGE_SIZE = 50

export default function PlayersTab({ c }: { c: Campaign }) {
  const toast = useToast()
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim())
  const [page, setPage] = useState(1)
  const [data, setData] = useState<PlayersPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState<null | 'all' | 'opt'>(null)

  useEffect(() => { setPage(1) }, [dq])
  useEffect(() => {
    let live = true
    setLoading(true); setError('')
    api.players(c.id, { q: dq, page, pageSize: PAGE_SIZE })
      .then(d => { if (live) setData(d) })
      .catch(e => { if (live) setError(e.message) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [c.id, dq, page])

  const exportCsv = async (optIn: boolean) => {
    setExporting(optIn ? 'opt' : 'all')
    try {
      const blob = await api.playersCsv(c.id, optIn)
      downloadBlob(blob, `joueurs-${c.slug}${optIn ? '-optin' : ''}.csv`)
    } catch (e) { toast((e as Error).message, 'err') }
    setExporting(null)
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1
  const first = data && data.total ? (page - 1) * PAGE_SIZE + 1 : 0
  const last = data ? Math.min(page * PAGE_SIZE, data.total) : 0

  return (
    <section className="card">
      <div className="card-h" style={{ flexWrap: 'wrap' }}>
        <div className="search" style={{ flex: '1 1 240px', maxWidth: 380 }}>
          <Icon name="search" />
          <input className="inp" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Prénom ou email…" aria-label="Rechercher un joueur" />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button className="btn sm" onClick={() => exportCsv(false)} disabled={!!exporting}><Icon name="down" />{exporting === 'all' ? 'Export…' : 'Exporter CSV'}</button>
          <button className="btn sm" onClick={() => exportCsv(true)} disabled={!!exporting}><Icon name="down" />{exporting === 'opt' ? 'Export…' : 'CSV opt-in seulement'}</button>
        </div>
      </div>
      {error && <div className="alert err" role="alert" style={{ margin: 14 }}>{error}</div>}
      {!data && !error && <Loading />}
      {data && (
        <>
          <div className="tbl-wrap" style={{ opacity: loading ? 0.55 : 1, transition: 'opacity .15s' }} aria-busy={loading}>
            <table className="tbl stack-sm">
              <thead><tr>
                <th>Prénom</th><th>Email</th><th className="c">Opt-in</th><th className="hide-sm">Inscrit le</th><th className="r hide-sm">Parties</th><th>Gains</th>
              </tr></thead>
              <tbody>
                {data.items.map(p => (
                  <tr key={p.id}>
                    <td className="s-a" style={{ fontWeight: 600 }}>{p.firstName}</td>
                    <td className="s-c" style={{ wordBreak: 'break-all', minWidth: 160 }}>{p.email}</td>
                    <td className="c s-b">{p.marketingOptIn ? <span className="badge yes"><span className="sm-only">Opt-in </span>Oui</span> : <span className="badge no"><span className="sm-only">Opt-in </span>Non</span>}</td>
                    <td className="hide-sm nowrap muted">{fmtDateTime(p.acceptedAt)}</td>
                    <td className="r hide-sm">{fmtInt(p.plays)}</td>
                    <td className={`s-d ${p.wins.length === 0 ? 'none-sm' : ''}`}>
                      {p.wins.length === 0 ? <span className="muted">—</span> : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {p.wins.map(w => (
                            <span key={w.claimCode} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span className="code" style={{ fontSize: 11.5, padding: '3px 5px' }}>{w.claimCode}</span>
                              <span>{w.prizeName}</span>
                              {w.redeemedAt ? <span className="badge yes">Remis</span> : <span className="badge no">À remettre</span>}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.items.length === 0 && <div className="empty">{dq ? <>Aucun joueur ne correspond à « {dq} ».</> : 'Aucun inscrit pour le moment.'}</div>}
          </div>
          <div className="pager">
            <span className="num">{data.total ? `${fmtInt(first)}–${fmtInt(last)} sur ${fmtInt(data.total)} joueur${data.total > 1 ? 's' : ''}` : '0 joueur'}</span>
            <div className="pg">
              <button className="btn sm icon" onClick={() => setPage(p => p - 1)} disabled={page <= 1 || loading} aria-label="Page précédente"><Icon name="left" /></button>
              <span className="num">Page {page} / {pages}</span>
              <button className="btn sm icon" onClick={() => setPage(p => p + 1)} disabled={page >= pages || loading} aria-label="Page suivante"><Icon name="right" /></button>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
