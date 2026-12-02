import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { io, Socket } from 'socket.io-client'
import { ClawScene, type Look, PLAYER_COLORS, PlayerView, PrizeView, TimerAnchor } from './scene/ClawScene'
import { closedCopy, slugFromPath, type CampaignInfo } from './campaign'
import { Countdown } from './Countdown'
import { ClosedCard, INK, LUXE_CSS, QrCard, SERIF, prizeSwatch, usePlayQr } from './tvOverlay'

const params = new URLSearchParams(window.location.search)
// Ball mix: the campaign's own, unless the URL forces one (?theme=neon).
const THEME = params.get('theme')
const LOOK: Look = THEME === 'neon' ? 'neon' : 'studio'
// /game/<slug>; the legacy /game lets the server pick the default campaign.
const SLUG = slugFromPath('game')
const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin
const TURN_DURATION = 25
const RING_R = 28
const RING_C = 2 * Math.PI * RING_R

interface GameState { players: PlayerView[]; playerCount: number; queueLength: number }
interface WinEvent { prize: PrizeView; score: number; slot: 1 | 2 | 3; name?: string; gift?: { name: string } | null }
interface Chip { slot: number; score: number; name: string }

const MUTED = '#857A6B'
const GOLD = '#B08D57'
const RUBIS = '#A8343A'

const glass: CSSProperties = {
  background: 'rgba(255, 252, 247, 0.55)',
  backdropFilter: 'blur(18px) saturate(160%)',
  WebkitBackdropFilter: 'blur(18px) saturate(160%)',
  border: '1px solid rgba(255, 255, 255, 0.7)',
  boxShadow: '0 10px 40px rgba(60, 45, 25, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.85)',
}

const bubble: CSSProperties = {
  background: 'linear-gradient(160deg, rgba(255,255,255,0.72), rgba(255,255,255,0.42))', color: INK, borderRadius: 'clamp(10px, 1vw, 16px)',
  backdropFilter: 'blur(16px) saturate(180%)', WebkitBackdropFilter: 'blur(16px) saturate(180%)',
  border: '1px solid rgba(255, 255, 255, 0.75)',
  padding: 'clamp(7px, 0.8vw, 12px) clamp(10px, 1.2vw, 18px)', textAlign: 'center',
  fontSize: 'clamp(11px, 0.95vw, 15px)', fontWeight: 600, lineHeight: 1.35, whiteSpace: 'nowrap',
  boxShadow: '0 10px 30px rgba(40, 10, 80, 0.3), inset 0 1px 0 rgba(255,255,255,0.9)',
}

function urgency(t: number) {
  if (LOOK === 'studio') return t > 5 ? GOLD : RUBIS
  return t > 10 ? '#25a55a' : t > 5 ? '#e8951c' : '#e0392b'
}

export default function GameScreen() {
  const glRef = useRef<HTMLCanvasElement>(null)
  const timerRefs = useRef<Record<number, HTMLDivElement | null>>({})
  const [win, setWin] = useState<WinEvent | null>(null)
  const [chips, setChips] = useState<Chip[]>([])
  const [queue, setQueue] = useState(0)
  const [campaign, setCampaign] = useState<CampaignInfo | null>(null)
  const playSlug = campaign?.slug

  const qr = usePlayQr(playSlug, LOOK === 'studio' ? '#FBF8F2' : '#ffffff')

  useEffect(() => {
    const scene = new ClawScene(glRef.current!, new URLSearchParams(window.location.search).get('brand') ?? '', LOOK)
    const resize = () => scene.resize(window.innerWidth, window.innerHeight)
    resize()
    window.addEventListener('resize', resize)

    // Timers follow their claw every frame; written straight to the DOM to avoid re-rendering at 60 fps.
    scene.onFrame = (anchors: TimerAnchor[]) => {
      for (const slot of [1, 2, 3]) {
        const el = timerRefs.current[slot]
        if (!el) continue
        const a = anchors.find(x => x.slot === slot)
        if (!a) { el.style.opacity = '0'; continue }
        el.style.opacity = '1'
        el.style.transform = `translate(${a.x}px, ${a.y}px) translate(-50%, -50%)`
        const ring = el.querySelector<SVGCircleElement>('[data-ring]')!
        ring.style.strokeDashoffset = String(RING_C * (1 - Math.max(0, Math.min(1, a.timeLeft / TURN_DURATION))))
        ring.style.stroke = urgency(a.timeLeft)
        const num = el.querySelector<HTMLSpanElement>('[data-num]')!
        num.textContent = String(a.timeLeft)
        num.style.color = a.timeLeft <= 5 ? urgency(a.timeLeft) : INK
      }
    }
    scene.start()

    let chipKey = ''
    const socket: Socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      query: { type: 'screen', campaign: SLUG ?? '', ...(THEME ? { theme: THEME } : {}) },
    })
    socket.on('campaign', (c: CampaignInfo) => {
      // The back office switched this campaign to another game: load that game's screen.
      if (c.gameType && c.gameType !== 'claw') { window.location.reload(); return }
      scene.setLogo(c.logoUrl ?? null)
      setCampaign(c)
    })
    socket.on('prizes', (list: PrizeView[]) => scene.setPrizes(list))
    socket.on('state', (s: GameState) => {
      scene.setPlayers(s.players)
      const next = s.players.map(p => ({ slot: p.slot, score: p.score, name: p.name ?? `Joueur ${p.slot}` })).sort((a, b) => a.slot - b.slot)
      const key = JSON.stringify(next) + s.queueLength
      if (key !== chipKey) { chipKey = key; setChips(next); setQueue(s.queueLength) }
    })
    let winTimer: ReturnType<typeof setTimeout> | undefined
    socket.on('win', (ev: WinEvent) => {
      setWin(ev)
      clearTimeout(winTimer)
      winTimer = setTimeout(() => setWin(null), ev.gift ? 4200 : 2200)
    })

    return () => {
      clearTimeout(winTimer)
      socket.disconnect()
      window.removeEventListener('resize', resize)
      scene.dispose()
    }
  }, [])

  const edge = 'clamp(16px, 2.6vw, 40px)'
  // Until the server answers, keep the corner empty rather than flash a QR code.
  const live = campaign?.state === 'live'
  const closed = campaign && !live ? closedCopy(campaign) : null

  if (LOOK === 'studio') return (
    <div className="luxe" style={{ position: 'fixed', inset: 0, background: '#F6F1E7', overflow: 'hidden' }}>
      <style>{LUXE_CSS}</style>
      <canvas ref={glRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />

      {[1, 2, 3].map(slot => (
        <div key={slot} ref={el => { timerRefs.current[slot] = el }} className="timer">
          <svg viewBox="0 0 64 64" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
            <circle cx="32" cy="32" r={RING_R} fill="none" stroke="rgba(176,141,87,0.16)" strokeWidth="2" />
            <circle
              data-ring cx="32" cy="32" r={RING_R} fill="none" strokeWidth="2" strokeLinecap="round"
              strokeDasharray={RING_C} style={{ transition: 'stroke-dashoffset 1s linear, stroke .4s' }}
            />
          </svg>
          <span data-num className="num timer-num" />
          <span className="gem" style={{ position: 'absolute', top: '6%', right: '6%', background: PLAYER_COLORS[slot] }} />
        </div>
      ))}

      <div style={{ position: 'absolute', top: edge, left: edge, display: 'flex', gap: 'clamp(8px, 0.8vw, 14px)', flexWrap: 'wrap', maxWidth: '70vw' }}>
        {chips.map(c => (
          <div key={c.slot} className="pill chip">
            <span className="gem" style={{ background: PLAYER_COLORS[c.slot] }} />
            <span className="chip-name">{c.name}</span>
            <span className="num chip-score">{c.score}</span>
          </div>
        ))}
      </div>

      {queue > 0 && (
        <div className="pill" style={{
          position: 'absolute', top: edge, right: edge, display: 'flex', alignItems: 'baseline', gap: 10,
          padding: 'clamp(8px, 0.7vw, 13px) clamp(14px, 1.2vw, 22px)', animation: 'luxeIn .5s ease-out both',
        }}>
          <span className="num" style={{ font: `600 clamp(18px, 1.4vw, 26px)/1 ${SERIF}` }}>{queue}</span>
          <span className="label">en attente</span>
        </div>
      )}

      {live && <QrCard qr={qr} />}

      {closed && <ClosedCard campaign={campaign!} />}

      {win && (win.gift ? (
        <div key={`${win.slot}-${win.score}`} className="toast">
          <div className="label">Cadeau remporté</div>
          <div className="toast-title">Félicitations</div>
          <div className="rule" />
          <div className="toast-gift">{win.gift.name}</div>
          <div className="pearl" style={{ background: prizeSwatch(win.prize?.color) }} />
          <div className="toast-name" style={{ marginTop: 12 }}>
            <span className="gem" style={{ display: 'inline-block', background: PLAYER_COLORS[win.slot], marginRight: 10, verticalAlign: '0.15em' }} />
            {win.name ?? `Joueur ${win.slot}`}
          </div>
        </div>
      ) : (
        <div key={`${win.slot}-${win.score}`} className="toast miss">
          <div className="label">Balle attrapée</div>
          <div className="toast-title">Pas de chance</div>
          <div className="rule" />
          <div className="toast-name" style={{ marginTop: 12 }}>
            <span className="gem" style={{ display: 'inline-block', background: PLAYER_COLORS[win.slot], marginRight: 10, verticalAlign: '0.15em' }} />
            {win.name ?? `Joueur ${win.slot}`}
          </div>
          <div className="toast-meta">cette fois — retentez votre chance !</div>
        </div>
      ))}
    </div>
  )

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0c0814', overflow: 'hidden', color: INK }}>
      <style>{`
        @keyframes pop { 0% { opacity: 0; transform: translate(-50%, -12px) scale(.94) } 60% { transform: translate(-50%, 2px) scale(1.02) } 100% { opacity: 1; transform: translate(-50%, 0) scale(1) } }
        @keyframes pulse { 0%, 100% { opacity: .35; transform: scale(.8) } 50% { opacity: 1; transform: scale(1) } }
        @keyframes chipIn { from { opacity: 0; transform: translateY(-6px) } to { opacity: 1; transform: none } }
        @keyframes float { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
        @media (max-aspect-ratio: 1/1) {
          .qr-stack { flex-direction: column !important; align-items: center !important; }
          .qr-bubbles { align-items: center !important; margin-bottom: 0 !important; }
        }
        .num { font-variant-numeric: tabular-nums; }
        .cd-neon { display: flex; justify-content: center; gap: 14px; margin-top: 10px; }
        .cd-neon .cd-u { display: grid; justify-items: center; gap: 3px; }
        .cd-neon .cd-n { font-weight: 800; font-size: 1.5em; letter-spacing: -0.02em; }
        .cd-neon .cd-l { font-size: 0.5em; letter-spacing: 0.16em; text-transform: uppercase; opacity: 0.7; }
      `}</style>
      <canvas ref={glRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />

      {[1, 2, 3].map(slot => (
        <div
          key={slot}
          ref={el => { timerRefs.current[slot] = el }}
          style={{
            position: 'absolute', left: 0, top: 0, opacity: 0, transition: 'opacity .3s',
            width: 'clamp(52px, 4.6vw, 76px)', aspectRatio: '1', borderRadius: '50%', ...glass,
            display: 'grid', placeItems: 'center', pointerEvents: 'none',
          }}
        >
          <svg viewBox="0 0 64 64" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
            <circle cx="32" cy="32" r={RING_R} fill="none" stroke="rgba(29,26,22,0.08)" strokeWidth="3" />
            <circle
              data-ring cx="32" cy="32" r={RING_R} fill="none" strokeWidth="3" strokeLinecap="round"
              strokeDasharray={RING_C} style={{ transition: 'stroke-dashoffset 1s linear, stroke .4s' }}
            />
          </svg>
          <span data-num className="num" style={{ fontWeight: 700, fontSize: 'clamp(15px, 1.5vw, 24px)', letterSpacing: '-0.02em' }} />
          <span style={{
            position: 'absolute', top: -4, right: -4, width: '28%', aspectRatio: '1', borderRadius: '50%',
            background: PLAYER_COLORS[slot], border: '2px solid #fffdf8',
          }} />
        </div>
      ))}

      <div style={{ position: 'absolute', top: edge, left: edge, display: 'flex', gap: 10 }}>
        {chips.map(c => (
          <div key={c.slot} style={{
            ...glass, borderRadius: 999, padding: '8px 14px 8px 10px', display: 'flex', alignItems: 'center', gap: 10,
            animation: 'chipIn .4s ease-out', fontSize: 'clamp(12px, 1vw, 15px)',
          }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: PLAYER_COLORS[c.slot], boxShadow: `0 0 12px ${PLAYER_COLORS[c.slot]}` }} />
            <span style={{ fontWeight: 600 }}>{c.name}</span>
            <span className="num" style={{ fontWeight: 700, background: INK, color: '#fff', borderRadius: 999, padding: '2px 9px', fontSize: '0.85em' }}>{c.score}</span>
          </div>
        ))}
      </div>

      {queue > 0 && (
        <div style={{
          position: 'absolute', top: edge, right: edge, ...glass, borderRadius: 999, padding: '8px 16px',
          fontSize: 'clamp(12px, 1vw, 15px)', fontWeight: 600,
        }}>
          <span className="num">{queue}</span> <span style={{ color: MUTED, fontWeight: 500 }}>en attente</span>
        </div>
      )}

      {/* Neon style: QR sitting on the ball pile, with speech bubbles beside it */}
      {LOOK === 'neon' && closed && (
        <div style={{ ...bubble, position: 'absolute', left: '50%', bottom: 'clamp(40px, 13vh, 140px)', transform: 'translateX(-50%)', fontSize: 'clamp(14px, 1.3vw, 22px)', padding: '14px 26px' }}>
          {closed.title} {closed.em}
          {campaign!.state === 'upcoming' && <Countdown to={campaign!.startsAt} className="cd-neon" />}
        </div>
      )}

      {LOOK === 'neon' && live && <div className="qr-stack" style={{
        position: 'absolute', left: '50%', bottom: 'clamp(40px, 13vh, 140px)', transform: 'translateX(-50%)',
        display: 'flex', alignItems: 'flex-end', gap: 'clamp(8px, 1.2vw, 18px)', pointerEvents: 'none',
      }}>
        <div className="qr-bubbles" style={{
          display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 'clamp(6px, 0.8vw, 12px)',
          marginBottom: 'clamp(30px, 5vh, 70px)', animation: 'float 5s ease-in-out infinite',
        }}>
          <div style={bubble}>Scannez le QR<br />pour lancer la partie</div>
          <div style={bubble}>Jusqu'à 3 joueurs · sans appli<br />Attrapez une balle, gagnez un cadeau</div>
        </div>
        <div style={{
          background: 'linear-gradient(160deg, rgba(255,255,255,0.55), rgba(255,255,255,0.25))', borderRadius: 'clamp(14px, 1.6vw, 24px)', padding: 'clamp(7px, 0.8vw, 12px)',
          backdropFilter: 'blur(18px) saturate(180%)', WebkitBackdropFilter: 'blur(18px) saturate(180%)', border: '1px solid rgba(255,255,255,0.7)',
          boxShadow: '0 16px 50px rgba(40, 10, 80, 0.4), inset 0 1px 0 rgba(255,255,255,0.9)',
        }}>
          <div style={{ background: '#fff', borderRadius: 'clamp(8px, 1vw, 14px)', padding: 'clamp(6px, 0.6vw, 10px)' }}>
            {qr && <img src={qr} alt="QR code pour jouer" style={{ width: 'clamp(80px, 8.5vw, 142px)', height: 'clamp(80px, 8.5vw, 142px)', display: 'block' }} />}
          </div>
        </div>
      </div>}

      {win && (
        <div style={{
          position: 'absolute', top: `calc(${edge} + 56px)`, left: '50%', transform: 'translateX(-50%)',
          ...glass, background: 'rgba(255, 252, 247, 0.78)', borderRadius: 999, padding: '10px 22px 10px 10px',
          display: 'flex', alignItems: 'center', gap: 14, animation: 'pop .5s cubic-bezier(.2,.8,.2,1)',
        }}>
          <div style={{
            width: 40, height: 40, borderRadius: '50%',
            background: `radial-gradient(circle at 32% 28%, #fff 0%, ${win.prize?.color ?? '#ccc'} 42%, rgba(0,0,0,0.25) 115%)`,
          }} />
          <div>
            <div style={{ fontWeight: 800, fontSize: 20, letterSpacing: '-0.02em' }}>
              {win.gift ? `${win.name ?? `Joueur ${win.slot}`} gagne : ${win.gift.name}` : `${win.name ?? `Joueur ${win.slot}`} : pas de chance`}
            </div>
            <div style={{ color: MUTED, fontSize: 13 }}>{win.gift ? 'Félicitations !' : 'Retentez votre chance !'}</div>
          </div>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: PLAYER_COLORS[win.slot], marginLeft: 4 }} />
        </div>
      )}
    </div>
  )
}
