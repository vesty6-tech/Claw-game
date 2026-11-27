import React, { useEffect, useRef, useState, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'
import QRCode from 'qrcode'

const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin
const TURN_DURATION = 25

const PLAYER_COLORS: Record<number, string> = {
  1: '#e02828',
  2: '#1e72e8',
  3: '#1ec050',
}

const SPRING_COLORS: Record<number, string> = {
  1: '#ff5555',
  2: '#5599ff',
  3: '#55dd77',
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

function lighten(hex: string, a: number) {
  const parse = (h: string) => {
    if (h.startsWith('rgb')) { const m = h.match(/\d+/g)!; return [+m[0], +m[1], +m[2]] }
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
  }
  const [r, g, b] = parse(hex)
  return `rgb(${Math.min(255, r + a)},${Math.min(255, g + a)},${Math.min(255, b + a)})`
}

function darken(hex: string, a: number) {
  const parse = (h: string) => {
    if (h.startsWith('rgb')) { const m = h.match(/\d+/g)!; return [+m[0], +m[1], +m[2]] }
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
  }
  const [r, g, b] = parse(hex)
  return `rgb(${Math.max(0, r - a)},${Math.max(0, g - a)},${Math.max(0, b - a)})`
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

function drawPlasticBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  // Ground shadow ellipse
  ctx.save()
  const shadowGrad = ctx.createRadialGradient(x, y + r * 0.9, 0, x, y + r * 0.9, r * 0.9)
  shadowGrad.addColorStop(0, 'rgba(0,0,0,0.20)')
  shadowGrad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = shadowGrad
  ctx.beginPath()
  ctx.ellipse(x, y + r * 0.86, r * 0.88, r * 0.20, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Main ball gradient — lit from top-left
  const grad = ctx.createRadialGradient(x - r * 0.28, y - r * 0.28, r * 0.04, x + r * 0.12, y + r * 0.14, r)
  grad.addColorStop(0, lighten(color, 62))
  grad.addColorStop(0.36, lighten(color, 20))
  grad.addColorStop(0.72, color)
  grad.addColorStop(1, darken(color, 55))
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  // Primary specular (top-left, large)
  const sx = x - r * 0.30, sy = y - r * 0.30
  const s1 = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 0.50)
  s1.addColorStop(0, 'rgba(255,255,255,0.92)')
  s1.addColorStop(0.44, 'rgba(255,255,255,0.28)')
  s1.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = s1
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  // Secondary specular (bottom-right, bounce)
  const s2 = ctx.createRadialGradient(x + r * 0.52, y + r * 0.50, 0, x + r * 0.52, y + r * 0.50, r * 0.26)
  s2.addColorStop(0, 'rgba(255,255,255,0.28)')
  s2.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = s2
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

function drawColoredSpring(
  ctx: CanvasRenderingContext2D,
  cx: number, topY: number, rings: number, sc: number, color: string
) {
  const rh = 7 * sc, rx = 7.5 * sc
  for (let i = 0; i < rings; i++) {
    const y = topY + i * rh + rh / 2
    // Back arc (dark side)
    ctx.beginPath()
    ctx.ellipse(cx, y, rx, rh * 0.42, 0, Math.PI, 0, true)
    ctx.strokeStyle = darken(color, 48)
    ctx.lineWidth = 2.8 * sc
    ctx.stroke()
    // Front arc (vivid color)
    ctx.beginPath()
    ctx.ellipse(cx, y, rx, rh * 0.42, 0, 0, Math.PI, false)
    ctx.strokeStyle = color
    ctx.lineWidth = 3.3 * sc
    ctx.stroke()
    // Highlight streak on front arc
    ctx.beginPath()
    ctx.ellipse(cx - rx * 0.3, y, rx * 0.38, rh * 0.26, 0, 0, Math.PI * 0.58, false)
    ctx.strokeStyle = lighten(color, 55)
    ctx.lineWidth = 1.2 * sc
    ctx.stroke()
  }
}

function drawWhiteClaw(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number, cableTopY: number,
  hasGrab: boolean, playerColor: string, springColor: string, W: number
) {
  const sc = W / 700
  const springLen = 56 * sc
  const springTopY = cy - springLen
  const prongLen = 46 * sc
  const spread = hasGrab ? 4 * sc : 22 * sc

  // Steel cable (thin, gray)
  ctx.beginPath()
  ctx.moveTo(cx, cableTopY)
  ctx.lineTo(cx, springTopY - 2 * sc)
  ctx.strokeStyle = '#a0a0a8'
  ctx.lineWidth = 2.5 * sc
  ctx.lineCap = 'round'
  ctx.stroke()

  // Colored spring coil (player color)
  drawColoredSpring(ctx, cx, springTopY, 7, sc, springColor)

  // Connector block (white plastic/silver)
  const bw = 23 * sc, bh = 13 * sc
  const bx = cx - bw / 2, by = cy
  const bg = ctx.createLinearGradient(bx, by, bx, by + bh)
  bg.addColorStop(0, '#f8f8f8')
  bg.addColorStop(0.38, '#e2e2e2')
  bg.addColorStop(1, '#c4c4c4')
  ctx.fillStyle = bg
  rrect(ctx, bx, by, bw, bh, 2.5 * sc)
  ctx.fill()
  ctx.strokeStyle = 'rgba(0,0,0,0.12)'
  ctx.lineWidth = 0.8 * sc
  rrect(ctx, bx, by, bw, bh, 2.5 * sc)
  ctx.stroke()
  // Top bevel
  ctx.fillStyle = 'rgba(255,255,255,0.75)'
  ctx.fillRect(bx + sc, by + sc, bw - 2 * sc, 2 * sc)

  // 4 prongs (white/silver metallic)
  const offsets = [-spread * 1.3, -spread * 0.4, spread * 0.4, spread * 1.3]
  for (const off of offsets) {
    const startX = cx + off * 0.3
    const tipX = cx + off * 0.22
    // Shadow layer
    ctx.beginPath()
    ctx.moveTo(startX, cy + bh)
    ctx.bezierCurveTo(cx + off, cy + bh + prongLen * 0.42, cx + off, cy + bh + prongLen * 0.76, tipX, cy + bh + prongLen)
    ctx.strokeStyle = '#aeaeb4'
    ctx.lineWidth = 5.5 * sc
    ctx.lineCap = 'round'
    ctx.stroke()
    // Main white arm
    ctx.beginPath()
    ctx.moveTo(startX, cy + bh)
    ctx.bezierCurveTo(cx + off, cy + bh + prongLen * 0.42, cx + off, cy + bh + prongLen * 0.76, tipX, cy + bh + prongLen)
    ctx.strokeStyle = '#ebebed'
    ctx.lineWidth = 4 * sc
    ctx.stroke()
    // Highlight streak
    ctx.beginPath()
    ctx.moveTo(startX - 0.5 * sc, cy + bh)
    ctx.bezierCurveTo(cx + off - sc, cy + bh + prongLen * 0.42, cx + off - sc, cy + bh + prongLen * 0.76, tipX - 0.5 * sc, cy + bh + prongLen)
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'
    ctx.lineWidth = 1.5 * sc
    ctx.stroke()
  }

  // Player color LED dot on connector
  ctx.beginPath()
  ctx.arc(cx, cy + bh / 2, 4.5 * sc, 0, Math.PI * 2)
  ctx.fillStyle = playerColor
  ctx.fill()
}

function drawTimerRing(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  tl: number, playerColor: string, sc: number
) {
  const r = 18 * sc
  const frac = Math.max(0, tl / TURN_DURATION)
  const col = tl > 10 ? '#28b84a' : tl > 5 ? '#f59a20' : '#e02828'

  // White disc background
  ctx.beginPath()
  ctx.arc(cx, cy, r + 2.5 * sc, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255,255,255,0.90)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(0,0,0,0.08)'
  ctx.lineWidth = 0.6 * sc
  ctx.stroke()

  // Track ring
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(0,0,0,0.10)'
  ctx.lineWidth = 3.5 * sc
  ctx.stroke()

  // Progress arc
  if (frac > 0) {
    ctx.beginPath()
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2)
    ctx.strokeStyle = col
    ctx.lineWidth = 3.5 * sc
    ctx.lineCap = 'round'
    ctx.stroke()
  }

  // Number
  ctx.fillStyle = tl <= 5 ? '#e02828' : '#2a2a2a'
  ctx.font = `900 ${Math.round(13 * sc)}px sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(`${tl}`, cx, cy + 0.5 * sc)

  // Player color dot above ring
  ctx.beginPath()
  ctx.arc(cx, cy - r - 7 * sc, 4 * sc, 0, Math.PI * 2)
  ctx.fillStyle = playerColor
  ctx.fill()
}

export default function GameScreen() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef<GameState | null>(null)
  const rafRef = useRef<number>(0)
  const qrCanvasRef = useRef<HTMLCanvasElement>(null)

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
      width: 90, margin: 1,
      color: { dark: '#1a1a1a', light: '#ffffff' },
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

    const fW = W * 0.058
    const mechH = H * 0.082
    const floorH = H * 0.065
    const gX = fW
    const gW = W - fW * 2
    const gY = mechH
    const gH = H - mechH - floorH
    const railY = mechH * 0.52
    const sc = W / 700

    // ---- Outer frame (cream/off-white) ----
    ctx.fillStyle = '#e8e3d8'
    ctx.fillRect(0, 0, W, H)

    // Side walls gradient
    const leftWall = ctx.createLinearGradient(0, 0, fW, 0)
    leftWall.addColorStop(0, '#d0cbc0')
    leftWall.addColorStop(1, '#e0dbd0')
    ctx.fillStyle = leftWall
    ctx.fillRect(0, 0, fW, H)

    const rightWall = ctx.createLinearGradient(W - fW, 0, W, 0)
    rightWall.addColorStop(0, '#e0dbd0')
    rightWall.addColorStop(1, '#d0cbc0')
    ctx.fillStyle = rightWall
    ctx.fillRect(W - fW, 0, fW, H)

    // Top mechanism bar
    const mechGrad = ctx.createLinearGradient(0, 0, 0, mechH)
    mechGrad.addColorStop(0, '#d4cfc4')
    mechGrad.addColorStop(1, '#dedad0')
    ctx.fillStyle = mechGrad
    ctx.fillRect(0, 0, W, mechH)

    // Bottom base
    const baseGrad = ctx.createLinearGradient(0, H - floorH, 0, H)
    baseGrad.addColorStop(0, '#d0cbc0')
    baseGrad.addColorStop(1, '#c8c3b8')
    ctx.fillStyle = baseGrad
    ctx.fillRect(0, H - floorH, W, floorH)

    // ---- Interior (bright warm white) ----
    const intGrad = ctx.createLinearGradient(gX, gY, gX, gY + gH)
    intGrad.addColorStop(0, '#fdfaf4')
    intGrad.addColorStop(0.42, '#f8f4ec')
    intGrad.addColorStop(1, '#f0ece3')
    ctx.fillStyle = intGrad
    ctx.fillRect(gX, gY, gW, gH)

    // Ceiling light bloom (fluorescent lamp simulation)
    const topLight = ctx.createRadialGradient(gX + gW / 2, gY, 0, gX + gW / 2, gY + gH * 0.45, gW * 0.65)
    topLight.addColorStop(0, 'rgba(255,255,255,0.58)')
    topLight.addColorStop(0.52, 'rgba(255,255,255,0.14)')
    topLight.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = topLight
    ctx.fillRect(gX, gY, gW, gH)

    // Side wall shadows
    const lShadow = ctx.createLinearGradient(gX, 0, gX + gW * 0.14, 0)
    lShadow.addColorStop(0, 'rgba(0,0,0,0.11)')
    lShadow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = lShadow
    ctx.fillRect(gX, gY, gW * 0.14, gH)

    const rShadow = ctx.createLinearGradient(gX + gW * 0.86, 0, gX + gW, 0)
    rShadow.addColorStop(0, 'rgba(0,0,0,0)')
    rShadow.addColorStop(1, 'rgba(0,0,0,0.11)')
    ctx.fillStyle = rShadow
    ctx.fillRect(gX + gW * 0.86, gY, gW * 0.14, gH)

    // Interior floor (slightly warmer/darker)
    const intFloor = ctx.createLinearGradient(0, gY + gH - floorH * 0.65, 0, gY + gH)
    intFloor.addColorStop(0, '#ede7de')
    intFloor.addColorStop(1, '#e0dbd2')
    ctx.fillStyle = intFloor
    ctx.fillRect(gX, gY + gH - floorH * 0.65, gW, floorH * 0.65)

    // Floor-wall seam shadow
    ctx.fillStyle = 'rgba(0,0,0,0.055)'
    ctx.fillRect(gX, gY + gH - floorH * 0.68, gW, floorH * 0.1)

    // Horizontal rail in top mechanism bar
    const railGrad = ctx.createLinearGradient(0, railY - 4 * sc, 0, railY + 5 * sc)
    railGrad.addColorStop(0, '#b8b2a6')
    railGrad.addColorStop(0.4, '#d8d2c6')
    railGrad.addColorStop(0.6, '#f2eee6')
    railGrad.addColorStop(1, '#c4beb2')
    ctx.fillStyle = railGrad
    ctx.fillRect(gX, railY - 4 * sc, gW, 9 * sc)

    // Glass reflection strip (left edge of glass front)
    const glassRefl = ctx.createLinearGradient(gX, 0, gX + gW * 0.07, 0)
    glassRefl.addColorStop(0, 'rgba(255,255,255,0.18)')
    glassRefl.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = glassRefl
    ctx.fillRect(gX, gY, gW * 0.07, gH)

    // Glass frame borders
    ctx.strokeStyle = 'rgba(190,185,175,0.9)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(gX, gY); ctx.lineTo(gX, gY + gH)
    ctx.moveTo(gX + gW, gY); ctx.lineTo(gX + gW, gY + gH)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(190,185,175,0.5)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(gX, gY); ctx.lineTo(gX + gW, gY)
    ctx.moveTo(gX, gY + gH); ctx.lineTo(gX + gW, gY + gH)
    ctx.stroke()

    // ---- Game objects ----
    if (s) {
      const ballR = Math.max(17, Math.min(30, gW * 0.054))

      // Prizes (balls on the floor)
      s.prizes.forEach(prize => {
        if (prize.grabbed) return
        if (s.players.find(p => p.grabbedPrizeId === prize.id)) return
        const px = gX + (prize.x / 100) * gW
        const py = gY + (prize.y / 100) * gH
        drawPlasticBall(ctx, px, py, ballR, prize.color)
      })

      // Players (claws + timers)
      s.players.forEach(player => {
        const color = PLAYER_COLORS[player.slot]
        const springColor = SPRING_COLORS[player.slot]
        const clawPixelX = gX + (player.clawX / 100) * gW
        const descentMax = gH * 0.72
        const clawPixelY = gY + 15 * sc + (player.clawY / 100) * descentMax
        const hasGrab = player.grabbedPrizeId !== null

        drawWhiteClaw(ctx, clawPixelX, clawPixelY, railY, hasGrab, color, springColor, W)

        if (hasGrab) {
          const prize = s.prizes.find(p => p.id === player.grabbedPrizeId)
          if (prize) drawPlasticBall(ctx, clawPixelX, clawPixelY + 54 * sc, ballR, prize.color)
        }

        const tl = player.timeLeft ?? TURN_DURATION
        drawTimerRing(ctx, clawPixelX, gY + 30 * sc, tl, color, sc)
      })

      if (s.players.length === 0) {
        ctx.fillStyle = 'rgba(80,70,58,0.32)'
        ctx.font = `${W * 0.016}px sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('EN ATTENTE DE JOUEURS', W / 2, gY + gH * 0.38)
      }
    }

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
    <div style={{ position: 'fixed', inset: 0, background: '#e8e3d8', overflow: 'hidden' }}>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />

      {/* QR code — dark widget bottom-right */}
      <div style={{
        position: 'absolute', bottom: 20, right: 20,
        background: '#1a1a1a',
        borderRadius: 12, padding: '10px 10px 6px',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5,
        boxShadow: '0 4px 20px rgba(0,0,0,0.22)',
      }}>
        <canvas ref={qrCanvasRef} style={{ width: 80, height: 80, display: 'block', borderRadius: 4 }} />
        <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.45)', letterSpacing: 2, fontFamily: 'sans-serif' }}>
          JOUER
        </div>
      </div>

      {/* Win overlay */}
      {winEvent && (
        <div style={{
          position: 'absolute', inset: 0,
          background: 'rgba(255,255,255,0.90)',
          backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontFamily: 'sans-serif',
        }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{
              width: 96, height: 96, borderRadius: '50%',
              background: winEvent.prize?.color || '#ccc',
              margin: '0 auto 24px',
              boxShadow: `0 10px 48px ${winEvent.prize?.color}80`,
            }} />
            <div style={{ fontSize: 62, fontWeight: 900, color: '#1a1a1a', letterSpacing: 4 }}>
              GAGNÉ !
            </div>
            <div style={{
              display: 'inline-block', marginTop: 16,
              background: PLAYER_COLORS[winEvent.slot],
              borderRadius: 24, padding: '8px 24px',
              color: '#fff', fontWeight: 700, letterSpacing: 3, fontSize: 15,
            }}>
              JOUEUR {winEvent.slot}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
