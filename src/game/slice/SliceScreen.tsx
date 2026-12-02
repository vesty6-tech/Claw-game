import { useEffect, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import { slugFromPath, type CampaignInfo } from '../campaign'
import { ClosedCard, LUXE_CSS, QrCard, usePlayQr } from '../tvOverlay'
import { SliceCanvas } from './SliceCanvas'
import { PLAYER_COLORS, type BladeSample, type SliceConfig, type SliceHit, type SliceObject, type SliceState, type SliceWin } from './protocol'

const SLUG = slugFromPath('game')
const SOCKET_URL = window.location.origin

export default function SliceScreen() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [campaign, setCampaign] = useState<CampaignInfo | null>(null)
  const [state, setState] = useState<SliceState>({ players: [], playerCount: 0, queueLength: 0 })
  const [win, setWin] = useState<SliceWin | null>(null)
  const qr = usePlayQr(campaign?.slug)

  useEffect(() => {
    const canvas = new SliceCanvas(canvasRef.current!)
    const observer = new ResizeObserver(() => canvas.resize())
    observer.observe(canvasRef.current!)
    const socket: Socket = io(SOCKET_URL, { transports: ['websocket', 'polling'], query: { type: 'screen', campaign: SLUG ?? '' } })
    let winTimer: ReturnType<typeof setTimeout> | undefined
    socket.on('connect', () => canvas.clear())
    socket.on('campaign', (c: CampaignInfo) => {
      if (c.gameType && c.gameType !== 'slice') { window.location.reload(); return }
      canvas.setLogo(c.logoUrl ?? null)
      setCampaign(c)
    })
    socket.on('slice_config', (c: SliceConfig) => canvas.configure(c))
    socket.on('slice_spawn', ({ objects }: { objects: SliceObject[] }) => canvas.spawn(objects))
    socket.on('slice_hit', (hit: SliceHit) => canvas.hit(hit))
    socket.on('slice_gone', ({ ids }: { ids: SliceObject['id'][] }) => canvas.gone(ids))
    socket.on('blade', (sample: BladeSample) => canvas.blade(sample))
    socket.on('state', (s: SliceState) => setState(old => JSON.stringify(old) === JSON.stringify(s) ? old : s))
    socket.on('win', (ev: SliceWin) => {
      setWin(ev)
      clearTimeout(winTimer)
      winTimer = setTimeout(() => setWin(null), ev.gift ? 4200 : 2300)
    })
    return () => { clearTimeout(winTimer); socket.disconnect(); observer.disconnect(); canvas.dispose() }
  }, [])

  const live = campaign?.state === 'live'
  return (
    <div className="luxe slice-tv">
      <style>{LUXE_CSS + CSS}</style>
      <div className="slice-stage">
        <canvas ref={canvasRef} className="slice-canvas" aria-label="Éclats, objets lancés à trancher" />
        <div className="slice-heading" aria-hidden="true">
          <span className="label">Un instant précieux</span>
          <h1>Éclats<span>✦</span></h1>
          <div className="slice-heading-rule" />
        </div>
        <div className="slice-chips">
          {state.players.map(p => <div key={p.slot} className="pill chip">
            <span className="gem" style={{ background: PLAYER_COLORS[p.slot] }} />
            <span className="chip-name">{p.name ?? `Joueur ${p.slot}`}</span>
            <span className="num chip-score">{p.score}</span>
            <span className="slice-time num" title="Temps restant">{Math.ceil(p.timeLeft)} s</span>
          </div>)}
        </div>
        {state.queueLength > 0 && <div className="pill slice-queue"><span className="num">{state.queueLength}</span> en attente</div>}
        {live && <QrCard qr={qr} />}
        {campaign && !live && <ClosedCard campaign={campaign} />}
        {win && <div key={`${win.slot}-${win.score}-${win.gift?.name ?? 'miss'}`} className={`toast ${win.gift ? '' : 'miss'}`} role="status">
          <div className="label">{win.gift ? 'Cadeau remporté' : 'Joyau tranché'}</div>
          <div className="toast-title">{win.gift ? 'Félicitations' : 'Pas de chance'}</div>
          <div className="rule" />
          {win.gift && <div className="toast-gift">{win.gift.name}</div>}
          <div className="toast-name"><span className="gem" style={{ display: 'inline-block', background: PLAYER_COLORS[win.slot], marginRight: 10 }} />{win.name ?? `Joueur ${win.slot}`}</div>
          {!win.gift && <div className="toast-meta">Retentez votre chance !</div>}
        </div>}
      </div>
    </div>
  )
}

const CSS = `
.slice-tv { position: fixed; inset: 0; display: grid; place-items: center; overflow: hidden;
  background: radial-gradient(circle at 50% 40%, #FFFDF8, #E6DAC7 90%); }
.slice-stage { position: relative; width: min(100vw, 177.7778vh); height: min(100vh, 56.25vw);
  aspect-ratio: 16 / 9; overflow: hidden; background: #F6F1E7;
  box-shadow: 0 0 0 2px #AD8C55, 0 16px 70px rgba(60,45,25,.28); }
.slice-canvas { width: 100%; height: 100%; display: block; }
.slice-heading { position: absolute; top: 3.4%; left: 50%; transform: translateX(-50%);
  text-align: center; pointer-events: none; text-shadow: 0 1px 0 #FFFDF8; }
.slice-heading .label { color: #7A5C30; font-size: clamp(8px, .58vw, 12px); }
.slice-heading h1 { font: italic 500 clamp(39px, 4vw, 76px)/.87 var(--serif); letter-spacing: -.035em;
  margin: .12em 0 .11em; color: #2E2922; }
.slice-heading h1 span { font: normal 400 .31em/1 var(--serif); color: #B08D57; vertical-align: top; margin-left: .16em; }
.slice-heading-rule { height: 1px; width: 55%; margin: auto;
  background: linear-gradient(90deg, transparent, #B08D57, transparent); }
.slice-chips { position: absolute; left: 3.6%; top: 4.1%; display: flex; flex-wrap: wrap;
  max-width: 44%; gap: clamp(6px, .6vw, 12px); }
.slice-chips .chip { white-space: nowrap; }
.slice-time { color: #6B6052; font: 600 clamp(10px,.76vw,14px)/1 'Inter Tight',system-ui,sans-serif;
  padding-left: .5em; border-left: 1px solid rgba(176,141,87,.4); }
.slice-queue { position: absolute; right: 3.6%; top: 4.1%; padding: .6em 1em;
  color: #6B6052; font-size: clamp(11px, .9vw, 17px); }
.slice-queue .num { color: #1C1A17; font-weight: 700; }
.slice-stage .qr-card { right: 3.6%; bottom: 5%; }
.slice-stage .toast { z-index: 3; }
.slice-stage .toast-name { margin-top: 13px; }
@media (max-width: 800px) { .slice-chips { max-width: 55%; } .slice-heading { top: 11%; } }
`
