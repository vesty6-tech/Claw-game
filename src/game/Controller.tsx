import { useEffect, useRef, useState, useCallback, type CSSProperties } from 'react'
import { io, Socket } from 'socket.io-client'
import Signup, { type Auth, SponsorPlate, StateCard } from './Signup'
import { vibrate, requestTap } from './haptics'
import { slugFromPath, useCampaign, type CampaignInfo, type CampaignState, type PublicCampaign } from './campaign'
import {
  ConnectingCard, DEFAULT_ACCENT, GainsCard, GiftCard, HoldButton, JEWEL_NAMES, LEGACY_KEY, LimitCard, MissCard, PAD_CSS,
  PLAYER_COLORS, RING_C, RING_R, SOCKET_URL, TURN_DURATION, TimeUpCard, WaitingCard, authKey, readAuth, readWins, winsKey,
  writeJson, type Gift, type LimitReason, type Result, type WonGift,
} from './padShared'
import SlicePad from './slice/SlicePad'

type Phase = 'idle' | 'descending' | 'ascending'
type Screen = 'connecting' | 'waiting' | 'playing' | 'timeup' | 'limit'

// /play/<slug> (or the legacy /controller): campaign first, then sign-up, then the pad.
export default function Controller() {
  const { load, reload, setState } = useCampaign(slugFromPath('play'))
  const campaign = load.status === 'ok' ? load.campaign : null
  const slug = campaign?.slug ?? null
  const [authBySlug, setAuthBySlug] = useState<Record<string, Auth | null>>({})

  if (load.status === 'loading') return <StateCard kind="loading" />
  if (load.status === 'error') return <StateCard kind="error" retry={reload} />
  if (!campaign || !slug) return <StateCard kind="missing" />
  // At the opening time the countdown reloads the campaign, which then shows the sign-up.
  // A phone clock a little ahead of the server's would ask too early: ask again shortly after.
  const onOpen = () => { reload(); setTimeout(reload, 2000); setTimeout(reload, 6000) }
  if (campaign.state !== 'live') return <StateCard kind="closed" campaign={campaign} onOpen={onOpen} />

  const auth = slug in authBySlug ? authBySlug[slug] : readAuth(slug)
  const save = (a: Auth | null) => {
    writeJson(authKey(slug), a)
    if (!a && slug === 'digital-bike') writeJson(LEGACY_KEY, null)
    setAuthBySlug(m => ({ ...m, [slug]: a }))
  }
  if (!auth) return <Signup campaign={campaign} onDone={save} />
  // Each campaign runs one game: the claw pad, or the Éclats pad.
  const GamePad = campaign.gameType === 'slice' ? SlicePad : Pad
  return <GamePad key={campaign.gameType ?? 'claw'} auth={auth} campaign={campaign} onSignOut={() => save(null)} onCampaign={setState} />
}

export interface PadProps {
  auth: Auth
  campaign: PublicCampaign
  onSignOut: () => void
  onCampaign: (state: CampaignState) => void
}

function Pad({ auth, campaign, onSignOut, onCampaign }: PadProps) {
  const slug = campaign.slug
  const onCampaignRef = useRef(onCampaign)
  onCampaignRef.current = onCampaign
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
  const [result, setResult] = useState<Result | null>(null)
  const [limit, setLimit] = useState<LimitReason>('daily')
  const [wins, setWins] = useState<WonGift[]>(() => readWins(slug))
  const ballColorRef = useRef('#ccc')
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
    const socket = io(SOCKET_URL, { transports: ['websocket', 'polling'], query: { type: 'controller', campaign: slug, token: auth.token } })
    socketRef.current = socket
    let resultTimer: ReturnType<typeof setTimeout> | undefined

    // Gifts already won on this campaign (another visit, a reload): the server is the reference.
    fetch(`/api/campaigns/${encodeURIComponent(slug)}/me/wins`, { headers: { 'X-Player-Token': auth.token } })
      .then(r => (r.ok ? r.json() : null))
      .then((d: { wins: { prizeName: string; claimCode: string; redeemedAt: string | null }[] } | null) => {
        if (!d) return
        setWins(list => {
          const server = d.wins.map(w => ({ name: w.prizeName, claimCode: w.claimCode, redeemedAt: w.redeemedAt }))
          const next = [...server, ...list.filter(w => !server.some(x => x.claimCode === w.claimCode))]
          writeJson(winsKey(slug), next)
          return next
        })
      })
      .catch(() => { /* offline: the locally kept list stays */ })

    socket.on('auth_required', () => signOutRef.current())
    // A phone refused for the daily limit is disconnected by the server: keep its message up.
    socket.on('disconnect', () => { setScreen(s => (s === 'limit' ? s : 'connecting')); setSlot(null); slotRef.current = null })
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
    // The campaign closed (end time, or archived from the back office): the parent shows the card.
    socket.on('campaign', (c: CampaignInfo) => {
      // The back office switched this campaign to Éclats: reload into that game's pad.
      if (c.gameType && c.gameType !== 'claw') { window.location.reload(); return }
      if (c.state !== 'live') onCampaignRef.current(c.state)
    })
    socket.on('limit_reached', (m: { reason?: LimitReason } | undefined) => {
      setLimit(m?.reason ?? 'daily'); setScreen('limit'); setSlot(null); slotRef.current = null
    })
    // The room's `win` comes first and carries the ball; `result` is ours alone and carries the gift.
    socket.on('win', (ev: { prize?: { color: string }; slot: number }) => {
      if (ev.slot === slotRef.current) ballColorRef.current = ev.prize?.color || '#ccc'
    })
    socket.on('result', (r: { gift: Gift | null; claimCode: string | null }) => {
      const next = { gift: r.gift, claimCode: r.claimCode, color: ballColorRef.current }
      // A miss never covers a gift card the player has not closed yet.
      setResult(cur => (!r.gift && cur?.gift ? cur : next))
      if (r.gift && r.claimCode) {
        buzz([150, 80, 150, 80, 260])
        const won = { name: r.gift.name, claimCode: r.claimCode }
        setWins(list => {
          const next = [...list.filter(w => w.claimCode !== won.claimCode), won]
          writeJson(winsKey(slug), next)
          return next
        })
      } else {
        buzz(90)
      }
      // A gift card stays until the player taps OK (or Rejouer); a miss fades by itself.
      clearTimeout(resultTimer)
      if (!r.gift) resultTimer = setTimeout(() => setResult(cur => (cur?.gift ? cur : null)), 2400)
    })
    return () => { clearTimeout(resultTimer); socket.disconnect() }
  }, [buzz, auth.token, slug])

  const sendMove = useCallback((dir: 'left' | 'right' | 'stop') => {
    socketRef.current?.emit('move', { dir })
    if (dir !== 'stop') buzz(20, true)
  }, [buzz])

  const sendGrab = useCallback(() => {
    socketRef.current?.emit('grab')
    buzz(60, true)
  }, [buzz])

  const sendRequeue = useCallback(() => {
    setResult(null)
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
  // Time runs in brass, warms to bronze, then turns rubis for the last seconds.
  const urgency = timeLeft > 10 ? '#B08D57' : timeLeft > 5 ? '#9A6A2E' : '#A8343A'

  const vars = { '--accent': accent } as CSSProperties

  return (
    <div className="ctl" style={vars}>
      <style>{PAD_CSS}</style>

      <div className="shell">
        <div className="top">
          <span className="who"><span className="gem" aria-hidden="true" /><b>{auth.firstName}</b></span>
          <SponsorPlate client={campaign.clientName} height={26} padX={9} padY={6} />
        </div>

        <div className="screen" aria-live="polite">
          <ScreenContent
            screen={screen} phase={phase} score={score} timeLeft={timeLeft} urgency={urgency}
            accent={accent} jewel={slot ? JEWEL_NAMES[slot] : ''} queuePosition={queuePosition} queueTotal={queueTotal}
            help={help} result={result} wins={wins} limit={limit}
            onDismiss={() => { buzz(15, true); setResult(null) }}
          />
        </div>

        <div className="controls">
          <div className="dpad">
            <Cross />
            <button className="arm" disabled style={{ left: 52, top: 0 }} aria-label="Haut"><Arrow dir="up" /></button>
            <button className="arm" disabled style={{ left: 52, top: 104 }} aria-label="Bas"><Arrow dir="down" /></button>
            <HoldButton className="arm" style={{ left: 0, top: 52 }} disabled={!canMove} label="Gauche"
              onDown={() => sendMove('left')} onUp={() => sendMove('stop')}><Arrow dir="left" /></HoldButton>
            <HoldButton className="arm" style={{ left: 104, top: 52 }} disabled={!canMove} label="Droite"
              onDown={() => sendMove('right')} onUp={() => sendMove('stop')}><Arrow dir="right" /></HoldButton>
            <div className="hub"><i /></div>
          </div>

          <div className="ab">
            <HoldButton
              className="btn set b round" label={wins.length ? 'B — mes gains et aide' : 'B — aide'}
              onDown={() => { buzz(15, true); setResult(r => (r?.gift ? null : r)); setHelp(h => !h) }}
              style={{ left: 6, top: 66, width: 66, height: 66 }}
            ><span className="stone">B</span></HoldButton>
            <span className="label" style={{ left: 39, top: 142 }}>{wins.length ? 'Gains' : 'Aide'}</span>
            <HoldButton
              className="btn set round" label="A — attraper" disabled={!aEnabled} onDown={onA}
              style={{ right: 4, top: 6, width: 92, height: 92 }}
            ><span className="stone">A</span></HoldButton>
            <span className="label" style={{ left: 120, top: 108 }}>
              {screen === 'timeup' ? 'Rejouer' : 'Attraper'}
            </span>
          </div>
        </div>

        <div className="pills">
          <HoldButton className="btn pill" label={haptics ? 'Vibration activée' : 'Vibration coupée'}
            onDown={() => { if (!haptics) { vibrate(30); requestTap() } setHaptics(h => !h) }}>
            <span className={`dot${haptics ? ' on' : ''}`} aria-hidden="true" />
            {haptics ? 'Vibra on' : 'Vibra off'}
          </HoldButton>
          <HoldButton className="btn pill" label="Rejouer" disabled={screen !== 'timeup'} onDown={sendRequeue}>
            Rejouer
          </HoldButton>
        </div>
      </div>
    </div>
  )
}

interface ScreenProps {
  screen: Screen; phase: Phase; score: number; timeLeft: number; urgency: string
  accent: string; jewel: string; queuePosition: number; queueTotal: number
  help: boolean; result: Result | null; wins: WonGift[]; onDismiss: () => void; limit: LimitReason
}

function ScreenContent(p: ScreenProps) {
  if (p.result?.gift) return <GiftCard key="win" result={p.result} onDismiss={p.onDismiss} />
  if (p.result) return <MissCard key="miss" color={p.result.color} />

  if (p.help && p.wins.length) {
    return (
      <GainsCard key="gains" wins={p.wins} footer={<><span className="key" style={{ minWidth: 24, height: 20, marginRight: 6 }}>◀ ▶</span>déplacer · <b>A</b> attraper · <b>B</b> fermer</>} />
    )
  }

  if (p.help) {
    return (
      <div key="help" className="fade" style={{ display: 'grid', gap: 14, fontSize: 15, justifyItems: 'start' }}>
        <div className="k" style={{ justifySelf: 'center' }}>Comment jouer</div>
        <div className="serif" style={{ fontSize: 28, lineHeight: 1, justifySelf: 'center', marginBottom: 4 }}>La pince</div>
        <div><span className="key">◀ ▶</span>déplacer la pince</div>
        <div><span className="key">A</span>descendre et attraper</div>
        <div className="sub" style={{ justifySelf: 'center', marginTop: 2 }}>{TURN_DURATION} s par tour · 3 joueurs max</div>
        <div className="k" style={{ justifySelf: 'center', marginTop: 2 }}>B pour fermer</div>
      </div>
    )
  }

  if (p.screen === 'limit') return <LimitCard key="limit" limit={p.limit} wins={p.wins} hint="touche B" />
  if (p.screen === 'connecting') return <ConnectingCard key="conn" />
  if (p.screen === 'waiting') return <WaitingCard key="wait" position={p.queuePosition} total={p.queueTotal} />
  if (p.screen === 'timeup') return <TimeUpCard key="up" wins={p.wins} sub="Appuie sur A pour rejouer" hint="touche B" />

  const frac = Math.max(0, Math.min(1, p.timeLeft / TURN_DURATION))
  const status = p.phase === 'idle' ? 'Prêt' : p.phase === 'descending' ? 'Descente' : 'Remontée'
  const low = p.timeLeft <= 5
  return (
    <>
      <div style={{ position: 'absolute', top: 14, left: 16, right: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <span className="k" style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <span className="gem" aria-hidden="true" />
          Pince {p.jewel}
        </span>
        <span className="chip num">{p.score} pt{p.score > 1 ? 's' : ''}</span>
      </div>
      <div style={{ position: 'relative', width: '62%', maxWidth: 190, aspectRatio: '1' }}>
        <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)', overflow: 'visible' }} aria-hidden="true">
          {Array.from({ length: TURN_DURATION }, (_, i) => {
            const a = (i / TURN_DURATION) * 2 * Math.PI
            const major = i % 5 === 0
            const r1 = major ? 46.2 : 47.2, r2 = 49.4
            return (
              <line key={i} x1={50 + r1 * Math.cos(a)} y1={50 + r1 * Math.sin(a)} x2={50 + r2 * Math.cos(a)} y2={50 + r2 * Math.sin(a)}
                stroke={i < p.timeLeft ? '#8A6A3A' : 'rgba(28,26,23,.16)'} strokeWidth={major ? 0.9 : 0.5} strokeLinecap="round"
                style={{ transition: 'stroke .4s' }} />
            )
          })}
          <circle cx="50" cy="50" r={RING_R} fill="none" stroke="rgba(28,26,23,.08)" strokeWidth="1.2" />
          <circle cx="50" cy="50" r={RING_R} fill="none" stroke={p.urgency} strokeWidth="2.4" strokeLinecap="round"
            strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - frac)}
            style={{ transition: 'stroke-dashoffset 1s linear, stroke .4s' }} />
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
          <div>
            <div className="serif num" style={{ fontSize: 64, fontWeight: 600, lineHeight: 1, color: low ? p.urgency : '#1C1A17', transition: 'color .4s' }}>
              {p.timeLeft}
            </div>
            <div className="k" style={{ fontSize: 8.5, marginTop: 6 }}>Secondes</div>
          </div>
        </div>
      </div>
      <div className={`status${p.phase === 'idle' ? '' : ' live'}`}>{status}</div>
    </>
  )
}

// The d-pad body: two rounded bars, outlined once so no seam shows where they cross.
function Cross() {
  const bars = [{ x: 0, y: 52, w: 156, h: 52 }, { x: 52, y: 0, w: 52, h: 156 }]
  return (
    <svg className="cross" width="156" height="156" viewBox="0 0 156 156" aria-hidden="true">
      <defs>
        <linearGradient id="porcelain" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFEFB" />
          <stop offset="1" stopColor="#EFE7DA" />
        </linearGradient>
      </defs>
      {bars.map((b, i) => <rect key={`o${i}`} x={b.x + .5} y={b.y + .5} width={b.w - 1} height={b.h - 1} rx="14" fill="none" stroke="rgba(28,26,23,.16)" />)}
      {bars.map((b, i) => <rect key={`f${i}`} x={b.x + 1} y={b.y + 1} width={b.w - 2} height={b.h - 2} rx="13.5" fill="url(#porcelain)" />)}
    </svg>
  )
}

function Arrow({ dir }: { dir: 'up' | 'down' | 'left' | 'right' }) {
  const rot = { up: -90, down: 90, left: 180, right: 0 }[dir]
  return (
    <svg width="14" height="14" viewBox="0 0 18 18" style={{ transform: `rotate(${rot}deg)` }} aria-hidden="true">
      <path d="M5.5 3.5 L14 9 L5.5 14.5 Z" fill="currentColor" strokeLinejoin="round" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  )
}
