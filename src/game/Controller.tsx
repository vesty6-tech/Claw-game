import React, { useEffect, useRef, useState, useCallback } from 'react'
import { io, Socket } from 'socket.io-client'

const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin

const PLAYER_COLORS: Record<number, string> = {
  1: '#e74c3c',
  2: '#3498db',
  3: '#2ecc71',
}
const PLAYER_LABELS: Record<number, string> = {
  1: 'JOUEUR 1',
  2: 'JOUEUR 2',
  3: 'JOUEUR 3',
}

type Phase = 'idle' | 'descending' | 'ascending'
type Screen = 'connecting' | 'waiting' | 'playing' | 'timeup'

export default function Controller() {
  const socketRef = useRef<Socket | null>(null)
  const slotRef = useRef<number | null>(null)

  const [screen, setScreen] = useState<Screen>('connecting')
  const [slot, setSlot] = useState<number | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [score, setScore] = useState(0)
  const [timeLeft, setTimeLeft] = useState(25)
  const [queuePosition, setQueuePosition] = useState(1)
  const [queueTotal, setQueueTotal] = useState(1)
  const [winColor, setWinColor] = useState<string | null>(null)

  useEffect(() => {
    const socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      query: { type: 'controller' },
    })
    socketRef.current = socket

    socket.on('connect', () => setScreen(s => s === 'connecting' ? 'connecting' : s))
    socket.on('disconnect', () => { setScreen('connecting'); setSlot(null); slotRef.current = null })

    socket.on('assigned', ({ slot: s }: { slot: number; color: string }) => {
      setSlot(s)
      slotRef.current = s
      setPhase('idle')
      setTimeLeft(25)
      setScreen('playing')
    })

    socket.on('queue_position', ({ position, total }: { position: number; total: number }) => {
      setQueuePosition(position)
      setQueueTotal(total)
      setScreen('waiting')
    })

    socket.on('time_up', () => {
      setScreen('timeup')
      setSlot(null)
      slotRef.current = null
    })

    socket.on('state', (s: { players: Array<{ slot: number; phase: Phase; score: number; timeLeft: number }> }) => {
      const mySlot = slotRef.current
      if (!mySlot) return
      const me = s.players.find(p => p.slot === mySlot)
      if (!me) return
      setPhase(me.phase)
      setScore(me.score)
      setTimeLeft(me.timeLeft)
    })

    socket.on('win', (ev: { prize: { color: string }; slot: number }) => {
      if (ev.slot === slotRef.current) {
        setWinColor(ev.prize?.color || '#ccc')
        if (navigator.vibrate) navigator.vibrate([150, 80, 150])
        setTimeout(() => setWinColor(null), 2200)
      }
    })

    return () => { socket.disconnect() }
  }, [])

  const sendMove = useCallback((dir: 'left' | 'right' | 'stop') => {
    socketRef.current?.emit('move', { dir })
  }, [])

  const sendGrab = useCallback(() => {
    socketRef.current?.emit('grab')
    if (navigator.vibrate) navigator.vibrate(60)
  }, [])

  const sendRequeue = useCallback(() => {
    socketRef.current?.emit('requeue')
    setScreen('waiting')
    setQueuePosition(999)
  }, [])

  const color = slot ? PLAYER_COLORS[slot] : '#888'
  const isBusy = phase !== 'idle'

  // ---- Connecting ----
  if (screen === 'connecting') {
    return (
      <div style={outerStyle('#f4f0eb')}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 36, marginBottom: 16 }}>⏳</div>
          <div style={{ fontWeight: 700, fontSize: 16, color: '#888' }}>Connexion…</div>
        </div>
      </div>
    )
  }

  // ---- Waiting in queue ----
  if (screen === 'waiting') {
    return (
      <div style={outerStyle('#f4f0eb')}>
        <div style={{ textAlign: 'center', padding: '0 32px' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🎰</div>
          <div style={{
            fontWeight: 900, fontSize: 20, color: '#1a1a1a',
            letterSpacing: 1, marginBottom: 8,
          }}>
            EN FILE D'ATTENTE
          </div>
          <div style={{
            background: '#fff', borderRadius: 16,
            padding: '20px 32px', marginTop: 20,
            boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
            border: '1px solid #e0dbd4',
          }}>
            <div style={{ fontSize: 48, fontWeight: 900, color: '#1a1a1a', lineHeight: 1 }}>
              {queuePosition === 999 ? '…' : queuePosition}
            </div>
            <div style={{ fontSize: 13, color: '#888', marginTop: 6 }}>
              {queueTotal > 1 ? `sur ${queueTotal} en attente` : 'prochain à jouer'}
            </div>
          </div>
          <div style={{ fontSize: 12, color: '#aaa', marginTop: 24 }}>
            Tu seras assigné automatiquement quand une place se libère
          </div>
        </div>
      </div>
    )
  }

  // ---- Time's up ----
  if (screen === 'timeup') {
    return (
      <div style={outerStyle('#f4f0eb')}>
        <div style={{ textAlign: 'center', padding: '0 32px' }}>
          <div style={{ fontSize: 56, marginBottom: 12 }}>⏰</div>
          <div style={{
            fontWeight: 900, fontSize: 26, color: '#e74c3c',
            letterSpacing: 2, marginBottom: 8,
          }}>
            TEMPS ÉCOULÉ
          </div>
          <div style={{ fontSize: 14, color: '#888', marginBottom: 32 }}>
            Ton temps de jeu est terminé.
          </div>
          <button
            style={{
              width: 200, height: 56, borderRadius: 28,
              background: '#1a1a1a', color: '#fff',
              fontSize: 16, fontWeight: 900, letterSpacing: 2,
              border: 'none', cursor: 'pointer',
              boxShadow: '0 6px 20px rgba(0,0,0,0.2)',
            }}
            onClick={sendRequeue}
          >
            REJOUER
          </button>
        </div>
      </div>
    )
  }

  // ---- Playing ----
  const urgency = timeLeft <= 5 ? 'red' : timeLeft <= 10 ? 'orange' : 'green'
  const timerColor = urgency === 'red' ? '#e74c3c' : urgency === 'orange' ? '#e67e22' : '#27ae60'

  return (
    <div style={outerStyle('#f4f0eb')}>
      {/* Header */}
      <div style={{
        height: 56, flexShrink: 0, width: '100%',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 20px', background: '#fff', borderBottom: '1px solid #e8e4e0',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 12, height: 12, borderRadius: '50%', background: color }} />
          <span style={{ fontWeight: 900, fontSize: 16, color: '#1a1a1a', letterSpacing: 1 }}>
            {slot ? PLAYER_LABELS[slot] : ''}
          </span>
        </div>
        <span style={{ fontWeight: 700, fontSize: 14, color: '#1a1a1a' }}>🏆 {score}</span>
      </div>

      {/* Win flash */}
      {winColor && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 50,
          background: 'rgba(255,255,255,0.93)',
          display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center',
        }}>
          <div style={{
            width: 72, height: 72, borderRadius: '50%',
            background: winColor, marginBottom: 20,
            boxShadow: `0 12px 32px ${winColor}88`,
          }} />
          <div style={{ fontWeight: 900, fontSize: 32, color: '#1a1a1a' }}>GAGNÉ !</div>
        </div>
      )}

      {/* Timer */}
      <div style={{
        padding: '14px 0 0', flexShrink: 0,
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
      }}>
        <div style={{
          fontSize: 52, fontWeight: 900, lineHeight: 1,
          color: timerColor,
          transition: 'color 0.4s',
          fontVariantNumeric: 'tabular-nums',
        }}>
          {timeLeft}
        </div>
        <div style={{ fontSize: 10, color: '#bbb', letterSpacing: 1 }}>SECONDES</div>
        {/* Timer bar */}
        <div style={{
          width: 160, height: 4, background: '#e8e4e0', borderRadius: 2, overflow: 'hidden',
        }}>
          <div style={{
            height: '100%', background: timerColor,
            width: `${(timeLeft / 25) * 100}%`,
            transition: 'width 1s linear, background 0.4s',
          }} />
        </div>
      </div>

      {/* Status pill */}
      <div style={{ padding: '10px 0 0', display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
        <div style={{
          background: isBusy ? color : '#fff',
          color: isBusy ? '#fff' : '#aaa',
          border: `1px solid ${isBusy ? color : '#e0dbd4'}`,
          borderRadius: 20, padding: '5px 20px',
          fontSize: 12, fontWeight: 700, letterSpacing: 1,
          transition: 'all 0.2s',
        }}>
          {phase === 'idle' ? 'PRÊT' : phase === 'descending' ? '⬇  DESCENTE' : '⬆  REMONTÉE'}
        </div>
      </div>

      {/* Controls */}
      <div style={{
        flex: 1, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 28, padding: 24,
      }}>
        <div style={{ display: 'flex', gap: 24 }}>
          <DirBtn label="◀" accent={color} disabled={isBusy} onStart={() => sendMove('left')} onEnd={() => sendMove('stop')} />
          <DirBtn label="▶" accent={color} disabled={isBusy} onStart={() => sendMove('right')} onEnd={() => sendMove('stop')} />
        </div>
        <GrabBtn accent={color} disabled={isBusy} onGrab={sendGrab} phase={phase} />
      </div>

      <div style={{
        textAlign: 'center', padding: '0 0 20px', flexShrink: 0,
        fontSize: 11, color: '#ccc', letterSpacing: 0.5,
      }}>
        MAINTIENS ◀ ▶ · APPUIE SUR GRAB POUR SAISIR
      </div>
    </div>
  )
}

function outerStyle(bg: string): React.CSSProperties {
  return {
    position: 'fixed', inset: 0, background: bg,
    display: 'flex', flexDirection: 'column',
    fontFamily: 'sans-serif', userSelect: 'none', overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
  }
}

// ---- Buttons ----

interface DirBtnProps {
  label: string
  accent: string
  disabled: boolean
  onStart: () => void
  onEnd: () => void
}

function DirBtn({ label, accent, disabled, onStart, onEnd }: DirBtnProps) {
  const [pressed, setPressed] = useState(false)
  const start = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault()
    if (disabled) return
    setPressed(true); onStart()
  }
  const end = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault()
    setPressed(false); onEnd()
  }
  return (
    <button
      style={{
        width: 100, height: 100, borderRadius: 20,
        background: pressed ? accent : '#fff',
        border: `2px solid ${pressed ? accent : '#e0dbd4'}`,
        color: pressed ? '#fff' : '#1a1a1a',
        fontSize: 32, fontWeight: 'bold',
        opacity: disabled ? 0.3 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        touchAction: 'none',
        boxShadow: pressed ? `0 4px 20px ${accent}55` : '0 2px 8px rgba(0,0,0,0.08)',
        transition: 'all 0.08s',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onTouchStart={start} onTouchEnd={end}
      onMouseDown={start} onMouseUp={end} onMouseLeave={end}
    >
      {label}
    </button>
  )
}

interface GrabBtnProps {
  accent: string
  disabled: boolean
  onGrab: () => void
  phase: Phase
}

function GrabBtn({ accent, disabled, onGrab, phase }: GrabBtnProps) {
  const [pressed, setPressed] = useState(false)
  const start = (e: React.TouchEvent | React.MouseEvent) => {
    e.preventDefault()
    if (disabled) return
    setPressed(true); onGrab()
    setTimeout(() => setPressed(false), 120)
  }
  const label = phase === 'idle' ? 'GRAB' : phase === 'descending' ? '⬇' : '⬆'
  return (
    <button
      style={{
        width: 160, height: 160, borderRadius: '50%',
        background: disabled ? '#f0ece6' : pressed ? darkenHex(accent, 20) : accent,
        color: disabled ? '#bbb' : '#fff',
        fontSize: disabled ? 28 : 20,
        fontWeight: 900, letterSpacing: 2,
        border: `3px solid ${disabled ? '#e0dbd4' : accent}`,
        opacity: disabled ? 0.5 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        touchAction: 'none',
        boxShadow: disabled ? 'none' : `0 8px 24px ${accent}55`,
        transition: 'all 0.08s',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onTouchStart={start} onMouseDown={start}
    >
      {label}
    </button>
  )
}

function darkenHex(hex: string, a: number) {
  const r = Math.max(0, parseInt(hex.slice(1, 3), 16) - a)
  const g = Math.max(0, parseInt(hex.slice(3, 5), 16) - a)
  const b = Math.max(0, parseInt(hex.slice(5, 7), 16) - a)
  return `rgb(${r},${g},${b})`
}
