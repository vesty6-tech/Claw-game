import { useEffect, useRef, useState, useCallback, type CSSProperties, type ReactNode, type PointerEvent } from 'react'
import { io, Socket } from 'socket.io-client'
import Signup, { type Auth } from './Signup'
import { vibrate, requestTap } from './haptics'

const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin
const TURN_DURATION = 25
const RING_R = 44
const RING_C = 2 * Math.PI * RING_R
const DEFAULT_ACCENT = '#b48cff'

const PLAYER_COLORS: Record<number, string> = { 1: '#e74c3c', 2: '#3498db', 3: '#2ecc71' }

type Phase = 'idle' | 'descending' | 'ascending'
type Screen = 'connecting' | 'waiting' | 'playing' | 'timeup'

const CSS = `
.ctl { position: fixed; inset: 0; overflow: hidden; background: #0c0814; color: #fff;
  font-family: 'Inter Tight', system-ui, sans-serif; user-select: none; -webkit-user-select: none;
  touch-action: none; -webkit-tap-highlight-color: transparent;
  display: flex; align-items: center; justify-content: center;
  padding: max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom)); }
.ctl * { box-sizing: border-box; }
.blob { position: absolute; border-radius: 50%; filter: blur(70px); opacity: .8; animation: drift 16s ease-in-out infinite alternate; }
@keyframes drift { to { transform: translate(40px, -50px) scale(1.2) } }

.shell { position: relative; width: min(430px, 100%); height: min(880px, 100%);
  border-radius: 36px 36px 96px 36px; padding: 20px 20px 26px;
  display: flex; flex-direction: column; gap: 16px;
  background: linear-gradient(155deg, rgba(255,255,255,.22), rgba(255,255,255,.06) 55%, rgba(255,255,255,.12));
  backdrop-filter: blur(28px) saturate(180%); -webkit-backdrop-filter: blur(28px) saturate(180%);
  border: 1px solid rgba(255,255,255,.38);
  box-shadow: 0 40px 90px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.55), inset 0 -1px 0 rgba(255,255,255,.12); }
.shell::before { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
  background: linear-gradient(118deg, transparent 28%, rgba(255,255,255,.13) 36%, transparent 44%, transparent 70%, rgba(255,255,255,.06) 76%, transparent 82%); }

.top { display: flex; align-items: center; justify-content: space-between; padding: 0 6px;
  font-size: 10px; letter-spacing: .28em; font-weight: 700; color: rgba(255,255,255,.55); }
.led { width: 8px; height: 8px; border-radius: 50%; margin-right: 8px; display: inline-block; vertical-align: middle; }

.screen { position: relative; flex: 1 1 auto; min-height: 220px; width: 100%;
  border-radius: 24px; padding: 16px; overflow: hidden;
  background: radial-gradient(120% 90% at 50% 0%, rgba(60,30,110,.55), rgba(8,5,16,.75));
  border: 1px solid rgba(255,255,255,.2);
  box-shadow: inset 0 2px 18px rgba(0,0,0,.65), 0 0 0 7px rgba(255,255,255,.05), 0 0 36px var(--glow);
  display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.screen::after { content: ''; position: absolute; inset: 0; pointer-events: none; border-radius: inherit;
  background: linear-gradient(160deg, rgba(255,255,255,.14), transparent 38%); }

.controls { flex: 0 0 auto; height: 190px; display: grid; grid-template-columns: 1fr 1fr; align-items: center; }
.pills { display: flex; justify-content: flex-start; gap: 18px; padding: 4px 0 10px 22px; }

.glass-btn { position: relative; border: 1px solid rgba(255,255,255,.4); color: #fff; font-family: inherit;
  background: linear-gradient(160deg, rgba(255,255,255,.28), rgba(255,255,255,.07));
  backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
  box-shadow: 0 10px 24px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.6), inset 0 -2px 6px rgba(0,0,0,.18);
  transition: transform .08s, box-shadow .12s, background .12s, opacity .2s; touch-action: none; cursor: pointer; }
.glass-btn.down { transform: scale(.93); }
.glass-btn:disabled { opacity: .35; cursor: default; }

.dpad { position: relative; width: 156px; height: 156px; justify-self: center; }
.dpad .bar { position: absolute; border-radius: 16px; pointer-events: none;
  background: linear-gradient(160deg, rgba(255,255,255,.24), rgba(255,255,255,.06));
  backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(255,255,255,.35);
  box-shadow: 0 12px 28px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.5); }
.dpad .arm { position: absolute; width: 52px; height: 52px; border: 0; background: transparent; color: rgba(255,255,255,.9);
  display: grid; place-items: center; border-radius: 14px; transition: background .1s, transform .08s; touch-action: none; }
.dpad .arm.down { background: var(--accent-soft); transform: scale(.94); }
.dpad .arm:disabled { color: rgba(255,255,255,.25); }
.dpad .hub { position: absolute; left: 52px; top: 52px; width: 52px; height: 52px; display: grid; place-items: center; pointer-events: none; }

.ab { position: relative; width: 170px; height: 156px; justify-self: center; }
.round { position: absolute; border-radius: 50%; display: grid; place-items: center; font-weight: 800; }
.label { position: absolute; font-size: 9px; letter-spacing: .22em; font-weight: 700; color: rgba(255,255,255,.6); white-space: nowrap; transform: translateX(-50%); }

.pill { width: 74px; height: 22px; border-radius: 999px; font-size: 8px; letter-spacing: .2em; font-weight: 800; transform: rotate(-24deg); }
.pill.down { transform: rotate(-24deg) scale(.93); }

.grille { position: absolute; right: 34px; bottom: 26px; display: flex; gap: 7px; transform: rotate(-28deg); pointer-events: none; }
.grille span { width: 5px; height: 46px; border-radius: 3px; background: rgba(0,0,0,.28); box-shadow: inset 0 1px 2px rgba(0,0,0,.5), 0 1px 0 rgba(255,255,255,.18); }

.num { font-variant-numeric: tabular-nums; }
@keyframes spin { to { transform: rotate(360deg) } }
@keyframes flash { 0% { opacity: 0; transform: scale(.9) } 20% { opacity: 1; transform: scale(1.04) } 100% { opacity: 1; transform: scale(1) } }
@keyframes pulse { 0%,100% { opacity: .45 } 50% { opacity: 1 } }

@media (max-width: 400px) and (orientation: portrait) { .dpad, .ab { transform: scale(.88); } }
@media (orientation: landscape) and (max-height: 560px) {
  .shell { width: min(900px, 100%); height: 100%; border-radius: 40px; flex-direction: row; align-items: center; padding: 16px 22px; gap: 10px; }
  .top, .pills, .grille { display: none; }
  .controls { display: contents; }
  .dpad { order: 1; flex: 0 0 auto; }
  .screen { order: 2; flex: 1 1 auto; height: 100%; min-height: 0; width: auto; }
  .ab { order: 3; flex: 0 0 auto; }
}
`

const STORE_KEY = 'claw.player'

function readAuth(): Auth | null {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null')
    return v && typeof v.token === 'string' && typeof v.firstName === 'string' ? v : null
  } catch { return null }
}
function writeAuth(a: Auth | null) {
  try {
    if (a) localStorage.setItem(STORE_KEY, JSON.stringify(a))
    else localStorage.removeItem(STORE_KEY)
  } catch { /* private mode: the player signs up again next visit */ }
}

// Sign-up comes first; the pad only connects once the server has issued a token.
export default function Controller() {
  const [auth, setAuth] = useState<Auth | null>(readAuth)
  if (!auth) return <Signup onDone={a => { writeAuth(a); setAuth(a) }} />
  return <Pad auth={auth} onSignOut={() => { writeAuth(null); setAuth(null) }} />
}

function Pad({ auth, onSignOut }: { auth: Auth; onSignOut: () => void }) {
  const signOutRef = useRef(onSignOut)
  signOutRef.current = onSignOut
  const socketRef = useRef<Socket | null>(null)
  const slotRef = useRef<number | null>(null)

  const [screen, setScreen] = useState<Screen>('connecting')
  const [slot, setSlot] = useState<number | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [score, setScore] = useState(0)
  const [timeLeft, setTimeLeft] = useState(TURN_DURATION)
  const [queuePosition, setQueuePosition] = useState(1)
  const [queueTotal, setQueueTotal] = useState(1)
  const [winColor, setWinColor] = useState<string | null>(null)
  const [help, setHelp] = useState(false)
  const [haptics, setHaptics] = useState(true)
  const hapticsRef = useRef(true)
  hapticsRef.current = haptics

  // `fromTouch` marks feedback for a press; only those can reach the iPhone haptic.
  const buzz = useCallback((pattern: number | number[], fromTouch = false) => {
    if (!hapticsRef.current) return
    vibrate(pattern)
    if (fromTouch) requestTap()
  }, [])

  useEffect(() => {
    const socket = io(SOCKET_URL, { transports: ['websocket', 'polling'], query: { type: 'controller', token: auth.token } })
    socketRef.current = socket

    socket.on('auth_required', () => signOutRef.current())
    socket.on('disconnect', () => { setScreen('connecting'); setSlot(null); slotRef.current = null })
    socket.on('assigned', ({ slot: s }: { slot: number; color: string }) => {
      setSlot(s); slotRef.current = s
      setPhase('idle'); setTimeLeft(TURN_DURATION); setScreen('playing')
      buzz([40, 40, 40])
    })
    socket.on('queue_position', ({ position, total }: { position: number; total: number }) => {
      setQueuePosition(position); setQueueTotal(total); setScreen('waiting')
    })
    socket.on('time_up', () => { setScreen('timeup'); setSlot(null); slotRef.current = null; buzz(200) })
    socket.on('state', (s: { players: Array<{ slot: number; phase: Phase; score: number; timeLeft: number }> }) => {
      const me = s.players.find(p => p.slot === slotRef.current)
      if (!me) return
      setPhase(me.phase); setScore(me.score); setTimeLeft(me.timeLeft)
    })
    socket.on('win', (ev: { prize: { color: string }; slot: number }) => {
      if (ev.slot !== slotRef.current) return
      setWinColor(ev.prize?.color || '#ccc')
      buzz([150, 80, 150])
      setTimeout(() => setWinColor(null), 2400)
    })
    return () => { socket.disconnect() }
  }, [buzz, auth.token])

  const sendMove = useCallback((dir: 'left' | 'right' | 'stop') => {
    socketRef.current?.emit('move', { dir })
    if (dir !== 'stop') buzz(20, true)
  }, [buzz])

  const sendGrab = useCallback(() => {
    socketRef.current?.emit('grab')
    buzz(60, true)
  }, [buzz])

  const sendRequeue = useCallback(() => {
    socketRef.current?.emit('requeue')
    setScreen('waiting'); setQueuePosition(0)
    buzz(40, true)
  }, [buzz])

  const accent = slot ? PLAYER_COLORS[slot] : DEFAULT_ACCENT
  const playing = screen === 'playing'
  const busy = phase !== 'idle'
  const canMove = playing && !busy
  const onA = screen === 'timeup' ? sendRequeue : sendGrab
  const aEnabled = (playing && !busy) || screen === 'timeup'
  const urgency = timeLeft > 10 ? '#3ddc84' : timeLeft > 5 ? '#ffb238' : '#ff4d4d'

  const vars = {
    '--glow': `${accent}55`,
    '--accent-soft': `${accent}66`,
  } as CSSProperties

  return (
    <div className="ctl" style={vars}>
      <style>{CSS}</style>
      <div className="blob" style={{ width: 340, height: 340, left: -110, top: -60, background: '#7b3fe4' }} />
      <div className="blob" style={{ width: 300, height: 300, right: -120, top: '30%', background: '#e04fc8', animationDelay: '-5s' }} />
      <div className="blob" style={{ width: 360, height: 260, left: '10%', bottom: -120, background: '#2fb6ff', opacity: 0.55, animationDelay: '-9s' }} />

      <div className="shell">
        <div className="top">
          <span><span className="led" style={{ background: accent, boxShadow: `0 0 10px ${accent}` }} />CLAW</span>
          <span>{auth.firstName.toUpperCase()}</span>
        </div>

        <div className="screen">
          <ScreenContent
            screen={screen} phase={phase} score={score} timeLeft={timeLeft} urgency={urgency}
            accent={accent} name={auth.firstName} queuePosition={queuePosition} queueTotal={queueTotal}
            help={help} winColor={winColor}
          />
        </div>

        <div className="controls">
          <div className="dpad">
            <div className="bar" style={{ left: 0, top: 52, width: 156, height: 52 }} />
            <div className="bar" style={{ left: 52, top: 0, width: 52, height: 156 }} />
            <button className="arm" disabled style={{ left: 52, top: 0 }} aria-label="Haut"><Arrow dir="up" /></button>
            <button className="arm" disabled style={{ left: 52, top: 104 }} aria-label="Bas"><Arrow dir="down" /></button>
            <HoldButton className="arm" style={{ left: 0, top: 52 }} disabled={!canMove} label="Gauche"
              onDown={() => sendMove('left')} onUp={() => sendMove('stop')}><Arrow dir="left" /></HoldButton>
            <HoldButton className="arm" style={{ left: 104, top: 52 }} disabled={!canMove} label="Droite"
              onDown={() => sendMove('right')} onUp={() => sendMove('stop')}><Arrow dir="right" /></HoldButton>
            <div className="hub">
              <div style={{ width: 20, height: 20, borderRadius: '50%', background: 'rgba(0,0,0,.18)', boxShadow: 'inset 0 2px 4px rgba(0,0,0,.4)' }} />
            </div>
          </div>

          <div className="ab">
            <HoldButton
              className="glass-btn round" label="B — aide" onDown={() => { buzz(15, true); setHelp(h => !h) }}
              style={{ left: 6, top: 66, width: 66, height: 66, fontSize: 22 }}
            >B</HoldButton>
            <span className="label" style={{ left: 39, top: 140 }}>AIDE</span>
            <HoldButton
              className="glass-btn round" label="A — attraper" disabled={!aEnabled} onDown={onA}
              style={{
                right: 4, top: 6, width: 92, height: 92, fontSize: 30,
                background: `radial-gradient(circle at 34% 28%, rgba(255,255,255,.75), ${accent}cc 46%, ${accent}66 100%)`,
                boxShadow: aEnabled
                  ? `0 0 34px ${accent}aa, 0 14px 28px rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.7), inset 0 -4px 10px rgba(0,0,0,.25)`
                  : undefined,
              }}
            >A</HoldButton>
            <span className="label" style={{ right: -6, top: 104, transform: 'none' }}>
              {screen === 'timeup' ? 'REJOUER' : 'ATTRAPER'}
            </span>
          </div>
        </div>

        <div className="pills">
          <HoldButton className="glass-btn pill" label="Vibration" onDown={() => { if (!haptics) { vibrate(30); requestTap() } setHaptics(h => !h) }}>
            {haptics ? 'VIBRA ON' : 'VIBRA OFF'}
          </HoldButton>
          <HoldButton className="glass-btn pill" label="Rejouer" disabled={screen !== 'timeup'} onDown={sendRequeue}>
            REJOUER
          </HoldButton>
        </div>

        <div className="grille">{Array.from({ length: 6 }, (_, i) => <span key={i} />)}</div>
      </div>
    </div>
  )
}

interface ScreenProps {
  screen: Screen; phase: Phase; score: number; timeLeft: number; urgency: string
  accent: string; name: string; queuePosition: number; queueTotal: number
  help: boolean; winColor: string | null
}

function ScreenContent(p: ScreenProps) {
  const small: CSSProperties = { fontSize: 10, letterSpacing: '.26em', fontWeight: 700, color: 'rgba(255,255,255,.6)' }

  if (p.winColor) {
    return (
      <div style={{ animation: 'flash .5s ease-out' }}>
        <div style={{
          width: 86, height: 86, borderRadius: '50%', margin: '0 auto 14px',
          background: `radial-gradient(circle at 32% 28%, #fff 0%, ${p.winColor} 45%, rgba(0,0,0,.35) 120%)`,
          boxShadow: `0 0 40px ${p.winColor}`,
        }} />
        <div style={{ fontSize: 34, fontWeight: 900, letterSpacing: '-.02em' }}>GAGNÉ !</div>
        <div style={{ ...small, marginTop: 6 }}>BALLE ATTRAPÉE</div>
      </div>
    )
  }

  if (p.help) {
    return (
      <div style={{ display: 'grid', gap: 12, fontSize: 14, fontWeight: 600 }}>
        <div style={small}>COMMENT JOUER</div>
        <div>◀ ▶ &nbsp;déplacer la pince</div>
        <div>A &nbsp;descendre et attraper</div>
        <div style={{ color: 'rgba(255,255,255,.65)', fontWeight: 500 }}>{TURN_DURATION} s par tour · 3 joueurs max</div>
        <div style={{ ...small, marginTop: 4 }}>B POUR FERMER</div>
      </div>
    )
  }

  if (p.screen === 'connecting') {
    return (
      <>
        <div style={{
          width: 54, height: 54, borderRadius: '50%', border: '3px solid rgba(255,255,255,.15)',
          borderTopColor: p.accent, animation: 'spin 0.9s linear infinite', marginBottom: 16,
        }} />
        <div style={small}>CONNEXION</div>
      </>
    )
  }

  if (p.screen === 'waiting') {
    return (
      <>
        <div style={small}>FILE D'ATTENTE</div>
        <div className="num" style={{ fontSize: 92, fontWeight: 800, lineHeight: 1, margin: '10px 0 6px', letterSpacing: '-.04em' }}>
          {p.queuePosition || '…'}
        </div>
        <div style={{ fontSize: 14, color: 'rgba(255,255,255,.75)' }}>
          {p.queuePosition <= 1 ? 'Tu es le prochain' : `sur ${p.queueTotal} en attente`}
        </div>
        <div style={{ ...small, marginTop: 14, animation: 'pulse 2s ease-in-out infinite' }}>ON T'APPELLE BIENTÔT</div>
      </>
    )
  }

  if (p.screen === 'timeup') {
    return (
      <>
        <div style={{ ...small, color: '#ff8a8a' }}>FIN DU TOUR</div>
        <div style={{ fontSize: 32, fontWeight: 900, margin: '10px 0', letterSpacing: '-.02em' }}>Temps écoulé</div>
        <div style={{ fontSize: 14, color: 'rgba(255,255,255,.75)' }}>Appuie sur A pour rejouer</div>
      </>
    )
  }

  const frac = Math.max(0, Math.min(1, p.timeLeft / TURN_DURATION))
  const status = p.phase === 'idle' ? 'PRÊT' : p.phase === 'descending' ? 'DESCENTE' : 'REMONTÉE'
  return (
    <>
      <div style={{ position: 'absolute', top: 14, left: 16, right: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, fontWeight: 700 }}>
          <span style={{ width: 9, height: 9, borderRadius: '50%', background: p.accent, boxShadow: `0 0 10px ${p.accent}` }} />
          {p.name}
        </span>
        <span className="num" style={{ fontSize: 12, fontWeight: 700, background: 'rgba(255,255,255,.14)', borderRadius: 999, padding: '3px 10px' }}>
          {p.score} pt{p.score > 1 ? 's' : ''}
        </span>
      </div>
      <div style={{ position: 'relative', width: '58%', maxWidth: 170, aspectRatio: '1' }}>
        <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
          <circle cx="50" cy="50" r={RING_R} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="5" />
          {[{ w: 11, o: 0.22 }, { w: 5, o: 1 }].map(({ w, o }) => (
            <circle key={w} cx="50" cy="50" r={RING_R} fill="none" stroke={p.urgency} strokeWidth={w} strokeLinecap="round"
              strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - frac)} opacity={o}
              style={{ transition: 'stroke-dashoffset 1s linear, stroke .4s' }} />
          ))}
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
          <div>
            <div className="num" style={{ fontSize: 48, fontWeight: 800, lineHeight: 1, letterSpacing: '-.03em', color: p.timeLeft <= 5 ? p.urgency : '#fff' }}>
              {p.timeLeft}
            </div>
            <div style={{ ...small, fontSize: 8, marginTop: 4 }}>SECONDES</div>
          </div>
        </div>
      </div>
      <div style={{
        position: 'absolute', bottom: 14, fontSize: 10, letterSpacing: '.24em', fontWeight: 800,
        padding: '5px 14px', borderRadius: 999,
        background: p.phase === 'idle' ? 'rgba(255,255,255,.12)' : p.accent,
        boxShadow: p.phase === 'idle' ? 'none' : `0 0 16px ${p.accent}`,
      }}>
        {status}
      </div>
    </>
  )
}

function Arrow({ dir }: { dir: 'up' | 'down' | 'left' | 'right' }) {
  const rot = { up: -90, down: 90, left: 180, right: 0 }[dir]
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" style={{ transform: `rotate(${rot}deg)` }}>
      <path d="M5 3 L14 9 L5 15 Z" fill="currentColor" strokeLinejoin="round" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

interface HoldButtonProps {
  className: string
  style?: CSSProperties
  disabled?: boolean
  label: string
  onDown: () => void
  onUp?: () => void
  children: ReactNode
}

// Pointer events with capture, so a finger sliding off the button still releases it
// and two thumbs can press at once.
function HoldButton({ className, style, disabled, label, onDown, onUp, children }: HoldButtonProps) {
  const [down, setDown] = useState(false)
  // A disabled button gets no pointerup, so release it ourselves.
  useEffect(() => {
    if (disabled && down) { setDown(false); onUp?.() }
  }, [disabled, down, onUp])
  const release = (e: PointerEvent<HTMLButtonElement>) => {
    if (!down) return
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    setDown(false)
    onUp?.()
  }
  return (
    <button
      className={`${className}${down ? ' down' : ''}`}
      style={style}
      disabled={disabled}
      aria-label={label}
      onPointerDown={e => {
        if (disabled) return
        e.preventDefault()
        e.currentTarget.setPointerCapture?.(e.pointerId)
        setDown(true)
        onDown()
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={e => e.preventDefault()}
    >
      {children}
    </button>
  )
}
