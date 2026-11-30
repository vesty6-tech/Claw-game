// Hand-made SVG charts (no dependency): one y-axis, thin marks, hover tooltip, legend + table view.
// Series palette validated (CVD-safe, ≥3:1 on porcelain): saphir #2C5491, or #B9862F, émeraude #1F7A55.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { fmtDay, fmtDayLong, fmtInt } from './format'

export const SERIES = {
  players: { label: 'Inscriptions', color: '#2C5491' },
  plays: { label: 'Parties', color: '#B9862F' },
  wins: { label: 'Gains', color: '#1F7A55' },
} as const
type Key = keyof typeof SERIES

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(600)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.floor(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

function niceTicks(max: number, count = 4) {
  if (max <= 0) return { top: 4, ticks: [0, 1, 2, 3, 4] }
  const raw = max / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? 10 * mag
  const s = Math.max(1, step)
  const top = Math.ceil(max / s) * s
  const ticks: number[] = []
  for (let v = 0; v <= top + 1e-9; v += s) ticks.push(Math.round(v))
  return { top, ticks }
}

function Tip({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return <div className="tip" style={{ left: x, top: y }}>{children}</div>
}

// ---------------------------------------------------------------- per day (lines)
export function DailyChart({ data }: { data: { date: string; players: number; plays: number; wins: number }[] }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const H = 230, padL = 36, padR = 12, padT = 12, padB = 28
  const keys: Key[] = ['players', 'plays', 'wins']
  const n = data.length
  const max = Math.max(1, ...data.flatMap(d => keys.map(k => d[k])))
  const { top, ticks } = niceTicks(max)
  const iw = width - padL - padR, ih = H - padT - padB
  const x = (i: number) => padL + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw)
  const y = (v: number) => padT + ih - (v / top) * ih
  const markers = n <= 16
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 64))))

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * width
    const i = n <= 1 ? 0 : Math.round(((px - padL) / iw) * (n - 1))
    setHover(Math.max(0, Math.min(n - 1, i)))
  }

  return (
    <div className="chart" ref={ref}>
      <div className="legend" style={{ marginBottom: 10 }}>
        {keys.map(k => <span key={k}><i style={{ background: SERIES[k].color }} />{SERIES[k].label}</span>)}
      </div>
      {n === 0 || data.every(d => !d.players && !d.plays && !d.wins) ? <div className="empty" style={{ padding: 30 }}>Aucune activité sur cette période.</div> : (
        <svg viewBox={`0 0 ${width} ${H}`} width={width} height={H} role="img"
          aria-label={`Inscriptions, parties et gains par jour, du ${fmtDay(data[0].date)} au ${fmtDay(data[n - 1].date)}`}
          onPointerMove={onMove} onPointerLeave={() => setHover(null)} style={{ touchAction: 'pan-y' }}>
          {ticks.map(t => (
            <g key={t}>
              <line className={t === 0 ? 'base' : 'grid'} x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} />
              <text className="axis" x={padL - 8} y={y(t) + 3.5} textAnchor="end">{fmtInt(t)}</text>
            </g>
          ))}
          {data.map((d, i) => (i === n - 1 || (i % labelEvery === 0 && n - 1 - i >= labelEvery)) ? (
            <text key={d.date} className="axis" x={x(i)} y={H - 8} textAnchor={n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{fmtDay(d.date)}</text>
          ) : null)}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + ih} stroke="rgba(28,26,23,.35)" strokeDasharray="3 3" />}
          {keys.map(k => (
            <g key={k}>
              {n > 1 && <polyline fill="none" stroke={SERIES[k].color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
                points={data.map((d, i) => `${x(i)},${y(d[k])}`).join(' ')} />}
              {(markers || n === 1) && data.map((d, i) => (
                <circle key={i} cx={x(i)} cy={y(d[k])} r={4} fill={SERIES[k].color} stroke="#FBF8F2" strokeWidth={2} />
              ))}
              {hover !== null && <circle cx={x(hover)} cy={y(data[hover][k])} r={5} fill={SERIES[k].color} stroke="#FBF8F2" strokeWidth={2} />}
            </g>
          ))}
        </svg>
      )}
      {hover !== null && n > 0 && data[hover] && (
        <Tip x={Math.min(Math.max(x(hover), 80), width - 80)} y={padT + 34}>
          <b>{fmtDayLong(data[hover].date)}</b>
          {keys.map(k => (
            <div className="row" key={k}><span><i style={{ background: SERIES[k].color }} />{SERIES[k].label}</span><strong>{fmtInt(data[hover][k])}</strong></div>
          ))}
        </Tip>
      )}
      <details className="data-toggle">
        <summary>Voir les données</summary>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Jour</th>{keys.map(k => <th key={k} className="r">{SERIES[k].label}</th>)}</tr></thead>
            <tbody>{data.map(d => (
              <tr key={d.date}><td className="nowrap">{fmtDayLong(d.date)}</td>{keys.map(k => <td key={k} className="r">{fmtInt(d[k])}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </div>
  )
}

// ---------------------------------------------------------------- per hour (bars)
export function HourChart({ data }: { data: { hour: number; plays: number }[] }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const byHour = Array.from({ length: 24 }, (_, h) => data.find(d => d.hour === h)?.plays ?? 0)
  const nz = byHour.map((v, h) => (v > 0 ? h : -1)).filter(h => h >= 0)
  const h0 = Math.min(nz[0] ?? 9, 9), h1 = Math.max(nz.at(-1) ?? 20, 20)
  const hours = Array.from({ length: h1 - h0 + 1 }, (_, i) => h0 + i)
  const H = 230, padL = 36, padR = 6, padT = 12, padB = 28
  const iw = width - padL - padR, ih = H - padT - padB
  const { top, ticks } = niceTicks(Math.max(1, ...byHour))
  const slot = iw / hours.length
  const bw = Math.max(3, Math.min(28, slot - 2))
  const y = (v: number) => padT + ih - (v / top) * ih
  const total = byHour.reduce((a, b) => a + b, 0)
  const every = slot < 22 ? 3 : slot < 34 ? 2 : 1

  return (
    <div className="chart" ref={ref}>
      <div className="legend" style={{ marginBottom: 10 }}><span><i className="dot" style={{ background: SERIES.plays.color }} />Parties lancées, heure de Paris</span></div>
      {total === 0 ? <div className="empty" style={{ padding: 30 }}>Aucune partie sur cette période.</div> : (
        <svg viewBox={`0 0 ${width} ${H}`} width={width} height={H} role="img" aria-label="Parties par heure de la journée"
          onPointerLeave={() => setHover(null)}>
          {ticks.map(t => (
            <g key={t}>
              <line className={t === 0 ? 'base' : 'grid'} x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} />
              <text className="axis" x={padL - 8} y={y(t) + 3.5} textAnchor="end">{fmtInt(t)}</text>
            </g>
          ))}
          {hours.map((h, i) => {
            const v = byHour[h]
            const cx = padL + slot * i + slot / 2
            const bh = Math.max(0, (v / top) * ih)
            const r = Math.min(4, bw / 2, bh)
            const x0 = cx - bw / 2, yb = padT + ih
            const path = bh <= 0 ? '' : `M${x0},${yb} V${yb - bh + r} Q${x0},${yb - bh} ${x0 + r},${yb - bh} H${x0 + bw - r} Q${x0 + bw},${yb - bh} ${x0 + bw},${yb - bh + r} V${yb} Z`
            return (
              <g key={h} onPointerEnter={() => setHover(h)} onPointerDown={() => setHover(h)}>
                <rect x={padL + slot * i} y={padT} width={slot} height={ih} fill="transparent" />
                {path && <path d={path} fill={SERIES.plays.color} opacity={hover === null || hover === h ? 1 : 0.45} />}
                {i % every === 0 && <text className="axis" x={cx} y={H - 8} textAnchor="middle">{h} h</text>}
              </g>
            )
          })}
        </svg>
      )}
      {hover !== null && total > 0 && (() => {
        const i = hours.indexOf(hover)
        const cx = padL + slot * i + slot / 2
        return (
          <Tip x={Math.min(Math.max(cx, 70), width - 70)} y={Math.max(y(byHour[hover]), padT + 40)}>
            <b>{hover} h – {hover + 1} h</b>
            <div className="row"><span>Parties</span><strong>{fmtInt(byHour[hover])}</strong></div>
            <div className="row"><span>Part du total</span><strong>{Math.round((byHour[hover] / total) * 100)} %</strong></div>
          </Tip>
        )
      })()}
      <details className="data-toggle">
        <summary>Voir les données</summary>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>Heure</th><th className="r">Parties</th></tr></thead>
            <tbody>{hours.map(h => <tr key={h}><td>{h} h – {h + 1} h</td><td className="r">{fmtInt(byHour[h])}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
