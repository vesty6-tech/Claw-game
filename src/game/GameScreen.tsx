import { useEffect, useRef, useState } from 'react'
import { io, Socket } from 'socket.io-client'
import QRCode from 'qrcode'
import { ClawScene, PLAYER_COLORS, PlayerView, PrizeView, TimerAnchor } from './scene/ClawScene'

const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin
const TURN_DURATION = 25

interface GameState { players: PlayerView[]; playerCount: number; queueLength: number }
interface WinEvent { prize: PrizeView; score: number; slot: 1 | 2 | 3 }

function drawTimer(ctx: CanvasRenderingContext2D, a: TimerAnchor, s: number) {
  const r = 17 * s
  const frac = Math.max(0, a.timeLeft / TURN_DURATION)
  const col = a.timeLeft > 10 ? '#2fae55' : a.timeLeft > 5 ? '#f0a020' : '#e0352b'

  ctx.save()
  ctx.shadowColor = 'rgba(60,40,10,0.22)'
  ctx.shadowBlur = 10 * s
  ctx.shadowOffsetY = 3 * s
  ctx.beginPath()
  ctx.arc(a.x, a.y, r + 4 * s, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255,253,248,0.94)'
  ctx.fill()
  ctx.restore()

  ctx.lineWidth = 3.4 * s
  ctx.beginPath()
  ctx.arc(a.x, a.y, r, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(0,0,0,0.08)'
  ctx.stroke()
  if (frac > 0) {
    ctx.beginPath()
    ctx.arc(a.x, a.y, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2)
    ctx.strokeStyle = col
    ctx.lineCap = 'round'
    ctx.stroke()
  }

  ctx.fillStyle = a.timeLeft <= 5 ? '#e0352b' : '#2b2722'
  ctx.font = `800 ${Math.round(14 * s)}px system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(a.timeLeft), a.x, a.y + 0.5 * s)

  ctx.beginPath()
  ctx.arc(a.x + r * 0.78, a.y - r * 0.78, 4.5 * s, 0, Math.PI * 2)
  ctx.fillStyle = PLAYER_COLORS[a.slot]
  ctx.fill()
  ctx.lineWidth = 1.5 * s
  ctx.strokeStyle = '#fffdf8'
  ctx.stroke()
}

export default function GameScreen() {
  const glRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const [qr, setQr] = useState('')
  const [win, setWin] = useState<WinEvent | null>(null)
  const [hasPlayers, setHasPlayers] = useState(false)

  useEffect(() => {
    const origin = import.meta.env.DEV
      ? `${window.location.protocol}//${window.location.hostname}:3000`
      : window.location.origin
    QRCode.toDataURL(`${origin}/controller`, {
      width: 240, margin: 0, color: { dark: '#24201b', light: '#ffffff' },
    }).then(setQr)
  }, [])

  useEffect(() => {
    const gl = glRef.current!, overlay = overlayRef.current!
    const scene = new ClawScene(gl)
    const octx = overlay.getContext('2d')!

    const resize = () => {
      const w = window.innerWidth, h = window.innerHeight
      const dpr = Math.min(window.devicePixelRatio, 2)
      overlay.width = w * dpr; overlay.height = h * dpr
      octx.setTransform(dpr, 0, 0, dpr, 0, 0)
      scene.resize(w, h)
    }
    resize()
    window.addEventListener('resize', resize)

    scene.onFrame = anchors => {
      octx.clearRect(0, 0, overlay.width, overlay.height)
      const s = Math.max(0.8, Math.min(window.innerWidth, window.innerHeight) / 520)
      for (const a of anchors) drawTimer(octx, a, s)
    }
    scene.start()

    const socket: Socket = io(SOCKET_URL, { transports: ['websocket', 'polling'], query: { type: 'screen' } })
    socket.on('prizes', (list: PrizeView[]) => scene.setPrizes(list))
    socket.on('state', (s: GameState) => {
      scene.setPlayers(s.players)
      setHasPlayers(s.players.length > 0)
    })
    let winTimer: ReturnType<typeof setTimeout> | undefined
    socket.on('win', (ev: WinEvent) => {
      setWin(ev)
      clearTimeout(winTimer)
      winTimer = setTimeout(() => setWin(null), 2600)
    })

    return () => {
      clearTimeout(winTimer)
      socket.disconnect()
      window.removeEventListener('resize', resize)
      scene.dispose()
    }
  }, [])

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#e9e3d8', overflow: 'hidden', fontFamily: 'system-ui, sans-serif' }}>
      <style>{`
        @keyframes winIn { from { opacity: 0; transform: translate(-50%, -16px) scale(.96) } to { opacity: 1; transform: translate(-50%, 0) scale(1) } }
        @keyframes hint { 0%,100% { opacity: .55 } 50% { opacity: .9 } }
      `}</style>
      <canvas ref={glRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
      <canvas ref={overlayRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />

      {!hasPlayers && (
        <div style={{
          position: 'absolute', top: '24%', left: 0, right: 0, textAlign: 'center',
          color: '#6f6252', letterSpacing: '0.28em', fontSize: 'clamp(11px, 1.4vw, 18px)', fontWeight: 600,
          animation: 'hint 2.4s ease-in-out infinite',
        }}>
          SCANNEZ LE QR CODE POUR JOUER
        </div>
      )}

      <div style={{
        position: 'absolute', right: 'clamp(14px, 3vw, 40px)', bottom: 'clamp(14px, 3vw, 40px)',
        background: '#ffffff', borderRadius: 14, padding: 'clamp(8px, 1vw, 14px)',
        boxShadow: '0 10px 30px rgba(70,50,20,0.22), 0 1px 0 rgba(255,255,255,0.8) inset',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
      }}>
        {qr && <img src={qr} alt="QR code pour jouer" style={{ width: 'clamp(64px, 8vw, 120px)', height: 'clamp(64px, 8vw, 120px)', display: 'block' }} />}
        <div style={{ fontSize: 'clamp(8px, 0.8vw, 11px)', letterSpacing: '0.22em', color: '#7a6e60', fontWeight: 700 }}>JOUER</div>
      </div>

      {win && (
        <div style={{
          position: 'absolute', top: 'clamp(16px, 4vh, 48px)', left: '50%', transform: 'translateX(-50%)',
          display: 'flex', alignItems: 'center', gap: 14,
          background: 'rgba(255,253,248,0.96)', borderRadius: 999, padding: '10px 22px 10px 12px',
          boxShadow: '0 12px 40px rgba(70,50,20,0.25)', animation: 'winIn .35s ease-out',
        }}>
          <div style={{
            width: 36, height: 36, borderRadius: '50%',
            background: `radial-gradient(circle at 35% 30%, #fff 0%, ${win.prize?.color ?? '#ccc'} 45%, #8a8070 120%)`,
          }} />
          <div style={{ fontWeight: 900, fontSize: 22, color: '#2b2722', letterSpacing: '0.06em' }}>GAGNÉ !</div>
          <div style={{
            background: PLAYER_COLORS[win.slot], color: '#fff', borderRadius: 999,
            padding: '5px 12px', fontWeight: 700, fontSize: 13, letterSpacing: '0.12em',
          }}>
            JOUEUR {win.slot} · {win.score}
          </div>
        </div>
      )}
    </div>
  )
}
