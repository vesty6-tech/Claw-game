// Stand view: staff type the claim code shown on the winner's phone, then mark the gift as handed over.
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api'
import type { Campaign, Win } from './types'
import { Icon, Loading, Toggle, useDebounced, useToast } from './ui'
import { fmtDateTime, fmtInt } from './format'

type Filter = 'all' | 'todo' | 'done'

export default function ClaimsTab({ c }: { c: Campaign }) {
  const toast = useToast()
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim(), 200)
  const [wins, setWins] = useState<Win[] | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<Filter>('all')
  const [busy, setBusy] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    setLoading(true); setError('')
    api.wins(c.id, dq).then(w => { if (live) setWins(w) }).catch(e => { if (live) setError(e.message) }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [c.id, dq])

  const shown = useMemo(() => (wins ?? []).filter(w => filter === 'all' || (filter === 'todo' ? !w.redeemedAt : !!w.redeemedAt)), [wins, filter])
  const exact = useMemo(() => {
    const code = dq.toUpperCase()
    return code.length >= 4 ? (wins ?? []).find(w => w.claimCode.toUpperCase() === code) : undefined
  }, [wins, dq])
  const todo = (wins ?? []).filter(w => !w.redeemedAt).length

  const setRedeemed = async (w: Win, redeemed: boolean) => {
    setBusy(w.id)
    try {
      const updated = await api.redeemWin(w.id, redeemed)
      setWins(ws => ws && ws.map(x => (x.id === w.id ? { ...x, ...updated } : x)))
      toast(redeemed ? `${w.prizeName} remis à ${w.player.firstName}.` : 'Remise annulée.')
      if (redeemed && exact?.id === w.id) { setQ(''); inputRef.current?.focus() }
    } catch (e) { toast((e as Error).message, 'err') }
    setBusy(null)
  }

  return (
    <section className="card">
      <div className="claims-search">
        <label className="lbl" htmlFor="claim-q" style={{ font: '600 12px/1.2 var(--font-ui)', color: '#3A352E' }}>Code présenté par le gagnant</label>
        <div className="search">
          <Icon name="search" size={18} />
          <input id="claim-q" ref={inputRef} className="inp" value={q} autoComplete="off" autoCapitalize="characters" spellCheck={false}
            onChange={e => setQ(e.target.value.replace(/\s+/g, ''))} placeholder="Ex. K7P2QX — ou prénom, email" maxLength={60} />
        </div>
        <span className="card-sub">Le code à 6 caractères s'affiche sur le téléphone du joueur après un gain.</span>
      </div>

      {exact && (
        <div className="claim-hit" aria-live="polite">
          <span className="code" style={{ fontSize: 18, padding: '8px 10px' }}>{exact.claimCode}</span>
          <div className="who">
            <b>{exact.prizeName}</b>
            <span>{exact.player.firstName} · {exact.player.email} · gagné le {fmtDateTime(exact.wonAt)}</span>
          </div>
          {exact.redeemedAt ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="badge ended">Déjà remis le {fmtDateTime(exact.redeemedAt)}</span>
              <button className="btn sm ghost" onClick={() => setRedeemed(exact, false)} disabled={busy === exact.id}>Annuler la remise</button>
            </div>
          ) : (
            <button className="btn primary" onClick={() => setRedeemed(exact, true)} disabled={busy === exact.id}><Icon name="gift" />Marquer comme remis</button>
          )}
        </div>
      )}

      <div className="card-h" style={{ borderTop: '1px solid var(--line)', flexWrap: 'wrap' }}>
        <div className="seg" role="group" aria-label="Filtrer les gains">
          {([['all', 'Tous'], ['todo', 'À remettre'], ['done', 'Remis']] as [Filter, string][]).map(([k, l]) => (
            <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
        {wins && <span className="card-sub num">{fmtInt(wins.length)} gain{wins.length > 1 ? 's' : ''}{dq ? ` trouvé${wins.length > 1 ? 's' : ''}` : ''} · {fmtInt(todo)} à remettre</span>}
      </div>

      {error && <div className="alert err" role="alert" style={{ margin: 14 }}>{error}</div>}
      {!wins && !error && <Loading />}
      {wins && (
        <div className="tbl-wrap" style={{ opacity: loading ? 0.55 : 1, transition: 'opacity .15s' }} aria-busy={loading}>
          <table className="tbl stack-sm">
            <thead><tr><th>Code</th><th>Cadeau</th><th>Gagnant</th><th className="hide-sm">Gagné le</th><th>Remis</th></tr></thead>
            <tbody>
              {shown.map(w => (
                <tr key={w.id} style={exact?.id === w.id ? { background: 'rgba(31,122,85,.06)' } : undefined}>
                  <td className="s-a"><span className="code">{w.claimCode}</span></td>
                  <td className="s-c" style={{ fontWeight: 600 }}>{w.prizeName}</td>
                  <td className="s-d"><div>{w.player.firstName}</div><div className="muted" style={{ fontSize: 12.5, wordBreak: 'break-all' }}>{w.player.email}</div></td>
                  <td className="hide-sm nowrap muted">{fmtDateTime(w.wonAt)}</td>
                  <td className="nowrap s-b">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Toggle checked={!!w.redeemedAt} disabled={busy === w.id} onChange={v => setRedeemed(w, v)}
                        label={`${w.prizeName} remis à ${w.player.firstName} (${w.claimCode})`} hideLabel />
                      {w.redeemedAt && <span className="muted hide-sm" style={{ fontSize: 12 }}>{fmtDateTime(w.redeemedAt)}</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <div className="empty">{dq ? <>Aucun gain ne correspond à « {dq} ».</> : filter === 'todo' ? 'Tous les cadeaux ont été remis.' : 'Aucun gain pour le moment.'}</div>}
        </div>
      )}
    </section>
  )
}
