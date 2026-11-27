import React, { useEffect, useRef, useState, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'
import QRCode from 'qrcode'

const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin
const TURN_DURATION = 25
const GRAVITY = 1400       // px/s²
const RESTITUTION = 0.20   // bounce factor
const DAMPING = 0.982      // per-frame velocity retention
const SOLVER_PASSES = 6    // collision iteration passes for stability (50 balls)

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
interface PhysBall {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  color: string
}

// ---- Helpers ----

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

// ---- Draw functions ----

function drawPlasticBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  // Ground contact shadow (flattened ellipse beneath ball)
  ctx.save()
  const sg = ctx.createRadialGradient(x, y + r * 0.88, 0, x, y + r * 0.88, r * 0.95)
  sg.addColorStop(0, 'rgba(0,0,0,0.26)')
  sg.addColorStop(0.6, 'rgba(0,0,0,0.10)')
  sg.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = sg
  ctx.beginPath()
  ctx.ellipse(x, y + r * 0.84, r * 0.90, r * 0.21, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // Main sphere body — satin/matte plastic finish
  // Lit from upper-left, single gradient center
  const grad = ctx.createRadialGradient(x - r * 0.22, y - r * 0.22, r * 0.04, x + r * 0.08, y + r * 0.1, r)
  grad.addColorStop(0,    lighten(color, 50))
  grad.addColorStop(0.38, lighten(color, 16))
  grad.addColorStop(0.72, color)
  grad.addColorStop(1,    darken(color, 44))
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  // Large soft specular (satin = wide spread, moderate intensity)
  const sx = x - r * 0.26, sy = y - r * 0.28
  const s1 = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 0.72)
  s1.addColorStop(0,    'rgba(255,255,255,0.78)')
  s1.addColorStop(0.28, 'rgba(255,255,255,0.32)')
  s1.addColorStop(0.65, 'rgba(255,255,255,0.06)')
  s1.addColorStop(1,    'rgba(255,255,255,0)')
  ctx.fillStyle = s1
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  // Tiny sharp hot spot inside specular (adds realism)
  const hs = ctx.createRadialGradient(sx + r*0.06, sy + r*0.06, 0, sx + r*0.06, sy + r*0.06, r * 0.22)
  hs.addColorStop(0,   'rgba(255,255,255,0.65)')
  hs.addColorStop(1,   'rgba(255,255,255,0)')
  ctx.fillStyle = hs
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()

  // Subtle ambient occlusion / darkening on lower-right rim
  const ao = ctx.createRadialGradient(x, y, r * 0.55, x, y, r)
  ao.addColorStop(0, 'rgba(0,0,0,0)')
  ao.addColorStop(1, 'rgba(0,0,0,0.12)')
  ctx.fillStyle = ao
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

function drawColoredSpring(
  ctx: CanvasRenderingContext2D, cx: number, topY: number, rings: number, sc: number, color: string
) {
  const rh = 7 * sc, rx = 7.5 * sc
  for (let i = 0; i < rings; i++) {
    const y = topY + i * rh + rh / 2
    ctx.beginPath()
    ctx.ellipse(cx, y, rx, rh * 0.42, 0, Math.PI, 0, true)
    ctx.strokeStyle = darken(color, 48)
    ctx.lineWidth = 2.8 * sc
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(cx, y, rx, rh * 0.42, 0, 0, Math.PI, false)
    ctx.strokeStyle = color
    ctx.lineWidth = 3.3 * sc
    ctx.stroke()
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

  ctx.beginPath()
  ctx.moveTo(cx, cableTopY)
  ctx.lineTo(cx, springTopY - 2 * sc)
  ctx.strokeStyle = '#a0a0a8'
  ctx.lineWidth = 2.5 * sc
  ctx.lineCap = 'round'
  ctx.stroke()

  drawColoredSpring(ctx, cx, springTopY, 7, sc, springColor)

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
  ctx.fillStyle = 'rgba(255,255,255,0.75)'
  ctx.fillRect(bx + sc, by + sc, bw - 2 * sc, 2 * sc)

  const offsets = [-spread * 1.3, -spread * 0.4, spread * 0.4, spread * 1.3]
  for (const off of offsets) {
    const startX = cx + off * 0.3
    const tipX = cx + off * 0.22
    ctx.beginPath()
    ctx.moveTo(startX, cy + bh)
    ctx.bezierCurveTo(cx + off, cy + bh + prongLen * 0.42, cx + off, cy + bh + prongLen * 0.76, tipX, cy + bh + prongLen)
    ctx.strokeStyle = '#aeaeb4'
    ctx.lineWidth = 5.5 * sc
    ctx.lineCap = 'round'
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(startX, cy + bh)
    ctx.bezierCurveTo(cx + off, cy + bh + prongLen * 0.42, cx + off, cy + bh + prongLen * 0.76, tipX, cy + bh + prongLen)
    ctx.strokeStyle = '#ebebed'
    ctx.lineWidth = 4 * sc
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(startX - 0.5 * sc, cy + bh)
    ctx.bezierCurveTo(cx + off - sc, cy + bh + prongLen * 0.42, cx + off - sc, cy + bh + prongLen * 0.76, tipX - 0.5 * sc, cy + bh + prongLen)
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'
    ctx.lineWidth = 1.5 * sc
    ctx.stroke()
  }

  ctx.beginPath()
  ctx.arc(cx, cy + bh / 2, 4.5 * sc, 0, Math.PI * 2)
  ctx.fillStyle = playerColor
  ctx.fill()
}

function drawTimerRing(
  ctx: CanvasRenderingContext2D, cx: number, cy: number,
  tl: number, playerColor: string, sc: number
) {
  const r = 18 * sc
  const frac = Math.max(0, tl / TURN_DURATION)
  const col = tl > 10 ? '#28b84a' : tl > 5 ? '#f59a20' : '#e02828'

  ctx.beginPath()
  ctx.arc(cx, cy, r + 2.5 * sc, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255,255,255,0.90)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(0,0,0,0.08)'
  ctx.lineWidth = 0.6 * sc
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(0,0,0,0.10)'
  ctx.lineWidth = 3.5 * sc
  ctx.stroke()

  if (frac > 0) {
    ctx.beginPath()
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2)
    ctx.strokeStyle = col
    ctx.lineWidth = 3.5 * sc
    ctx.lineCap = 'round'
    ctx.stroke()
  }

  ctx.fillStyle = tl <= 5 ? '#e02828' : '#2a2a2a'
  ctx.font = `900 ${Math.round(13 * sc)}px sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(`${tl}`, cx, cy + 0.5 * sc)

  ctx.beginPath()
  ctx.arc(cx, cy - r - 7 * sc, 4 * sc, 0, Math.PI * 2)
  ctx.fillStyle = playerColor
  ctx.fill()
}

// ---- Component ----

export default function GameScreen() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef<GameState | null>(null)
  const rafRef = useRef<number>(0)
  const qrCanvasRef = useRef<HTMLCanvasElement>(null)
  const physBallsRef = useRef<Map<number, PhysBall>>(new Map())
  const prevTimeRef = useRef<number>(Date.now())
  const initializedRef = useRef(false)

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

    const now = Date.now()
    const dt = Math.min((now - prevTimeRef.current) / 1000, 1 / 30)
    prevTimeRef.current = now

    const fW = W * 0.058
    const mechH = H * 0.082
    const floorH = H * 0.065
    const gX = fW
    const gW = W - fW * 2
    const gY = mechH
    const gH = H - mechH - floorH
    const railY = mechH * 0.52
    const sc = W / 700
    const floorY = gY + gH          // physics floor
    const ballR = Math.max(18, Math.min(34, gW * 0.056))

    // ---- Physics: initialize on first state ----
    if (s && !initializedRef.current && s.prizes.length > 0) {
      initializedRef.current = true
      const physBalls = physBallsRef.current
      const active = s.prizes.filter(p => !p.grabbed)
      const diameter = ballR * 2
      const rowH = ballR * Math.sqrt(3)   // hexagonal packing row height
      let placed = 0
      let row = 0
      while (placed < active.length) {
        const offset = (row % 2 === 0) ? 0 : ballR
        const y = floorY - ballR * 1.05 - row * rowH
        if (y - ballR < gY) break
        let col = 0
        while (placed < active.length) {
          const x = gX + ballR + offset + col * diameter
          if (x + ballR > gX + gW) break
          physBalls.set(active[placed].id, {
            id: active[placed].id,
            x, y, vx: 0, vy: 0,
            color: active[placed].color,
          })
          placed++
          col++
        }
        row++
      }
      // Overflow: drop from above
      while (placed < active.length) {
        physBalls.set(active[placed].id, {
          id: active[placed].id,
          x: gX + ballR + Math.random() * (gW - 2 * ballR),
          y: gY + ballR,
          vx: (Math.random() - 0.5) * 60, vy: 0,
          color: active[placed].color,
        })
        placed++
      }
    }

    // ---- Physics: sync with server ----
    if (s) {
      const physBalls = physBallsRef.current
      const grabbedIds = new Set<number>()
      for (const p of s.players) if (p.grabbedPrizeId !== null) grabbedIds.add(p.grabbedPrizeId)

      // Active (not grabbed) prize ids
      const activePrizeIds = new Set(s.prizes.filter(p => !p.grabbed).map(p => p.id))

      // Remove balls that left server state
      for (const [id] of physBalls) {
        if (!activePrizeIds.has(id)) physBalls.delete(id)
      }

      // Add newly appeared balls (drop from above)
      for (const prize of s.prizes) {
        if (prize.grabbed) continue
        if (!physBalls.has(prize.id)) {
          physBalls.set(prize.id, {
            id: prize.id,
            x: gX + ballR + Math.random() * (gW - 2 * ballR),
            y: gY + ballR,
            vx: (Math.random() - 0.5) * 80, vy: 0,
            color: prize.color,
          })
        }
      }

      // ---- Physics step ----
      const balls = [...physBalls.values()]

      // Apply gravity + damping + integrate
      for (const b of balls) {
        if (grabbedIds.has(b.id)) continue
        b.vy += GRAVITY * dt
        b.vx *= DAMPING
        b.vy *= DAMPING
        b.x += b.vx * dt
        b.y += b.vy * dt
      }

      // Boundary resolution
      for (const b of balls) {
        if (grabbedIds.has(b.id)) continue
        if (b.x - ballR < gX) { b.x = gX + ballR; b.vx = Math.abs(b.vx) * RESTITUTION }
        if (b.x + ballR > gX + gW) { b.x = gX + gW - ballR; b.vx = -Math.abs(b.vx) * RESTITUTION }
        if (b.y - ballR < gY) { b.y = gY + ballR; b.vy = Math.abs(b.vy) * RESTITUTION }
        if (b.y + ballR > floorY) { b.y = floorY - ballR; b.vy = -Math.abs(b.vy) * RESTITUTION }
      }

      // Ball-ball collision (multiple solver passes)
      for (let pass = 0; pass < SOLVER_PASSES; pass++) {
        for (let i = 0; i < balls.length; i++) {
          if (grabbedIds.has(balls[i].id)) continue
          for (let j = i + 1; j < balls.length; j++) {
            if (grabbedIds.has(balls[j].id)) continue
            const b1 = balls[i], b2 = balls[j]
            const dx = b2.x - b1.x, dy = b2.y - b1.y
            const dist2 = dx * dx + dy * dy
            const minDist = ballR * 2
            if (dist2 < minDist * minDist && dist2 > 0.001) {
              const dist = Math.sqrt(dist2)
              const nx = dx / dist, ny = dy / dist
              const overlap = (minDist - dist) * 0.5
              b1.x -= nx * overlap; b1.y -= ny * overlap
              b2.x += nx * overlap; b2.y += ny * overlap
              // Keep inside bounds after push
              if (b1.x - ballR < gX) b1.x = gX + ballR
              if (b1.x + ballR > gX + gW) b1.x = gX + gW - ballR
              if (b1.y + ballR > floorY) b1.y = floorY - ballR
              if (b2.x - ballR < gX) b2.x = gX + ballR
              if (b2.x + ballR > gX + gW) b2.x = gX + gW - ballR
              if (b2.y + ballR > floorY) b2.y = floorY - ballR
              // Impulse
              const rvn = (b2.vx - b1.vx) * nx + (b2.vy - b1.vy) * ny
              if (rvn < 0) {
                const imp = -(1 + RESTITUTION) * rvn * 0.5
                b1.vx -= imp * nx; b1.vy -= imp * ny
                b2.vx += imp * nx; b2.vy += imp * ny
              }
            }
          }
        }
      }

      // Claw-ball interaction: descending/ascending claws push balls
      for (const player of s.players) {
        if (player.phase === 'idle') continue
        const clawPixelX = gX + (player.clawX / 100) * gW
        const descentMax = gH * 0.80
        const clawPixelY = gY + 15 * sc + (player.clawY / 100) * descentMax
        const hasGrab = player.grabbedPrizeId !== null
        // Claw tip center and effective radius
        const tipY = clawPixelY + (13 + 46) * sc
        const tipR = hasGrab ? 18 * sc : 32 * sc

        for (const b of balls) {
          if (grabbedIds.has(b.id)) continue
          const dx = b.x - clawPixelX, dy = b.y - tipY
          const dist2 = dx * dx + dy * dy
          const minDist = tipR + ballR
          if (dist2 < minDist * minDist && dist2 > 0.001) {
            const dist = Math.sqrt(dist2)
            const nx = dx / dist, ny = dy / dist
            const overlap = minDist - dist
            b.x += nx * overlap
            b.y += ny * overlap
            b.vx += nx * 180
            b.vy += ny * 180
            if (b.x - ballR < gX) b.x = gX + ballR
            if (b.x + ballR > gX + gW) b.x = gX + gW - ballR
            if (b.y + ballR > floorY) b.y = floorY - ballR
          }
        }
      }

      // Move grabbed ball to claw tip (for ascending)
      for (const player of s.players) {
        if (player.grabbedPrizeId === null) continue
        const b = physBalls.get(player.grabbedPrizeId)
        if (b) {
          const clawPixelX = gX + (player.clawX / 100) * gW
          const descentMax = gH * 0.80
          const clawPixelY = gY + 15 * sc + (player.clawY / 100) * descentMax
          b.x = clawPixelX
          b.y = clawPixelY + 54 * sc
          b.vx = 0; b.vy = 0
        }
      }
    }

    // ---- Draw background ----

    ctx.fillStyle = '#e8e3d8'
    ctx.fillRect(0, 0, W, H)

    const leftWall = ctx.createLinearGradient(0, 0, fW, 0)
    leftWall.addColorStop(0, '#d0cbc0'); leftWall.addColorStop(1, '#e0dbd0')
    ctx.fillStyle = leftWall; ctx.fillRect(0, 0, fW, H)

    const rightWall = ctx.createLinearGradient(W - fW, 0, W, 0)
    rightWall.addColorStop(0, '#e0dbd0'); rightWall.addColorStop(1, '#d0cbc0')
    ctx.fillStyle = rightWall; ctx.fillRect(W - fW, 0, fW, H)

    const mechGrad = ctx.createLinearGradient(0, 0, 0, mechH)
    mechGrad.addColorStop(0, '#d4cfc4'); mechGrad.addColorStop(1, '#dedad0')
    ctx.fillStyle = mechGrad; ctx.fillRect(0, 0, W, mechH)

    const baseGrad = ctx.createLinearGradient(0, H - floorH, 0, H)
    baseGrad.addColorStop(0, '#d0cbc0'); baseGrad.addColorStop(1, '#c8c3b8')
    ctx.fillStyle = baseGrad; ctx.fillRect(0, H - floorH, W, floorH)

    // Interior
    const intGrad = ctx.createLinearGradient(gX, gY, gX, gY + gH)
    intGrad.addColorStop(0, '#fdfaf4'); intGrad.addColorStop(0.42, '#f8f4ec'); intGrad.addColorStop(1, '#f0ece3')
    ctx.fillStyle = intGrad; ctx.fillRect(gX, gY, gW, gH)

    const topLight = ctx.createRadialGradient(gX + gW / 2, gY, 0, gX + gW / 2, gY + gH * 0.45, gW * 0.65)
    topLight.addColorStop(0, 'rgba(255,255,255,0.58)'); topLight.addColorStop(0.52, 'rgba(255,255,255,0.14)'); topLight.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = topLight; ctx.fillRect(gX, gY, gW, gH)

    const lShadow = ctx.createLinearGradient(gX, 0, gX + gW * 0.14, 0)
    lShadow.addColorStop(0, 'rgba(0,0,0,0.11)'); lShadow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = lShadow; ctx.fillRect(gX, gY, gW * 0.14, gH)

    const rShadow = ctx.createLinearGradient(gX + gW * 0.86, 0, gX + gW, 0)
    rShadow.addColorStop(0, 'rgba(0,0,0,0)'); rShadow.addColorStop(1, 'rgba(0,0,0,0.11)')
    ctx.fillStyle = rShadow; ctx.fillRect(gX + gW * 0.86, gY, gW * 0.14, gH)

    const intFloor = ctx.createLinearGradient(0, gY + gH - floorH * 0.65, 0, gY + gH)
    intFloor.addColorStop(0, '#ede7de'); intFloor.addColorStop(1, '#e0dbd2')
    ctx.fillStyle = intFloor; ctx.fillRect(gX, gY + gH - floorH * 0.65, gW, floorH * 0.65)

    ctx.fillStyle = 'rgba(0,0,0,0.055)'
    ctx.fillRect(gX, gY + gH - floorH * 0.68, gW, floorH * 0.1)

    // Rail
    const railGrad = ctx.createLinearGradient(0, railY - 4 * sc, 0, railY + 5 * sc)
    railGrad.addColorStop(0, '#b8b2a6'); railGrad.addColorStop(0.4, '#d8d2c6')
    railGrad.addColorStop(0.6, '#f2eee6'); railGrad.addColorStop(1, '#c4beb2')
    ctx.fillStyle = railGrad; ctx.fillRect(gX, railY - 4 * sc, gW, 9 * sc)

    const glassRefl = ctx.createLinearGradient(gX, 0, gX + gW * 0.07, 0)
    glassRefl.addColorStop(0, 'rgba(255,255,255,0.18)'); glassRefl.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = glassRefl; ctx.fillRect(gX, gY, gW * 0.07, gH)

    ctx.strokeStyle = 'rgba(190,185,175,0.9)'; ctx.lineWidth = 1.5
    ctx.beginPath(); ctx.moveTo(gX, gY); ctx.lineTo(gX, gY + gH)
    ctx.moveTo(gX + gW, gY); ctx.lineTo(gX + gW, gY + gH); ctx.stroke()
    ctx.strokeStyle = 'rgba(190,185,175,0.5)'; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(gX, gY); ctx.lineTo(gX + gW, gY)
    ctx.moveTo(gX, gY + gH); ctx.lineTo(gX + gW, gY + gH); ctx.stroke()

    // ---- Draw balls (physics positions) ----
    if (s) {
      const physBalls = physBallsRef.current
      const grabbedIds = new Set<number>()
      for (const p of s.players) if (p.grabbedPrizeId !== null) grabbedIds.add(p.grabbedPrizeId)

      for (const [, b] of physBalls) {
        drawPlasticBall(ctx, b.x, b.y, ballR, b.color)
      }

      // Claws + grabbed balls on top
      s.players.forEach(player => {
        const color = PLAYER_COLORS[player.slot]
        const springColor = SPRING_COLORS[player.slot]
        const clawPixelX = gX + (player.clawX / 100) * gW
        const descentMax = gH * 0.80
        const clawPixelY = gY + 15 * sc + (player.clawY / 100) * descentMax

        drawWhiteClaw(ctx, clawPixelX, clawPixelY, railY, player.grabbedPrizeId !== null, color, springColor, W)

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
    const resize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
      // Reset physics init so balls re-settle to new size
      initializedRef.current = false
      physBallsRef.current.clear()
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#e8e3d8', overflow: 'hidden' }}>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />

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
