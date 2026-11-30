import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { io, type Socket } from 'socket.io-client'
import { SponsorPlate } from '../Signup'
import { vibrate, requestTap } from '../haptics'
import type { CampaignInfo } from '../campaign'
import type { PadProps } from '../Controller'
import {
  ConnectingCard, DEFAULT_ACCENT, GainsCard, GiftCard, JEWEL_NAMES, LimitCard, MissCard, PAD_CSS,
  PLAYER_COLORS, RING_C, RING_R, SOCKET_URL, TimeUpCard, WaitingCard, readWins, winsKey,
  writeJson, type Gift, type LimitReason, type Result, type WonGift,
} from '../padShared'
import type { SliceConfig, SliceHit, SliceState } from './protocol'

type Screen = 'connecting' | 'waiting' | 'playing' | 'timeup' | 'limit'
type Mode = 'gyro' | 'touch'
type Orientation = { alpha: number; beta: number }
type PermissionOrientation = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> }

const CSS = PAD_CSS + `
.slice-shell { gap: 14px; }
.slice-screen { flex: 0 1 280px; min-height: 210px; }
.slice-tools { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 4px; }
.slice-mode { display: flex; gap: 4px; padding: 4px; border: 1px solid rgba(176,141,87,.45); border-radius: 999px; background: #F3EDE2; }
.slice-mode button { border: 0; border-radius: 999px; background: transparent; padding: 9px 12px; color: var(--gold-ink);
  font: 600 10px/1 var(--font-ui); letter-spacing: .13em; text-transform: uppercase; cursor: pointer; }
.slice-mode button.active { background: #FFFEFB; color: var(--ink); box-shadow: 0 2px 7px rgba(60,45,25,.13); }
.slice-mode button:focus-visible, .slice-action:focus-visible, .slice-surface:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
.slice-action { border: 1px solid rgba(176,141,87,.6); border-radius: 999px; background: #FFFEFB; padding: 10px 13px;
  color: var(--ink); font: 600 10px/1 var(--font-ui); letter-spacing: .09em; cursor: pointer; }
.slice-action:disabled { opacity: .45; cursor: default; }
.slice-surface { position: relative; flex: 1 1 260px; min-height: 175px; width: 100%; overflow: hidden; border-radius: 20px;
  border: 1px solid rgba(176,141,87,.7); touch-action: none; cursor: crosshair;
  background: radial-gradient(circle at 50% 45%, #FFFEFB, #F4EEE4 78%, #EDE3D2); box-shadow: inset 0 2px 12px rgba(60,45,25,.08); }
.slice-surface::before { content: ''; position: absolute; inset: 9px; border: 1px solid rgba(176,141,87,.28); border-radius: 13px; pointer-events: none; }
.slice-axis-x, .slice-axis-y { position: absolute; background: rgba(176,141,87,.24); pointer-events: none; }
.slice-axis-x { left: 0; right: 0; top: 50%; height: 1px; }
.slice-axis-y { top: 0; bottom: 0; left: 50%; width: 1px; }
.slice-target { position: absolute; width: 28px; height: 28px; border-radius: 50%; border: 2px solid var(--accent);
  transform: translate(-50%,-50%); background: rgba(255,255,255,.62); box-shadow: 0 0 0 6px rgba(176,141,87,.1), 0 3px 12px rgba(60,45,25,.18);
  pointer-events: none; transition: left 30ms linear, top 30ms linear; }
.slice-target::before, .slice-target::after { content: ''; position: absolute; background: var(--accent); }
.slice-target::before { width: 8px; height: 1px; left: 8px; top: 11px; }
.slice-target::after { width: 1px; height: 8px; left: 11px; top: 8px; }
.slice-instruction { position: absolute; left: 14px; right: 14px; bottom: 17px; text-align: center; pointer-events: none;
  color: var(--gold-ink); font: 600 11px/1.35 var(--font-ui); letter-spacing: .06em; }
.slice-footer { display: flex; justify-content: space-between; gap: 8px; padding: 0 4px 2px; }
.slice-footer .pill { padding: 0 13px; height: 42px; letter-spacing: .1em; font-size: 10px; }
@media (max-height: 650px) and (orientation: portrait) {
  .slice-shell { gap: 10px; padding: 16px; }
  .slice-screen { flex-basis: 215px; min-height: 190px; }
  .slice-surface { min-height: 135px; }
  .slice-footer .pill { height: 36px; }
}
@media (orientation: landscape) and (max-height: 560px) {
  .slice-shell { display: grid; grid-template-columns: minmax(170px,1fr) minmax(180px,1.5fr); grid-template-rows: auto 1fr auto; }
  .slice-shell .top { display: flex; grid-column: 1 / -1; }
  .slice-screen { grid-column: 1; grid-row: 2 / 4; min-height: 0; height: 100%; width: 100%; }
  .slice-tools { grid-column: 2; grid-row: 2; }
  .slice-surface { grid-column: 2; grid-row: 3; min-height: 100px; height: 100%; }
  .slice-footer { grid-column: 1 / -1; display: none; }
}
`

const clamp = (n: number) => Math.min(1, Math.max(0, n))
// Alpha wraps at 360°; a short movement across north must not jump the blade.
const angleDelta = (value: number, neutral: number) => ((value - neutral + 540) % 360) - 180
const motionAvailable = () => typeof window !== 'undefined' && 'DeviceOrientationEvent' in window

export default function SlicePad({ auth, campaign, onSignOut, onCampaign }: PadProps) {
  const slug = campaign.slug
  const onSignOutRef = useRef(onSignOut)
  const onCampaignRef = useRef(onCampaign)
  onSignOutRef.current = onSignOut
  onCampaignRef.current = onCampaign
  const socketRef = useRef<Socket | null>(null)
  const slotRef = useRef<number | null>(null)
  const playingRef = useRef(false)
  const touchingRef = useRef(false)
  const lastTouchSent = useRef(0)
  const motionAttempt = useRef(0)
  const pointRef = useRef({ x: .5, y: .5 })
  const latestOrientation = useRef<Orientation | null>(null)
  const neutral = useRef<Orientation | null>(null)
  const smooth = useRef({ x: .5, y: .5 })
  const [screen, setScreen] = useState<Screen>('connecting')
  const [slot, setSlot] = useState<number | null>(null)
  const [score, setScore] = useState(0)
  const [combo, setCombo] = useState(0)
  const [timeLeft, setTimeLeft] = useState(40)
  const [roundSeconds, setRoundSeconds] = useState(40)
  const roundSecondsRef = useRef(40)
  const [queuePosition, setQueuePosition] = useState(1)
  const [queueTotal, setQueueTotal] = useState(1)
  const [result, setResult] = useState<Result | null>(null)
  const [limit, setLimit] = useState<LimitReason>('daily')
  const [wins, setWins] = useState<WonGift[]>(() => readWins(slug))
  const [showGains, setShowGains] = useState(false)
  const [mode, setMode] = useState<Mode>(() => motionAvailable() ? 'gyro' : 'touch')
  const [motionReady, setMotionReady] = useState(false)
  const [calibrated, setCalibrated] = useState(false)
  const [point, setPoint] = useState({ x: .5, y: .5 })
  const [motionNotice, setMotionNotice] = useState('')
  const [haptics, setHaptics] = useState(true)
  const hapticsRef = useRef(true)
  hapticsRef.current = haptics

  const buzz = useCallback((pattern: number | number[], fromTouch = false) => {
    if (!hapticsRef.current) return
    vibrate(pattern)
    if (fromTouch) requestTap()
  }, [])

  useEffect(() => {
    const socket = io(SOCKET_URL, { transports: ['websocket', 'polling'], query: { type: 'controller', campaign: slug, token: auth.token } })
    socketRef.current = socket
    let resultTimer: ReturnType<typeof setTimeout> | undefined
    fetch(`/api/campaigns/${encodeURIComponent(slug)}/me/wins`, { headers: { 'X-Player-Token': auth.token } })
      .then(r => r.ok ? r.json() : null)
      .then((d: { wins: { prizeName: string; claimCode: string; redeemedAt: string | null }[] } | null) => {
        if (!d) return
        setWins(list => {
          const server = d.wins.map(w => ({ name: w.prizeName, claimCode: w.claimCode, redeemedAt: w.redeemedAt }))
          const next = [...server, ...list.filter(w => !server.some(x => x.claimCode === w.claimCode))]
          writeJson(winsKey(slug), next)
          return next
        })
      }).catch(() => { /* local list remains visible offline */ })
    socket.on('auth_required', () => onSignOutRef.current())
    socket.on('disconnect', () => {
      playingRef.current = false; touchingRef.current = false; slotRef.current = null; setSlot(null)
      setScreen(current => current === 'limit' ? current : 'connecting')
    })
    socket.on('slice_config', (c: SliceConfig) => {
      if (Number.isFinite(c.roundSeconds) && c.roundSeconds > 0) {
        roundSecondsRef.current = c.roundSeconds
        setRoundSeconds(c.roundSeconds)
      }
    })
    socket.on('assigned', ({ slot: next }: { slot: number; color: string }) => {
      slotRef.current = next; playingRef.current = true; setSlot(next)
      setScore(0); setCombo(0); setTimeLeft(roundSecondsRef.current); setScreen('playing'); setResult(null)
      buzz([40, 40, 40])
    })
    socket.on('queue_position', ({ position, total }: { position: number; total: number }) => {
      playingRef.current = false; setQueuePosition(position); setQueueTotal(total); setScreen('waiting')
    })
    socket.on('time_up', () => {
      playingRef.current = false; touchingRef.current = false; slotRef.current = null; setSlot(null); setScreen('timeup'); buzz(200)
    })
    socket.on('state', (state: SliceState) => {
      const me = state.players.find(p => p.slot === slotRef.current)
      if (me) { setScore(me.score); setCombo(me.combo ?? 0); setTimeLeft(me.timeLeft) }
    })
    socket.on('slice_hit', (hit: SliceHit) => { if (hit.slot === slotRef.current) buzz(hit.kind === 'joyau' ? [50, 35, 80] : 35) })
    socket.on('campaign', (c: CampaignInfo) => {
      if (c.gameType && c.gameType !== 'slice') { window.location.reload(); return }
      if (c.state !== 'live') onCampaignRef.current(c.state)
    })
    socket.on('limit_reached', (m: { reason?: LimitReason } | undefined) => {
      playingRef.current = false; touchingRef.current = false; slotRef.current = null; setSlot(null)
      setLimit(m?.reason ?? 'daily'); setScreen('limit')
    })
    socket.on('result', (r: { gift: Gift | null; claimCode: string | null }) => {
      const next: Result = { gift: r.gift, claimCode: r.claimCode, color: '#B08D57' }
      setResult(cur => (!r.gift && cur?.gift ? cur : next))
      if (r.gift && r.claimCode) {
        buzz([150, 80, 150, 80, 260])
        const won = { name: r.gift.name, claimCode: r.claimCode }
        setWins(list => {
          const next = [...list.filter(w => w.claimCode !== won.claimCode), won]
          writeJson(winsKey(slug), next)
          return next
        })
      } else buzz(90)
      clearTimeout(resultTimer)
      if (!r.gift) resultTimer = setTimeout(() => setResult(cur => cur?.gift ? cur : null), 2400)
    })
    return () => { clearTimeout(resultTimer); socket.disconnect(); socketRef.current = null }
  }, [auth.token, buzz, slug])

  // A gyro stream is enabled only by a gesture. A silent sensor (common in in-app browsers)
  // falls back to the finger pad after a short wait.
  useEffect(() => {
    if (!motionReady) return
    const receive = (e: DeviceOrientationEvent) => {
      if (e.alpha === null || e.beta === null) return
      latestOrientation.current = { alpha: e.alpha, beta: e.beta }
    }
    window.addEventListener('deviceorientation', receive)
    return () => window.removeEventListener('deviceorientation', receive)
  }, [motionReady])

  useEffect(() => {
    if (mode !== 'gyro' || !calibrated) return
    const timer = setInterval(() => {
      const current = latestOrientation.current, zero = neutral.current
      if (!current || !zero || !playingRef.current) return
      const target = {
        // Alpha increases on a left turn, while stage x increases to the right.
        x: clamp(.5 - angleDelta(current.alpha, zero.alpha) / 50),
        y: clamp(.5 + (current.beta - zero.beta) / 30),
      }
      smooth.current = {
        x: smooth.current.x + (target.x - smooth.current.x) * .42,
        y: smooth.current.y + (target.y - smooth.current.y) * .42,
      }
      pointRef.current = smooth.current
      setPoint(smooth.current)
      socketRef.current?.emit('aim', smooth.current)
    }, 30)
    return () => clearInterval(timer)
  }, [mode, calibrated])

  useEffect(() => {
    if (mode !== 'touch') return
    const timer = setInterval(() => {
      const now = performance.now()
      if (touchingRef.current && playingRef.current && now - lastTouchSent.current >= 26) {
        lastTouchSent.current = now
        socketRef.current?.emit('aim', pointRef.current)
      }
    }, 30)
    return () => clearInterval(timer)
  }, [mode])

  const enableMotion = async () => {
    const attempt = ++motionAttempt.current
    if (!motionAvailable()) { setMode('touch'); setMotionNotice('Capteur indisponible : joue avec le doigt.'); return }
    try {
      const Sensor = window.DeviceOrientationEvent as PermissionOrientation
      // iOS must see requestPermission directly inside this button's click handler.
      if (typeof Sensor.requestPermission === 'function' && await Sensor.requestPermission() !== 'granted') {
        setMode('touch'); setMotionNotice('Accès au mouvement refusé : joue avec le doigt.'); return
      }
      if (attempt !== motionAttempt.current) return
      const sample = await new Promise<Orientation | null>(resolve => {
        const read = (e: DeviceOrientationEvent) => {
          if (e.alpha === null || e.beta === null) return
          clearTimeout(timer)
          window.removeEventListener('deviceorientation', read)
          resolve({ alpha: e.alpha, beta: e.beta })
        }
        const timer = setTimeout(() => { window.removeEventListener('deviceorientation', read); resolve(null) }, 1800)
        window.addEventListener('deviceorientation', read)
      })
      if (attempt !== motionAttempt.current) return
      if (!sample) { setMode('touch'); setMotionNotice('Capteur indisponible : joue avec le doigt.'); return }
      latestOrientation.current = sample
      setMotionReady(true)
      setMotionNotice('Pointez le centre de l’écran et touchez pour calibrer.')
    } catch {
      if (attempt !== motionAttempt.current) return
      setMode('touch'); setMotionReady(false); setMotionNotice('Accès au mouvement refusé : joue avec le doigt.')
    }
  }

  const calibrate = () => {
    const sample = latestOrientation.current
    if (!sample) { setMotionNotice('Bouge légèrement le téléphone, puis réessaie.'); return }
    neutral.current = sample
    smooth.current = { x: .5, y: .5 }; pointRef.current = smooth.current; setPoint(smooth.current)
    setCalibrated(true); setMotionNotice('Sabre prêt. Oriente le téléphone pour viser et trancher.')
    buzz(30, true)
  }

  const touchPoint = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const next = { x: clamp((e.clientX - rect.left) / rect.width), y: clamp(1 - (e.clientY - rect.top) / rect.height) }
    pointRef.current = next; setPoint(next)
  }
  const sendTouch = (force = false) => {
    const now = performance.now()
    if (!playingRef.current || (!force && now - lastTouchSent.current < 26)) return
    lastTouchSent.current = now
    socketRef.current?.emit('aim', pointRef.current)
  }
  const requeue = () => {
    setResult(null); setScreen('waiting'); setQueuePosition(0)
    socketRef.current?.emit('requeue'); buzz(40, true)
  }

  const accent = slot ? PLAYER_COLORS[slot] : DEFAULT_ACCENT
  const vars = { '--accent': accent } as CSSProperties
  const frac = clamp(timeLeft / roundSeconds)
  const urgency = timeLeft > 10 ? '#B08D57' : timeLeft > 5 ? '#9A6A2E' : '#A8343A'

  return (
    <div className="ctl" style={vars}>
      <style>{CSS}</style>
      <div className="shell slice-shell">
        <div className="top">
          <span className="who"><span className="gem" aria-hidden="true" /><b>{auth.firstName}</b></span>
          <SponsorPlate client={campaign.clientName} height={26} padX={9} padY={6} />
        </div>
        <div className="screen slice-screen" aria-live="polite">
          {result?.gift ? <GiftCard result={result} onDismiss={() => { setResult(null); buzz(15, true) }} />
            : result ? <MissCard color={result.color} />
              : showGains ? <GainsCard wins={wins} footer={<>Touchez « Mes gains » pour revenir au jeu.</>} />
                : screen === 'limit' ? <LimitCard limit={limit} wins={wins} hint="voir Mes gains" />
                  : screen === 'connecting' ? <ConnectingCard />
                    : screen === 'waiting' ? <WaitingCard position={queuePosition} total={queueTotal} />
                      : screen === 'timeup' ? <TimeUpCard wins={wins} sub="Appuie sur Rejouer pour revenir dans la file" hint="voir Mes gains" />
                        : <>
                          <div style={{ position: 'absolute', top: 15, left: 16, right: 16, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                            <span className="k"><span className="gem" aria-hidden="true" style={{ display: 'inline-block', marginRight: 8 }} />{JEWEL_NAMES[slot ?? 0]}</span>
                            <span className="chip num">{score} pt{score > 1 ? 's' : ''} · combo {combo}</span>
                          </div>
                          <div style={{ position: 'relative', width: 150, height: 150 }}>
                            <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }} aria-hidden="true">
                              <circle cx="50" cy="50" r={RING_R} fill="none" stroke="rgba(28,26,23,.12)" strokeWidth="1.5" />
                              <circle cx="50" cy="50" r={RING_R} fill="none" stroke={urgency} strokeWidth="2.6" strokeLinecap="round"
                                strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - frac)} style={{ transition: 'stroke-dashoffset .3s linear' }} />
                            </svg>
                            <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
                              <div><div className="serif num" style={{ fontSize: 57, lineHeight: 1 }}>{timeLeft}</div><div className="k">Secondes</div></div>
                            </div>
                          </div>
                          <div className="status live">Éclats</div>
                        </>}
        </div>
        <div className="slice-tools">
          <div className="slice-mode" aria-label="Mode de contrôle">
            {motionAvailable() && <button type="button" className={mode === 'gyro' ? 'active' : ''} onClick={() => { ++motionAttempt.current; setMode('gyro'); setMotionNotice(''); touchingRef.current = false }}>Sabre</button>}
            <button type="button" className={mode === 'touch' ? 'active' : ''} onClick={() => { ++motionAttempt.current; setMode('touch') }}>Doigt</button>
          </div>
          {mode === 'gyro' && (!motionReady
            ? <button type="button" className="slice-action" onClick={enableMotion}>Activer le sabre</button>
            : <button type="button" className="slice-action" onClick={calibrate}>{calibrated ? 'Recalibrer' : 'Touchez pour calibrer'}</button>)}
        </div>
        <div className="slice-surface" role="application" tabIndex={mode === 'touch' ? 0 : -1}
          aria-label={mode === 'touch' ? 'Surface de contrôle tactile' : 'Position du sabre'}
          onPointerDown={e => {
            if (mode !== 'touch' || screen !== 'playing') return
            e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); touchingRef.current = true
            touchPoint(e); sendTouch(true)
          }}
          onPointerMove={e => { if (mode === 'touch' && touchingRef.current) { e.preventDefault(); touchPoint(e); sendTouch() } }}
          onPointerUp={e => { if (touchingRef.current) { touchPoint(e); sendTouch(); touchingRef.current = false; e.currentTarget.releasePointerCapture?.(e.pointerId) } }}
          onPointerCancel={() => { touchingRef.current = false }}>
          <span className="slice-axis-x" /><span className="slice-axis-y" />
          <span className="slice-target" style={{ left: `${point.x * 100}%`, top: `${(1 - point.y) * 100}%` }} />
          <span className="slice-instruction">{mode === 'touch' ? 'Glisse le doigt pour trancher les sphères' : motionNotice || (!motionReady ? 'Touchez Activer le sabre pour commencer' : calibrated ? 'Oriente le téléphone pour trancher' : 'Pointez le centre de l’écran et touchez pour calibrer')}</span>
        </div>
        <div className="slice-footer">
          <button className="btn pill" type="button" onClick={() => setShowGains(v => !v)}>{showGains ? 'Retour' : 'Mes gains'}</button>
          <button className="btn pill" type="button" onClick={() => { setHaptics(v => !v); if (!haptics) { vibrate(30); requestTap() } }}>{haptics ? 'Vibra on' : 'Vibra off'}</button>
          <button className="btn pill" type="button" disabled={screen !== 'timeup'} onClick={requeue}>Rejouer</button>
        </div>
      </div>
    </div>
  )
}
