import { useEffect, useRef, useState, useCallback, type CSSProperties, type ReactNode, type PointerEvent } from 'react'
import { io, Socket } from 'socket.io-client'
import Signup, { type Auth, PLATE_CSS, SponsorPlate, StateCard } from './Signup'
import { vibrate, requestTap } from './haptics'
import { slugFromPath, useCampaign, type CampaignInfo, type CampaignState, type PublicCampaign } from './campaign'

const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin
const TURN_DURATION = 25
const RING_R = 44
const RING_C = 2 * Math.PI * RING_R
const DEFAULT_ACCENT = '#1C1A17' // onyx, before a slot is assigned

// Jewel tones: 1 rubis, 2 saphir, 3 émeraude.
const PLAYER_COLORS: Record<number, string> = { 1: '#A8343A', 2: '#2C5491', 3: '#2B7457' }
const JEWEL_NAMES: Record<number, string> = { 1: 'Rubis', 2: 'Saphir', 3: 'Émeraude' }

type Phase = 'idle' | 'descending' | 'ascending'
type Screen = 'connecting' | 'waiting' | 'playing' | 'timeup' | 'limit'
interface Gift { name: string; description: string }
interface Result { gift: Gift | null; claimCode: string | null; color: string }
type LimitReason = 'won' | 'total' | 'daily'
interface WonGift { name: string; claimCode: string; redeemedAt?: string | null }

const CSS = PLATE_CSS + `
.ctl { position: fixed; inset: 0; overflow: hidden; background: var(--paper); color: var(--ink);
  font-family: var(--font-ui); user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  touch-action: none; -webkit-tap-highlight-color: transparent;
  display: flex; align-items: center; justify-content: center;
  padding: max(14px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) max(14px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left)); }
.ctl * { box-sizing: border-box; }

/* The body: a porcelain object with a brass inlay line. */
.shell { position: relative; width: min(430px, 100%); height: min(880px, 100%);
  border-radius: 34px; padding: 20px 18px 20px;
  display: flex; flex-direction: column; gap: 16px;
  background: linear-gradient(180deg, #FDFBF7 0%, #F8F3EA 55%, #F2EBDF 100%);
  border: 1px solid var(--hairline);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.95), 0 2px 4px rgba(60,45,25,.05), 0 34px 60px -30px rgba(60,45,25,.38);
  animation: ctl-rise .6s cubic-bezier(.2,.7,.2,1) both; }
.shell::before { content: ''; position: absolute; inset: 7px; border-radius: 28px; pointer-events: none;
  border: 1px solid rgba(176,141,87,.30); }
@keyframes ctl-rise { from { opacity: 0; transform: translateY(8px) } }

.top { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 2px 8px 0; min-height: 30px; }
.who { display: flex; align-items: center; gap: 10px; min-width: 0; }
.who b { font: italic 500 21px/1.1 var(--font-display); letter-spacing: -.005em; color: var(--ink);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* A cabochon in the player's jewel colour, set in brass. */
.gem { flex: 0 0 auto; width: 10px; height: 10px; border-radius: 50%;
  background: radial-gradient(circle at 34% 30%, rgba(255,255,255,.75), rgba(255,255,255,0) 52%),
              radial-gradient(circle at 64% 76%, rgba(0,0,0,.32), rgba(0,0,0,0) 62%), var(--accent);
  box-shadow: 0 0 0 1.5px #FBF8F2, 0 0 0 2.5px var(--gold); transition: background-color .4s ease-out; }

/* The display: a warm ivory dial with a faint guilloché and a brass bezel. */
.screen { position: relative; flex: 1 1 auto; min-height: 220px; width: 100%;
  border-radius: 22px; padding: 16px; overflow: hidden; isolation: isolate;
  background: radial-gradient(120% 80% at 50% 0%, #FFFDF8 0%, #F5EFE3 60%, #EFE6D6 100%);
  border: 1px solid rgba(176,141,87,.6);
  box-shadow: inset 0 1px 3px rgba(60,45,25,.10), 0 0 0 5px #FBF8F2, 0 0 0 6px var(--hairline);
  display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.screen::before { content: ''; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  background: repeating-radial-gradient(circle at 50% 52%, rgba(176,141,87,.05) 0 1px, rgba(176,141,87,0) 1px 6px); }

.controls { flex: 0 0 auto; height: 190px; display: grid; grid-template-columns: 1fr 1fr; align-items: center; }
.pills { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 0 6px 2px; }

.btn { position: relative; border: 0; padding: 0; color: var(--ink); font-family: inherit; cursor: pointer; touch-action: none;
  transition: transform .15s ease-out, box-shadow .2s ease-out, background-color .2s ease-out, opacity .25s ease-out, filter .25s ease-out; }
.btn:focus-visible { outline: 2px solid var(--gold); outline-offset: 3px; }
.btn:disabled { cursor: default; }

/* D-pad: one porcelain cross (an SVG, so the outline is clean where the arms meet). */
.dpad { position: relative; width: 156px; height: 156px; justify-self: center; }
.dpad .cross { position: absolute; inset: 0; pointer-events: none; overflow: visible;
  filter: drop-shadow(0 2px 2px rgba(60,45,25,.08)) drop-shadow(0 12px 14px rgba(60,45,25,.16)); }
.dpad .arm { position: absolute; width: 52px; height: 52px; border: 0; background: transparent; color: var(--ink);
  display: grid; place-items: center; border-radius: 12px; touch-action: none; cursor: pointer;
  transition: background-color .15s ease-out, color .15s ease-out, transform .15s ease-out; }
.dpad .arm.down { background: rgba(176,141,87,.24); box-shadow: inset 0 2px 6px rgba(60,45,25,.2); color: var(--gold-deep); transform: scale(.94); }
.dpad .arm:disabled { color: rgba(28,26,23,.22); cursor: default; }
.dpad .arm:focus-visible { outline: 2px solid var(--gold); outline-offset: -4px; }
.dpad .hub { position: absolute; left: 52px; top: 52px; width: 52px; height: 52px; display: grid; place-items: center; pointer-events: none; }
.dpad .hub i { width: 16px; height: 16px; border-radius: 50%; background: var(--gold-sheen);
  box-shadow: inset 0 1px 1px rgba(255,255,255,.55), inset 0 -1px 2px rgba(60,45,25,.35), 0 1px 1px rgba(60,45,25,.2); }

.ab { position: relative; width: 170px; height: 156px; justify-self: center; }
.round { position: absolute; border-radius: 50%; display: grid; place-items: center; }

/* A and B: a stone set in a turned-brass bezel. */
.set { background: conic-gradient(from 210deg, #E8D6AA, #B08D57 18%, #8A6A3A 32%, #C9AC74 50%, #EADBB4 62%, #A58149 80%, #E8D6AA);
  box-shadow: inset 0 0 0 1px rgba(138,106,58,.55), 0 2px 3px rgba(60,45,25,.14), 0 14px 22px -12px rgba(60,45,25,.55); }
.set .stone { display: grid; place-items: center; width: calc(100% - 10px); height: calc(100% - 10px); border-radius: 50%;
  font: 600 34px/1 var(--font-display); color: #FBF8F2;
  background: radial-gradient(circle at 34% 26%, rgba(255,255,255,.5), rgba(255,255,255,0) 44%),
              radial-gradient(circle at 66% 80%, rgba(0,0,0,.34), rgba(0,0,0,0) 62%), var(--accent);
  box-shadow: inset 0 0 0 1px rgba(0,0,0,.28), inset 0 2px 8px rgba(0,0,0,.22);
  transition: background-color .4s ease-out, box-shadow .15s ease-out; }
.set.b .stone { width: calc(100% - 8px); height: calc(100% - 8px); font-size: 26px; color: var(--ink);
  background: radial-gradient(circle at 34% 26%, #FFFFFF, #F6F0E5 55%, #E9DFCC 100%);
  box-shadow: inset 0 0 0 1px rgba(28,26,23,.14), inset 0 -2px 6px rgba(60,45,25,.12); }
.set.down { transform: scale(.95); box-shadow: inset 0 0 0 1px rgba(138,106,58,.55), 0 1px 2px rgba(60,45,25,.18), 0 6px 12px -8px rgba(60,45,25,.5); }
.set.down .stone { box-shadow: inset 0 0 0 1px rgba(0,0,0,.3), inset 0 4px 12px rgba(0,0,0,.35); }
.set.b.down .stone { box-shadow: inset 0 0 0 1px rgba(28,26,23,.16), inset 0 3px 8px rgba(60,45,25,.22); }
.set:disabled { opacity: .42; filter: saturate(.55); }

.label { position: absolute; font: 600 9.5px/1 var(--font-ui); letter-spacing: .24em; text-transform: uppercase;
  color: var(--gold-ink); white-space: nowrap; transform: translateX(-50%); }

.pill { display: inline-flex; align-items: center; justify-content: center; gap: 9px; height: 48px; padding: 0 20px; border-radius: 999px;
  font: 600 10.5px/1 var(--font-ui); letter-spacing: .22em; text-transform: uppercase; color: var(--ink);
  background: linear-gradient(180deg, #FFFEFB, #F3EDE2); border: 1px solid rgba(28,26,23,.14);
  box-shadow: inset 0 1px 0 #fff, 0 6px 12px -8px rgba(60,45,25,.4); }
.pill.down { transform: scale(.96); background: var(--sand); box-shadow: inset 0 1px 3px rgba(60,45,25,.15); }
.pill:disabled { opacity: .4; }
.pill .dot { width: 8px; height: 8px; border-radius: 50%; border: 1px solid var(--gold); transition: background .2s ease-out; }
.pill .dot.on { background: var(--gold-sheen); border-color: var(--gold-deep); }

/* Dial content */
.k { font: 600 10px/1.2 var(--font-ui); letter-spacing: .26em; text-transform: uppercase; color: var(--gold-ink); }
.serif { font-family: var(--font-display); font-weight: 500; letter-spacing: -.01em; }
.num { font-variant-numeric: lining-nums tabular-nums; }
.rule { width: 34px; height: 1px; background: var(--gold); opacity: .7; margin: 14px auto; }
.sub { font-size: 14px; line-height: 1.4; color: var(--muted-ink); }
.chip { display: inline-flex; align-items: center; height: 24px; padding: 0 11px; border-radius: 999px;
  font: 600 11px/1 var(--font-ui); border: 1px solid rgba(176,141,87,.55); background: rgba(255,253,248,.7); color: var(--ink); }
.status { position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%); height: 26px; padding: 0 14px; border-radius: 999px;
  display: inline-flex; align-items: center; font: 600 10px/1 var(--font-ui); letter-spacing: .26em; text-indent: .26em; text-transform: uppercase;
  border: 1px solid rgba(176,141,87,.55); color: var(--gold-ink); background: rgba(255,253,248,.7);
  transition: background-color .3s ease-out, color .3s ease-out, border-color .3s ease-out; }
.status.live { background: var(--accent); border-color: var(--accent); color: #FBF8F2; }
.code { display: inline-block; padding: 9px 14px 9px 18px; border-radius: 4px; background: var(--ink); color: var(--porcelain);
  font: 600 22px/1 var(--font-ui); letter-spacing: .3em; box-shadow: inset 0 0 0 1px rgba(217,192,140,.55), 0 8px 16px -10px rgba(28,26,23,.6);
  user-select: text; -webkit-user-select: text; }
.pill.ok { height: 34px; padding: 0 22px; margin-top: 12px; }
.gains { display: grid; gap: 6px; max-height: 150px; overflow-y: auto; padding: 8px 2px 2px; border-top: 1px solid rgba(176,141,87,.35); }
.gain { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-size: 13.5px; text-align: left; }
.gain-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gain-code { letter-spacing: .14em; user-select: text; -webkit-user-select: text; }
.gain.done .gain-name { color: var(--muted-ink); }
.gain-done { font: 600 9.5px/1 var(--font-ui); letter-spacing: .2em; text-transform: uppercase; color: var(--gold-ink); }
.key { display: inline-grid; place-items: center; min-width: 30px; height: 26px; padding: 0 8px; margin-right: 10px; border-radius: 6px;
  font: 600 12px/1 var(--font-ui); color: var(--ink); background: #FFFEFB; border: 1px solid rgba(28,26,23,.16);
  box-shadow: 0 1px 0 rgba(28,26,23,.08); }

@keyframes spin { to { transform: rotate(360deg) } }
@keyframes flash { 0% { opacity: 0; transform: scale(.94) } 100% { opacity: 1; transform: scale(1) } }
@keyframes pulse { 0%,100% { opacity: .5 } 50% { opacity: 1 } }
@keyframes fade { from { opacity: 0 } }
.fade { animation: fade .35s ease-out both; }

@media (max-width: 400px) and (orientation: portrait) { .dpad, .ab { transform: scale(.88); } }
@media (max-height: 640px) and (orientation: portrait) { .shell { gap: 12px; padding: 16px 16px 16px; } .controls { height: 172px; } }
@media (orientation: landscape) and (max-height: 560px) {
  .shell { width: min(900px, 100%); height: 100%; border-radius: 34px; flex-direction: row; align-items: center; padding: 16px 22px; gap: 14px; }
  .top, .pills { display: none; }
  .controls { display: contents; }
  .dpad { order: 1; flex: 0 0 auto; }
  .screen { order: 2; flex: 1 1 auto; height: 100%; min-height: 0; width: auto; }
  .ab { order: 3; flex: 0 0 auto; }
}
@media (prefers-reduced-motion: reduce) { .shell, .fade { animation: none; } }
`

// One sign-up per campaign: the token is stored under the campaign's slug.
const LEGACY_KEY = 'claw.player'
const authKey = (slug: string) => `claw.player.${slug}`
const winsKey = (slug: string) => `claw.wins.${slug}`

function readJson<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null }
}
function writeJson(key: string, v: unknown) {
  try {
    if (v == null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(v))
  } catch { /* private mode: the player signs up again next visit */ }
}

function readAuth(slug: string): Auth | null {
  // Phones signed up before campaigns existed were imported into digital-bike with their token.
  const v = readJson<Auth>(authKey(slug)) ?? (slug === 'digital-bike' ? readJson<Auth>(LEGACY_KEY) : null)
  return v && typeof v.token === 'string' && typeof v.firstName === 'string' ? v : null
}

function readWins(slug: string): WonGift[] {
  const v = readJson<WonGift[]>(winsKey(slug))
  return Array.isArray(v) ? v.filter(w => w && typeof w.name === 'string' && typeof w.claimCode === 'string') : []
}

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
  return <Pad auth={auth} campaign={campaign} onSignOut={() => save(null)} onCampaign={setState} />
}

interface PadProps {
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
    socket.on('campaign', (c: CampaignInfo) => { if (c.state !== 'live') onCampaignRef.current(c.state) })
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
      <style>{CSS}</style>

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

const ballStyle = (color: string, size: number): CSSProperties => ({
  width: size, height: size, borderRadius: '50%', margin: '0 auto',
  background: `radial-gradient(circle at 33% 27%, rgba(255,255,255,.85), rgba(255,255,255,0) 46%), radial-gradient(circle at 66% 78%, rgba(0,0,0,.3), rgba(0,0,0,0) 62%), ${color}`,
  boxShadow: '0 0 0 4px #FBF8F2, 0 0 0 5px #B08D57, 0 18px 28px -14px rgba(60,45,25,.55)',
})

function ScreenContent(p: ScreenProps) {
  if (p.result?.gift) {
    return (
      <div key="win" style={{ animation: 'flash .5s cubic-bezier(.2,.7,.2,1) both', width: '100%' }}>
        <div style={{ ...ballStyle(p.result.color, 46), marginBottom: 14 }} />
        <div className="serif" style={{ fontSize: 44, lineHeight: 1, fontStyle: 'italic' }}>Gagné !</div>
        <div className="serif" style={{ fontSize: 24, lineHeight: 1.1, marginTop: 8, overflowWrap: 'anywhere' }}>{p.result.gift.name}</div>
        <div className="rule" style={{ margin: '12px auto' }} />
        {p.result.claimCode && <div className="code num" aria-label={`Code ${p.result.claimCode.split('').join(' ')}`}>{p.result.claimCode}</div>}
        <div className="sub" style={{ fontSize: 13, marginTop: 9 }}>Présentez ce code au stand</div>
        <button type="button" className="btn pill ok" onClick={p.onDismiss}>OK</button>
      </div>
    )
  }
  if (p.result) {
    return (
      <div key="miss" style={{ animation: 'flash .5s cubic-bezier(.2,.7,.2,1) both' }}>
        <div style={{ ...ballStyle(p.result.color, 64), marginBottom: 20 }} />
        <div className="serif" style={{ fontSize: 40, lineHeight: 1, fontStyle: 'italic' }}>Pas de chance</div>
        <div className="rule" />
        <div className="k">Cette fois · retente ta chance</div>
      </div>
    )
  }

  if (p.help && p.wins.length) {
    return (
      <div key="gains" className="fade" style={{ width: '100%', display: 'grid', gap: 8 }}>
        <div className="k">Mes gains</div>
        <div className="sub" style={{ fontSize: 12.5, marginTop: -2 }}>Présentez ces codes au stand</div>
        <div className="gains">
          {p.wins.map(w => (
            <div key={w.claimCode} className={`gain${w.redeemedAt ? ' done' : ''}`}>
              <span className="gain-name">{w.name}</span>
              {w.redeemedAt ? <span className="gain-done">Remis</span> : <b className="num gain-code">{w.claimCode}</b>}
            </div>
          ))}
        </div>
        <div className="sub" style={{ fontSize: 12 }}><span className="key" style={{ minWidth: 24, height: 20, marginRight: 6 }}>◀ ▶</span>déplacer · <b>A</b> attraper · <b>B</b> fermer</div>
      </div>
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

  if (p.screen === 'limit') {
    const copy = p.limit === 'won'
      ? { k: 'Un lot par personne', a: 'Lot', em: 'gagné', b: ' !', sub: 'Ta participation est terminée. Présente ton code au stand.' }
      : p.limit === 'total'
        ? { k: 'Parties terminées', a: 'Merci d’avoir', em: 'joué', b: ' !', sub: 'Tu as joué toutes tes parties.' }
        : { k: 'Limite du jour', a: 'À', em: 'demain', b: ' !', sub: "Tu as joué toutes tes parties pour aujourd'hui." }
    return (
      <div key="limit" className="fade">
        <div className="k">{copy.k}</div>
        <div className="serif" style={{ fontSize: 38, lineHeight: 1.05, margin: '14px 0 0' }}>{copy.a} <em>{copy.em}</em>{copy.b}</div>
        <div className="rule" />
        <div className="sub">{copy.sub}</div>
        {p.wins.length > 0 && <div className="k" style={{ marginTop: 12 }}>{p.wins.length} gain{p.wins.length > 1 ? 's' : ''} · touche B</div>}
      </div>
    )
  }

  if (p.screen === 'connecting') {
    return (
      <div key="conn" className="fade">
        <div style={{
          width: 44, height: 44, borderRadius: '50%', margin: '0 auto 18px',
          border: '1.5px solid rgba(28,26,23,.10)', borderTopColor: '#B08D57',
          animation: 'spin 1.2s linear infinite',
        }} />
        <div className="k">Connexion</div>
      </div>
    )
  }

  if (p.screen === 'waiting') {
    return (
      <div key="wait" className="fade">
        <div className="k">File d'attente</div>
        <div className="serif num" style={{ fontSize: 108, fontWeight: 500, lineHeight: 1, margin: '14px 0 2px' }}>
          {p.queuePosition || '…'}
        </div>
        <div className="sub">
          {p.queuePosition <= 1 ? 'Tu es le prochain' : `sur ${p.queueTotal} en attente`}
        </div>
        <div className="rule" />
        <div className="k" style={{ animation: 'pulse 2.4s ease-in-out infinite' }}>On t'appelle bientôt</div>
      </div>
    )
  }

  if (p.screen === 'timeup') {
    return (
      <div key="up" className="fade">
        <div className="k" style={{ color: '#A8343A' }}>Fin du tour</div>
        <div className="serif" style={{ fontSize: 42, lineHeight: 1.05, margin: '14px 0 0' }}>Temps <em>écoulé</em></div>
        <div className="rule" />
        <div className="sub">Appuie sur A pour rejouer</div>
        {p.wins.length > 0 && <div className="k" style={{ marginTop: 12 }}>{p.wins.length} gain{p.wins.length > 1 ? 's' : ''} · touche B</div>}
      </div>
    )
  }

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
