import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { io, Socket } from 'socket.io-client'
import QRCode from 'qrcode'
import { ClawScene, type Look, PLAYER_COLORS, PlayerView, PrizeView, TimerAnchor } from './scene/ClawScene'

const params = new URLSearchParams(window.location.search)
const THEME = params.get('theme') ?? 'studio'
const LOOK: Look = THEME === 'neon' ? 'neon' : 'studio'
const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin
const TURN_DURATION = 25
const RING_R = 26
const RING_C = 2 * Math.PI * RING_R

interface GameState { players: PlayerView[]; playerCount: number; queueLength: number }
interface WinEvent { prize: PrizeView; score: number; slot: 1 | 2 | 3; name?: string }
interface Chip { slot: number; score: number; name: string }

const INK = '#1d1a16'
const MUTED = '#82776a'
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
  return t > 10 ? '#25a55a' : t > 5 ? '#e8951c' : '#e0392b'
}

export default function GameScreen() {
  const glRef = useRef<HTMLCanvasElement>(null)
  const timerRefs = useRef<Record<number, HTMLDivElement | null>>({})
  const [qr, setQr] = useState('')
  const [win, setWin] = useState<WinEvent | null>(null)
  const [chips, setChips] = useState<Chip[]>([])
  const [queue, setQueue] = useState(0)

  useEffect(() => {
    const origin = import.meta.env.DEV
      ? `${window.location.protocol}//${window.location.hostname}:3000`
      : window.location.origin
    QRCode.toDataURL(`${origin}/controller`, {
      width: 320, margin: 0, color: { dark: INK, light: '#ffffff' },
    }).then(setQr)
  }, [])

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
    // Always send the theme so a screen opened earlier with another one does not leave
    // its balls in this cabinet.
    const socket: Socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      query: { type: 'screen', theme: THEME },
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
      winTimer = setTimeout(() => setWin(null), 2800)
    })

    return () => {
      clearTimeout(winTimer)
      socket.disconnect()
      window.removeEventListener('resize', resize)
      scene.dispose()
    }
  }, [])

  const edge = 'clamp(16px, 2.6vw, 40px)'

  return (
    <div style={{ position: 'fixed', inset: 0, background: LOOK === 'studio' ? '#ece9e3' : '#0c0814', overflow: 'hidden', color: INK }}>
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

      {LOOK === 'studio' && (
        // Product-shot style: just a small QR sticker on the glass, bottom right.
        <div style={{
          position: 'absolute', right: 'clamp(28px, 9vw, 150px)', bottom: 'clamp(28px, 11vh, 120px)',
          background: '#fff', borderRadius: 6, padding: 'clamp(5px, 0.5vw, 8px)',
          boxShadow: '0 6px 18px rgba(80, 55, 25, 0.22), 0 1px 2px rgba(80, 55, 25, 0.2)',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, pointerEvents: 'none',
        }}>
          {qr && <img src={qr} alt="QR code pour jouer" style={{ width: 'clamp(64px, 6.5vw, 116px)', height: 'clamp(64px, 6.5vw, 116px)', display: 'block' }} />}
          <span style={{ fontSize: 'clamp(7px, 0.6vw, 10px)', letterSpacing: '0.18em', fontWeight: 700, color: MUTED }}>JOUER</span>
        </div>
      )}

      {/* Neon style: QR sitting on the ball pile, with speech bubbles beside it */}
      {LOOK === 'neon' && <div className="qr-stack" style={{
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
            <div style={{ fontWeight: 800, fontSize: 20, letterSpacing: '-0.02em' }}>{win.name ?? `Joueur ${win.slot}`} gagne !</div>
            <div style={{ color: MUTED, fontSize: 13 }}><span className="num">{win.score}</span> balle{win.score > 1 ? 's' : ''} attrapée{win.score > 1 ? 's' : ''}</div>
          </div>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: PLAYER_COLORS[win.slot], marginLeft: 4 }} />
        </div>
      )}
    </div>
  )
}
