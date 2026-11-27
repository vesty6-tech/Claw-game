import React, { useEffect, useRef, useState, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'
import QRCode from 'qrcode'

const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin
const TURN_DURATION = 25

const PLAYER_COLORS: Record<number, string> = {
  1: '#e74c3c',
  2: '#3498db',
  3: '#2ecc71',
}
const PLAYER_NAMES: Record<number, string> = {
  1: 'J1',
  2: 'J2',
  3: 'J3',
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

// ---- Drawing helpers ----

function drawBall(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.15)'
  ctx.shadowBlur = r * 0.6
  ctx.shadowOffsetY = r * 0.25
  const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.05, x, y, r)
  grad.addColorStop(0, lighten(color, 55))
  grad.addColorStop(0.4, color)
  grad.addColorStop(1, darken(color, 40))
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  const spec = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, 0, x - r * 0.3, y - r * 0.35, r * 0.5)
  spec.addColorStop(0, 'rgba(255,255,255,0.72)')
  spec.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = spec
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

function lighten(hex: string, a: number) {
  const r = Math.min(255, parseInt(hex.slice(1, 3), 16) + a)
  const g = Math.min(255, parseInt(hex.slice(3, 5), 16) + a)
  const b = Math.min(255, parseInt(hex.slice(5, 7), 16) + a)
  return `rgb(${r},${g},${b})`
}
function darken(hex: string, a: number) {
  const r = Math.max(0, parseInt(hex.slice(1, 3), 16) - a)
  const g = Math.max(0, parseInt(hex.slice(3, 5), 16) - a)
  const b = Math.max(0, parseInt(hex.slice(5, 7), 16) - a)
  return `rgb(${r},${g},${b})`
}

function drawSpring(ctx: CanvasRenderingContext2D, cx: number, topY: number, rings: number) {
  const rh = 7, rx = 7
  for (let i = 0; i < rings; i++) {
    const y = topY + i * rh + rh / 2
    ctx.beginPath()
    ctx.ellipse(cx, y, rx, rh * 0.4, 0, Math.PI, 0, true)
    ctx.strokeStyle = '#7aad28'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(cx, y, rx, rh * 0.4, 0, 0, Math.PI, false)
    ctx.strokeStyle = '#b5d44a'
    ctx.lineWidth = 2.5
    ctx.stroke()
  }
}

function drawClaw(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number,
  cableTopY: number,
  hasGrab: boolean,
  playerColor: string,
  W: number
) {
  const sc = W / 500
  const springLen = 46 * sc
  const springTopY = cy - springLen
  const prongLen = 30 * sc
  const spread = hasGrab ? 7 * sc : 16 * sc

  // Cable (player color)
  ctx.beginPath()
  ctx.moveTo(cx, cableTopY)
  ctx.lineTo(cx, springTopY)
  ctx.strokeStyle = playerColor
  ctx.lineWidth = 2
  ctx.globalAlpha = 0.7
  ctx.stroke()
  ctx.globalAlpha = 1

  // Spring
  drawSpring(ctx, cx, springTopY, 6)

  // Connector block
  const bw = 13 * sc, bh = 9 * sc
  ctx.fillStyle = '#c8d0d8'
  ctx.fillRect(cx - bw / 2, cy, bw, bh)

  // 4 prongs
  const offsets = [-spread * 1.2, -spread * 0.4, spread * 0.4, spread * 1.2]
  ctx.lineWidth = 2.5 * sc
  ctx.lineCap = 'round'
  for (const off of offsets) {
    const tipX = cx + off * 0.3
    ctx.beginPath()
    ctx.moveTo(cx + off * 0.3, cy + bh)
    ctx.bezierCurveTo(
      cx + off, cy + bh + prongLen * 0.4,
      cx + off, cy + bh + prongLen * 0.75,
      tipX, cy + bh + prongLen
    )
    ctx.strokeStyle = '#a8b4be'
    ctx.stroke()
  }

  // Player color dot on claw head
  ctx.beginPath()
  ctx.arc(cx, cy + bh / 2, 4 * sc, 0, Math.PI * 2)
  ctx.fillStyle = playerColor
  ctx.fill()
}

function drawMachineFrame(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  // Shadow
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.1)'
  ctx.shadowBlur = 18
  ctx.shadowOffsetY = 6
  ctx.fillStyle = '#fff'
  rrect(ctx, x, y, w, h, 10)
  ctx.fill()
  ctx.restore()
  // Border
  ctx.strokeStyle = '#e0dbd4'
  ctx.lineWidth = 1.5
  rrect(ctx, x, y, w, h, 10)
  ctx.stroke()
}

function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

// ---- Component ----

export default function GameScreen() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef<GameState | null>(null)
  const rafRef = useRef<number>(0)
  const qrCanvasRef = useRef<HTMLCanvasElement>(null)

  const [winEvent, setWinEvent] = useState<WinEvent | null>(null)
  const [scores, setScores] = useState<Record<number, number>>({})
  const [playerCount, setPlayerCount] = useState(0)
  const [queueLength, setQueueLength] = useState(0)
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
      color: { dark: '#333', light: '#fff' },
    })
  }, [controllerUrl])

  useEffect(() => {
    const socket: Socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      query: { type: 'screen' },
    })
    socket.on('state', (s: GameState) => {
      stateRef.current = s
      setPlayerCount(s.playerCount)
      setQueueLength(s.queueLength ?? 0)
      const sc: Record<number, number> = {}
      s.players.forEach(p => { sc[p.slot] = p.score })
      setScores(sc)
    })
    socket.on('win', (ev: WinEvent) => {
      setWinEvent(ev)
      setTimeout(() => setWinEvent(null), 2800)
    })
    return () => { socket.disconnect() }
  }, [])

  const render = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const W = canvas.width, H = canvas.height
    const s = stateRef.current

    // Background
    ctx.fillStyle = '#f4f0eb'
    ctx.fillRect(0, 0, W, H)

    const mX = W * 0.06, mW = W * 0.88
    const mY = H * 0.02, mH = H * 0.90
    const gX = mX + 1, gW = mW - 2
    const gY = mY + 50, gH = mH - 60

    drawMachineFrame(ctx, mX, mY, mW, mH)

    // Interior
    ctx.fillStyle = '#faf6f0'
    ctx.fillRect(gX, gY, gW, gH)

    // Top mechanism header
    ctx.fillStyle = '#f0ece6'
    ctx.fillRect(mX, mY, mW, 50)
    ctx.strokeStyle = '#e0dbd4'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(mX, mY + 50)
    ctx.lineTo(mX + mW, mY + 50)
    ctx.stroke()

    if (s) {
      const ballR = Math.max(13, gW * 0.052)

      // Draw prizes
      s.prizes.forEach(prize => {
        if (prize.grabbed) return
        // Check if being held by a player
        const holder = s.players.find(p => p.grabbedPrizeId === prize.id)
        if (holder) return // drawn with claw below
        const px = gX + (prize.x / 100) * gW
        const py = gY + (prize.y / 100) * gH
        drawBall(ctx, px, py, ballR, prize.color)
      })

      // Draw all 3 claw slots (rail guide lines)
      const railY = mY + 15
      ctx.strokeStyle = 'rgba(0,0,0,0.06)'
      ctx.lineWidth = 1
      ctx.setLineDash([4, 4])
      for (const slot of [1, 2, 3] as const) {
        const startX = gX + (slot === 1 ? 0.2 : slot === 2 ? 0.5 : 0.8) * gW
        ctx.beginPath()
        ctx.moveTo(startX, railY)
        ctx.lineTo(startX, gY + gH)
        ctx.stroke()
      }
      ctx.setLineDash([])

      // Draw each player's claw
      s.players.forEach(player => {
        const color = PLAYER_COLORS[player.slot]
        const clawPixelX = gX + (player.clawX / 100) * gW
        const descentMax = gH * 0.72
        const clawPixelY = gY + 15 + (player.clawY / 100) * descentMax
        const hasGrab = player.grabbedPrizeId !== null

        drawClaw(ctx, clawPixelX, clawPixelY, railY, hasGrab, color, W)

        // Draw prize held by this claw
        if (hasGrab) {
          const prize = s.prizes.find(p => p.id === player.grabbedPrizeId)
          if (prize) {
            drawBall(ctx, clawPixelX, clawPixelY + 44 * (W / 500), ballR, prize.color)
          }
        }

        // Timer badge at top of glass column
        const tl = player.timeLeft ?? TURN_DURATION
        const badgeColor = tl > 10 ? '#27ae60' : tl > 5 ? '#e67e22' : '#e74c3c'
        const tw = 38, th = 22
        const bx = clawPixelX - tw / 2
        const by = gY + 4
        ctx.fillStyle = badgeColor
        rrect(ctx, bx, by, tw, th, 6)
        ctx.fill()
        ctx.fillStyle = '#fff'
        ctx.font = `bold ${13}px sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(`${tl}s`, clawPixelX, by + th / 2)
      })

      // "Waiting" if no players
      if (s.players.length === 0) {
        ctx.fillStyle = '#bbb'
        ctx.font = `${W * 0.022}px sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('En attente de joueurs…', W / 2, gY + gH / 2)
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
      const p = canvas.parentElement!
      canvas.width = p.clientWidth
      canvas.height = p.clientHeight
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  return (
    <div className="fixed inset-0 flex flex-col" style={{ background: '#f4f0eb', fontFamily: 'sans-serif' }}>
      {/* Header */}
      <div style={{
        height: 56, flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 20px', background: '#fff', borderBottom: '1px solid #e8e4e0',
      }}>
        <div style={{ fontWeight: 900, fontSize: 20, letterSpacing: 1, color: '#1a1a1a' }}>
          LUCKY<sup style={{ fontSize: 10 }}>®</sup>&nbsp;GRAB
        </div>
        {/* Player scores */}
        <div style={{ display: 'flex', gap: 16 }}>
          {[1, 2, 3].map(slot => (
            <div key={slot} style={{
              display: 'flex', alignItems: 'center', gap: 6,
              opacity: scores[slot] !== undefined ? 1 : 0.3,
            }}>
              <div style={{
                width: 10, height: 10, borderRadius: '50%',
                background: PLAYER_COLORS[slot as 1|2|3],
              }} />
              <span style={{ fontWeight: 700, fontSize: 15, color: '#1a1a1a' }}>
                {PLAYER_NAMES[slot]} : {scores[slot] ?? 0}
              </span>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 12, color: '#aaa' }}>
          {playerCount}/3 joueurs
        </div>
      </div>

      {/* Canvas */}
      <div className="flex-1 relative">
        <canvas ref={canvasRef} className="w-full h-full" />

        {/* Win overlay */}
        {winEvent && (
          <div style={{
            position: 'absolute', inset: 0,
            background: 'rgba(255,255,255,0.88)',
            backdropFilter: 'blur(4px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <div style={{
              textAlign: 'center', background: '#fff',
              borderRadius: 20, padding: '28px 44px',
              boxShadow: '0 20px 60px rgba(0,0,0,0.12)',
              border: `3px solid ${PLAYER_COLORS[winEvent.slot]}`,
            }}>
              <div style={{
                width: 56, height: 56, borderRadius: '50%',
                background: winEvent.prize?.color || '#ccc',
                margin: '0 auto 12px',
                boxShadow: `0 6px 20px ${winEvent.prize?.color || '#ccc'}88`,
              }} />
              <div style={{
                display: 'inline-block',
                background: PLAYER_COLORS[winEvent.slot],
                color: '#fff', borderRadius: 20, padding: '2px 12px',
                fontSize: 12, fontWeight: 700, marginBottom: 8,
              }}>
                JOUEUR {winEvent.slot}
              </div>
              <div style={{ fontWeight: 900, fontSize: 28, color: '#1a1a1a' }}>GAGNÉ !</div>
              <div style={{ color: '#888', fontSize: 14, marginTop: 4 }}>Score : {winEvent.score}</div>
            </div>
          </div>
        )}
      </div>

      {/* QR footer */}
      <div style={{
        height: 100, flexShrink: 0,
        display: 'flex', alignItems: 'center', gap: 16, padding: '0 20px',
        background: '#fff', borderTop: '1px solid #e8e4e0',
      }}>
        <canvas ref={qrCanvasRef} style={{ width: 76, height: 76, borderRadius: 6 }} />
        <div>
          <div style={{ fontWeight: 700, fontSize: 13, color: '#1a1a1a', marginBottom: 3 }}>
            JUSQU'À 3 JOUEURS SIMULTANÉS
          </div>
          <div style={{ fontSize: 11, color: '#888', wordBreak: 'break-all', maxWidth: 230 }}>
            {controllerUrl}
          </div>
          <div style={{ fontSize: 11, color: '#5a9a40', marginTop: 3 }}>
            ↑ Scanne le QR ou tape l'URL sur ton téléphone
          </div>
        </div>
        {/* Queue + legend */}
        <div style={{ marginLeft: 'auto', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
          {queueLength > 0 && (
            <div style={{
              background: '#fff3cd', border: '1px solid #f0ad4e',
              borderRadius: 20, padding: '3px 12px',
              fontSize: 11, fontWeight: 700, color: '#856404',
            }}>
              ⏳ {queueLength} en attente
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {[1, 2, 3].map(s => (
              <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: PLAYER_COLORS[s as 1|2|3] }} />
                <span style={{ fontSize: 11, color: '#888' }}>Joueur {s}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
