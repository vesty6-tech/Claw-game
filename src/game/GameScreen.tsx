import React, { useEffect, useRef, useState, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'
import QRCode from 'qrcode'

const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin
const TURN_DURATION = 25

const PLAYER_COLORS: Record<number, string> = {
  1: '#ff3344',
  2: '#3388ff',
  3: '#33ff88',
}

interface PlayerState {
  slot: 1 | 2 | 3
  clawX: number
  clawY: number
  phase: 'idle' | 'descending' | 'ascending'
  grabbedPrizeId: number | null
  score: number
  timeLeft: number
}

interface Prize {
  id: number
  x: number
  y: number
  color: string
  grabbed: boolean
}

interface GameState {
  players: PlayerState[]
  prizes: Prize[]
  playerCount: number
  queueLength: number
}

interface WinEvent {
  prize: Prize
  score: number
  slot: 1 | 2 | 3
}

// ---- Color helpers ----

function lighten(hex: string, a: number) {
  const parse = (h: string) => {
    if (h.startsWith('rgb')) { const m = h.match(/\d+/g)!; return [+m[0], +m[1], +m[2]] }
    return [parseInt(h.slice(1,3),16), parseInt(h.slice(3,5),16), parseInt(h.slice(5,7),16)]
  }
  const [r,g,b] = parse(hex)
  return `rgb(${Math.min(255,r+a)},${Math.min(255,g+a)},${Math.min(255,b+a)})`
}

function darken(hex: string, a: number) {
  const parse = (h: string) => {
    if (h.startsWith('rgb')) { const m = h.match(/\d+/g)!; return [+m[0], +m[1], +m[2]] }
    return [parseInt(h.slice(1,3),16), parseInt(h.slice(3,5),16), parseInt(h.slice(5,7),16)]
  }
  const [r,g,b] = parse(hex)
  return `rgb(${Math.max(0,r-a)},${Math.max(0,g-a)},${Math.max(0,b-a)})`
}

// ---- Particle system ----

interface Particle { x: number; y: number; vy: number; size: number; opacity: number }

function initParticles(n: number): Particle[] {
  return Array.from({length: n}, () => ({
    x: Math.random() * 100,
    y: Math.random() * 100,
    vy: -(0.015 + Math.random() * 0.025),
    size: 0.6 + Math.random() * 1.2,
    opacity: 0.06 + Math.random() * 0.14,
  }))
}

// ---- Shared mutable time for light shimmer ----

let _time = 0

// ---- Drawing functions ----

function drawBall3D(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const hx = Math.cos(_time * 0.4) * 0.3
  const hy = -0.38 + Math.sin(_time * 0.25) * 0.04

  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.95)'
  ctx.shadowBlur = r * 2.2
  ctx.shadowOffsetY = r * 0.55

  const grad = ctx.createRadialGradient(
    x + hx * r, y + hy * r, r * 0.04,
    x + r * 0.12, y + r * 0.18, r
  )
  grad.addColorStop(0, lighten(color, 85))
  grad.addColorStop(0.28, lighten(color, 28))
  grad.addColorStop(0.65, color)
  grad.addColorStop(1, darken(color, 85))
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  const sx = x + hx * r * 0.85, sy = y + hy * r * 0.85
  const s1 = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 0.52)
  s1.addColorStop(0, 'rgba(255,255,255,0.95)')
  s1.addColorStop(0.35, 'rgba(255,255,255,0.35)')
  s1.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = s1
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  const s2 = ctx.createRadialGradient(x + r*0.28, y - r*0.18, 0, x + r*0.28, y - r*0.18, r * 0.17)
  s2.addColorStop(0, 'rgba(255,255,255,0.65)')
  s2.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = s2
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  const rim = ctx.createRadialGradient(x, y, r * 0.62, x, y, r)
  rim.addColorStop(0, 'rgba(100,140,255,0)')
  rim.addColorStop(0.82, 'rgba(100,140,255,0)')
  rim.addColorStop(1, 'rgba(100,140,255,0.22)')
  ctx.fillStyle = rim
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

function drawMetallicSpring(ctx: CanvasRenderingContext2D, cx: number, topY: number, rings: number, sc: number) {
  const rh = 7 * sc, rx = 8 * sc
  for (let i = 0; i < rings; i++) {
    const y = topY + i * rh + rh / 2
    ctx.beginPath()
    ctx.ellipse(cx, y, rx, rh * 0.45, 0, Math.PI, 0, true)
    ctx.strokeStyle = '#111'
    ctx.lineWidth = 2.8 * sc
    ctx.stroke()
    const sg = ctx.createLinearGradient(cx - rx, y, cx + rx, y)
    sg.addColorStop(0, '#222')
    sg.addColorStop(0.25, '#888')
    sg.addColorStop(0.5, '#e8e8e8')
    sg.addColorStop(0.75, '#777')
    sg.addColorStop(1, '#1a1a1a')
    ctx.beginPath()
    ctx.ellipse(cx, y, rx, rh * 0.45, 0, 0, Math.PI, false)
    ctx.strokeStyle = sg
    ctx.lineWidth = 3.2 * sc
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(cx - rx * 0.22, y, rx * 0.33, rh * 0.28, 0, 0, Math.PI * 0.65, false)
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'
    ctx.lineWidth = 1.4 * sc
    ctx.stroke()
  }
}

function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

function drawMetallicClaw(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number, cableTopY: number,
  hasGrab: boolean, playerColor: string, W: number
) {
  const sc = W / 700
  const springLen = 50 * sc
  const springTopY = cy - springLen
  const prongLen = 36 * sc
  const spread = hasGrab ? 6 * sc : 20 * sc

  const cg = ctx.createLinearGradient(cx - 4*sc, 0, cx + 4*sc, 0)
  cg.addColorStop(0, '#0a0a0a')
  cg.addColorStop(0.3, '#666')
  cg.addColorStop(0.5, '#ccc')
  cg.addColorStop(0.7, '#555')
  cg.addColorStop(1, '#0a0a0a')
  ctx.beginPath()
  ctx.moveTo(cx, cableTopY)
  ctx.lineTo(cx, springTopY)
  ctx.strokeStyle = cg
  ctx.lineWidth = 4 * sc
  ctx.stroke()

  drawMetallicSpring(ctx, cx, springTopY, 6, sc)

  const bw = 20 * sc, bh = 14 * sc
  const bx = cx - bw / 2, by = cy
  const bg = ctx.createLinearGradient(bx, by, bx + bw, by + bh)
  bg.addColorStop(0, '#1a1a1a')
  bg.addColorStop(0.2, '#777')
  bg.addColorStop(0.45, '#e0e0e0')
  bg.addColorStop(0.75, '#666')
  bg.addColorStop(1, '#111')
  ctx.fillStyle = bg
  rrect(ctx, bx, by, bw, bh, 2 * sc)
  ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.4)'
  ctx.fillRect(bx + sc, by + sc, bw - 2*sc, 2.5*sc)
  ctx.fillStyle = 'rgba(0,0,0,0.5)'
  ctx.fillRect(bx + sc, by + bh - 2.5*sc, bw - 2*sc, 2.5*sc)

  const offsets = [-spread * 1.2, -spread * 0.4, spread * 0.4, spread * 1.2]
  for (const off of offsets) {
    const startX = cx + off * 0.3
    const tipX = cx + off * 0.2
    const pg = ctx.createLinearGradient(startX - 4*sc, 0, startX + 4*sc, 0)
    pg.addColorStop(0, '#0d0d0d')
    pg.addColorStop(0.25, '#5a5a5a')
    pg.addColorStop(0.5, '#d8d8d8')
    pg.addColorStop(0.75, '#484848')
    pg.addColorStop(1, '#0d0d0d')
    ctx.beginPath()
    ctx.moveTo(startX, cy + bh)
    ctx.bezierCurveTo(cx + off, cy + bh + prongLen * 0.4, cx + off, cy + bh + prongLen * 0.75, tipX, cy + bh + prongLen)
    ctx.strokeStyle = pg
    ctx.lineWidth = 5 * sc
    ctx.lineCap = 'round'
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(startX, cy + bh)
    ctx.bezierCurveTo(cx + off - sc, cy + bh + prongLen * 0.4, cx + off - sc, cy + bh + prongLen * 0.75, tipX - 0.5*sc, cy + bh + prongLen)
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'
    ctx.lineWidth = 1.8 * sc
    ctx.stroke()
  }

  ctx.save()
  ctx.shadowColor = playerColor
  ctx.shadowBlur = 14 * sc
  ctx.beginPath()
  ctx.arc(cx, cy + bh / 2, 5.5 * sc, 0, Math.PI * 2)
  ctx.fillStyle = playerColor
  ctx.fill()
  ctx.restore()
}

function drawTimerRing(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  tl: number, playerColor: string, sc: number
) {
  const r = 18 * sc
  const frac = Math.max(0, tl / TURN_DURATION)
  const col = tl > 10 ? '#44dd66' : tl > 5 ? '#ffaa22' : '#ff2233'

  ctx.beginPath()
  ctx.arc(cx, cy, r + 2*sc, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(0,0,0,0.6)'
  ctx.fill()

  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(255,255,255,0.08)'
  ctx.lineWidth = 3.5 * sc
  ctx.stroke()

  if (frac > 0) {
    ctx.save()
    ctx.shadowColor = col
    ctx.shadowBlur = 8 * sc
    ctx.beginPath()
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2)
    ctx.strokeStyle = col
    ctx.lineWidth = 3.5 * sc
    ctx.lineCap = 'round'
    ctx.stroke()
    ctx.restore()
  }

  ctx.fillStyle = tl <= 5 ? '#ff2233' : 'rgba(255,255,255,0.9)'
  ctx.font = `900 ${Math.round(13 * sc)}px sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(`${tl}`, cx, cy + 0.5*sc)

  ctx.save()
  ctx.shadowColor = playerColor
  ctx.shadowBlur = 6 * sc
  ctx.beginPath()
  ctx.arc(cx, cy - r - 7*sc, 4*sc, 0, Math.PI * 2)
  ctx.fillStyle = playerColor
  ctx.fill()
  ctx.restore()
}

// ---- Component ----

export default function GameScreen() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef<GameState | null>(null)
  const rafRef = useRef<number>(0)
  const qrCanvasRef = useRef<HTMLCanvasElement>(null)
  const particlesRef = useRef<Particle[]>(initParticles(28))

  const [winEvent, setWinEvent] = useState<WinEvent | null>(null)
  const [controllerUrl, setControllerUrl] = useState('')

  useEffect(() => {
    const origin = import.meta.env.DEV
      ? `${window.location.protocol}//${window.location.hostname}:3000`
      : window.location.origin
    setControllerUrl(`${origin}/controller`)
  }, [])

  useEffect(() => {
    if (!controllerUrl || !qrCanvasRef.current) return
    QRCode.toCanvas(qrCanvasRef.current, controllerUrl, {
      width: 80, margin: 1,
      color: { dark: '#ffffff', light: '#00000000' },
    })
  }, [controllerUrl])

  useEffect(() => {
    const socket: Socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      query: { type: 'screen' },
    })
    socket.on('state', (s: GameState) => { stateRef.current = s })
    socket.on('win', (ev: WinEvent) => {
      setWinEvent(ev)
      setTimeout(() => setWinEvent(null), 2800)
    })
    return () => { socket.disconnect() }
  }, [])

  const render = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) { rafRef.current = requestAnimationFrame(render); return }
    const ctx = canvas.getContext('2d')
    if (!ctx) { rafRef.current = requestAnimationFrame(render); return }
    const W = canvas.width, H = canvas.height
    const s = stateRef.current

    _time += 0.016

    const fW = W * 0.038
    const mechH = H * 0.075
    const floorH = H * 0.07
    const gX = fW
    const gW = W - fW * 2
    const gY = mechH
    const gH = H - mechH - floorH
    const railY = mechH * 0.5
    const sc = W / 700

    // Background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H)
    bgGrad.addColorStop(0, '#080814')
    bgGrad.addColorStop(0.5, '#06060f')
    bgGrad.addColorStop(1, '#030308')
    ctx.fillStyle = bgGrad
    ctx.fillRect(0, 0, W, H)

    const topL = ctx.createRadialGradient(W/2, 0, 0, W/2, 0, W * 0.65)
    topL.addColorStop(0, 'rgba(70,90,200,0.09)')
    topL.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = topL
    ctx.fillRect(0, 0, W, H)

    // Frame sides
    const lf = ctx.createLinearGradient(0, 0, fW, 0)
    lf.addColorStop(0, '#1c1c35'); lf.addColorStop(1, '#0d0d20')
    ctx.fillStyle = lf; ctx.fillRect(0, 0, fW, H)
    const rf = ctx.createLinearGradient(W - fW, 0, W, 0)
    rf.addColorStop(0, '#0d0d20'); rf.addColorStop(1, '#1c1c35')
    ctx.fillStyle = rf; ctx.fillRect(W - fW, 0, fW, H)

    // Frame edge glow
    ctx.save()
    ctx.shadowColor = 'rgba(80,100,255,0.6)'
    ctx.shadowBlur = 8
    ctx.strokeStyle = 'rgba(80,110,255,0.4)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(fW, mechH); ctx.lineTo(fW, H - floorH)
    ctx.moveTo(W - fW, mechH); ctx.lineTo(W - fW, H - floorH)
    ctx.stroke()
    ctx.restore()

    // Glass reflections on sides
    const lg = ctx.createLinearGradient(fW, 0, fW + W * 0.07, 0)
    lg.addColorStop(0, 'rgba(100,120,255,0.055)'); lg.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = lg; ctx.fillRect(fW, mechH, W * 0.07, gH)
    const rg2 = ctx.createLinearGradient(W - fW - W * 0.07, 0, W - fW, 0)
    rg2.addColorStop(0, 'rgba(0,0,0,0)'); rg2.addColorStop(1, 'rgba(100,120,255,0.055)')
    ctx.fillStyle = rg2; ctx.fillRect(W - fW - W * 0.07, mechH, W * 0.07, gH)

    // Top mechanism bar
    const mechGrad = ctx.createLinearGradient(0, 0, 0, mechH)
    mechGrad.addColorStop(0, '#1a1a30'); mechGrad.addColorStop(1, '#0a0a18')
    ctx.fillStyle = mechGrad; ctx.fillRect(0, 0, W, mechH)
    ctx.save()
    ctx.shadowColor = 'rgba(80,100,255,0.5)'
    ctx.shadowBlur = 6
    ctx.strokeStyle = 'rgba(80,110,255,0.35)'
    ctx.lineWidth = 1.5
    ctx.beginPath(); ctx.moveTo(fW, mechH); ctx.lineTo(W - fW, mechH); ctx.stroke()
    ctx.restore()

    // Floor
    const floorGrad = ctx.createLinearGradient(0, H - floorH, 0, H)
    floorGrad.addColorStop(0, '#080812'); floorGrad.addColorStop(1, '#040408')
    ctx.fillStyle = floorGrad; ctx.fillRect(fW, H - floorH, gW, floorH)
    ctx.save()
    ctx.shadowColor = 'rgba(80,100,255,0.4)'
    ctx.shadowBlur = 5
    ctx.strokeStyle = 'rgba(80,110,255,0.25)'
    ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(fW, H - floorH); ctx.lineTo(W - fW, H - floorH); ctx.stroke()
    ctx.restore()

    // Particles
    for (const p of particlesRef.current) {
      p.y += p.vy
      if (p.y < 0) p.y = 100
      const px = gX + (p.x / 100) * gW
      const py = gY + (p.y / 100) * gH
      ctx.beginPath()
      ctx.arc(px, py, p.size, 0, Math.PI * 2)
      ctx.fillStyle = `rgba(150,170,255,${p.opacity})`
      ctx.fill()
    }

    if (s) {
      const ballR = Math.max(14, Math.min(26, gW * 0.048))

      s.prizes.forEach(prize => {
        if (prize.grabbed) return
        if (s.players.find(p => p.grabbedPrizeId === prize.id)) return
        const px = gX + (prize.x / 100) * gW
        const py = gY + (prize.y / 100) * gH
        drawBall3D(ctx, px, py, ballR, prize.color)
      })

      s.players.forEach(player => {
        const color = PLAYER_COLORS[player.slot]
        const clawPixelX = gX + (player.clawX / 100) * gW
        const descentMax = gH * 0.72
        const clawPixelY = gY + 15 * sc + (player.clawY / 100) * descentMax
        const hasGrab = player.grabbedPrizeId !== null

        drawMetallicClaw(ctx, clawPixelX, clawPixelY, railY, hasGrab, color, W)

        if (hasGrab) {
          const prize = s.prizes.find(p => p.id === player.grabbedPrizeId)
          if (prize) drawBall3D(ctx, clawPixelX, clawPixelY + 48 * sc, ballR, prize.color)
        }

        const tl = player.timeLeft ?? TURN_DURATION
        drawTimerRing(ctx, clawPixelX, gY + 28 * sc, tl, color, sc)
      })

      if (s.players.length === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.15)'
        ctx.font = `${W * 0.018}px sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('EN ATTENTE DE JOUEURS', W / 2, gY + gH / 2)
      }
    }

    // Vignette
    const vig = ctx.createRadialGradient(W/2, H/2, Math.min(W,H)*0.28, W/2, H/2, Math.max(W,H)*0.75)
    vig.addColorStop(0, 'rgba(0,0,0,0)')
    vig.addColorStop(1, 'rgba(0,0,0,0.45)')
    ctx.fillStyle = vig
    ctx.fillRect(0, 0, W, H)

    rafRef.current = requestAnimationFrame(render)
  }, [])

  useEffect(() => {
    rafRef.current = requestAnimationFrame(render)
    return () => cancelAnimationFrame(rafRef.current)
  }, [render])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const resize = () => { canvas.width = window.innerWidth; canvas.height = window.innerHeight }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#06060f', overflow: 'hidden' }}>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />

      {/* QR code — bottom-right corner only */}
      <div style={{
        position: 'absolute', bottom: 20, right: 20,
        background: 'rgba(255,255,255,0.06)',
        backdropFilter: 'blur(12px)',
        border: '1px solid rgba(255,255,255,0.1)',
        borderRadius: 14, padding: '10px 10px 6px',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5,
      }}>
        <canvas ref={qrCanvasRef} style={{ width: 72, height: 72, display: 'block', borderRadius: 4 }} />
        <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.4)', letterSpacing: 2, fontFamily: 'sans-serif' }}>
          JOUER
        </div>
      </div>

      {/* Win overlay */}
      {winEvent && (
        <div style={{
          position: 'absolute', inset: 0,
          background: 'rgba(0,0,0,0.78)',
          backdropFilter: 'blur(10px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontFamily: 'sans-serif',
        }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{
              width: 88, height: 88, borderRadius: '50%',
              background: winEvent.prize?.color || '#ccc',
              margin: '0 auto 24px',
              boxShadow: `0 0 80px ${winEvent.prize?.color}, 0 0 30px ${winEvent.prize?.color}88`,
            }} />
            <div style={{
              fontSize: 56, fontWeight: 900, color: '#fff', letterSpacing: 6,
              textShadow: `0 0 40px ${PLAYER_COLORS[winEvent.slot]}, 0 0 80px ${PLAYER_COLORS[winEvent.slot]}66`,
            }}>
              GAGNÉ !
            </div>
            <div style={{
              display: 'inline-block', marginTop: 16,
              background: PLAYER_COLORS[winEvent.slot],
              borderRadius: 24, padding: '8px 24px',
              color: '#fff', fontWeight: 700, letterSpacing: 3, fontSize: 14,
              boxShadow: `0 0 24px ${PLAYER_COLORS[winEvent.slot]}`,
            }}>
              JOUEUR {winEvent.slot}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
