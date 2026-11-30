import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { io, Socket } from 'socket.io-client'
import QRCode from 'qrcode'
import { ClawScene, type Look, PLAYER_COLORS, PlayerView, PrizeView, TimerAnchor } from './scene/ClawScene'
import { closedCopy, slugFromPath, type CampaignInfo } from './campaign'
import { Countdown } from './Countdown'

const params = new URLSearchParams(window.location.search)
// Ball mix: the campaign's own, unless the URL forces one (?theme=neon).
const THEME = params.get('theme')
const LOOK: Look = THEME === 'neon' ? 'neon' : 'studio'
// /game/<slug>; the legacy /game lets the server pick the default campaign.
const SLUG = slugFromPath('game')
const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin
const TURN_DURATION = 25
const RING_R = 28
const RING_C = 2 * Math.PI * RING_R

interface GameState { players: PlayerView[]; playerCount: number; queueLength: number }
interface WinEvent { prize: PrizeView; score: number; slot: 1 | 2 | 3; name?: string; gift?: { name: string } | null }
interface Chip { slot: number; score: number; name: string }

const INK = '#1C1A17'
const MUTED = '#857A6B'
const GOLD = '#B08D57'
const RUBIS = '#A8343A'
const SERIF = '"Cormorant Garamond", "Cormorant", Garamond, "Times New Roman", serif'

// "Luxe clair" tokens and the studio overlay components.
const LUXE_CSS = `
  .luxe {
    --ivory: #F6F1E7; --porcelain: #FBF8F2; --sand: #E9DFCC;
    --gold: #B08D57; --gold-deep: #8A6A3A;
    --gold-sheen: linear-gradient(135deg, #D9C08C 0%, #B08D57 45%, #8A6A3A 100%);
    --ink: #1C1A17; --muted: #857A6B; --hairline: rgba(28,26,23,0.12);
    --serif: ${SERIF};
    --shadow: 0 1px 2px rgba(60,45,25,0.08), 0 12px 32px -12px rgba(60,45,25,0.28);
    font-family: 'Inter Tight', system-ui, sans-serif; color: var(--ink);
  }
  .luxe .label {
    font: 600 clamp(9px, 0.68vw, 12px)/1 'Inter Tight', system-ui, sans-serif;
    letter-spacing: 0.26em; text-transform: uppercase; color: var(--gold-deep);
  }
  .luxe .pill {
    background: var(--porcelain); border: 1px solid rgba(176,141,87,0.55);
    border-radius: 999px; box-shadow: var(--shadow);
  }
  .luxe .chip {
    display: flex; align-items: center; gap: clamp(8px, 0.8vw, 14px);
    padding: clamp(6px, 0.55vw, 10px) clamp(8px, 0.7vw, 12px) clamp(6px, 0.55vw, 10px) clamp(12px, 1vw, 18px);
    animation: luxeIn .5s cubic-bezier(.2,.7,.2,1) both;
  }
  .luxe .chip-name {
    font: 600 clamp(17px, 1.45vw, 28px)/1 var(--serif); letter-spacing: -0.005em;
    max-width: 14ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .luxe .chip-score {
    min-width: 2.1em; text-align: center; padding: 0.38em 0.7em; border-radius: 999px;
    background: var(--ink); color: var(--porcelain);
    font: 600 clamp(11px, 0.85vw, 15px)/1 'Inter Tight', system-ui, sans-serif;
  }
  .luxe .gem {
    width: clamp(8px, 0.62vw, 11px); aspect-ratio: 1; border-radius: 50%; flex: none;
    box-shadow: inset 0 -1px 2px rgba(0,0,0,0.35), inset 0 1px 1px rgba(255,255,255,0.45), 0 0 0 2px var(--porcelain), 0 0 0 3px rgba(176,141,87,0.6);
  }
  .luxe .timer {
    position: absolute; left: 0; top: 0; opacity: 0; transition: opacity .4s ease-out; pointer-events: none;
    width: clamp(54px, 4.6vw, 84px); aspect-ratio: 1; border-radius: 50%; display: grid; place-items: center;
    background: radial-gradient(circle at 50% 35%, #FFFDF9, var(--porcelain) 60%, #F3ECDF);
    box-shadow: var(--shadow), 0 0 0 1px rgba(176,141,87,0.35);
  }
  .luxe .timer-num { font: 500 clamp(20px, 1.9vw, 34px)/1 var(--serif); transition: color .4s; }
  .luxe .qr-card {
    position: absolute; pointer-events: none; text-align: center;
    right: clamp(20px, 3.4vw, 64px); bottom: clamp(20px, 4.6vh, 64px);
    background: var(--porcelain); padding: clamp(14px, 1.3vw, 26px) clamp(14px, 1.3vw, 26px) clamp(12px, 1.1vw, 22px);
    box-shadow: 0 2px 4px rgba(60,45,25,0.08), 0 30px 60px -24px rgba(60,45,25,0.45);
    animation: luxeIn .8s .2s cubic-bezier(.2,.7,.2,1) both;
  }
  .luxe .qr-card::before {
    content: ''; position: absolute; inset: clamp(5px, 0.45vw, 8px); border: 1px solid var(--gold); pointer-events: none;
  }
  .luxe .qr-card::after {
    content: ''; position: absolute; inset: clamp(8px, 0.7vw, 12px); border: 1px solid rgba(176,141,87,0.35); pointer-events: none;
  }
  .luxe .qr-img { width: clamp(118px, 10.5vw, 210px); aspect-ratio: 1; display: block; margin: clamp(6px, 0.5vw, 10px) auto 0; }
  .luxe .qr-title { font: 600 clamp(18px, 1.5vw, 30px)/1.05 var(--serif); margin-top: clamp(10px, 0.9vw, 16px); letter-spacing: -0.005em; }
  .luxe .qr-title em { font-style: italic; font-weight: 500; color: var(--gold-deep); }
  .luxe .qr-sub { font: 400 clamp(10px, 0.72vw, 13px)/1.4 'Inter Tight', system-ui, sans-serif; color: var(--muted); margin-top: 6px; }
  .luxe .rule { height: 1px; background: linear-gradient(90deg, transparent, var(--gold), transparent); }
  .luxe .toast {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    background: var(--porcelain); text-align: center; min-width: clamp(260px, 24vw, 440px);
    padding: clamp(18px, 1.8vw, 32px) clamp(28px, 2.8vw, 52px) clamp(16px, 1.5vw, 28px);
    box-shadow: 0 2px 4px rgba(60,45,25,0.08), 0 40px 80px -30px rgba(60,45,25,0.5);
    animation: toastIn .6s cubic-bezier(.2,.7,.2,1) both;
  }
  .luxe .toast::before { content: ''; position: absolute; inset: 7px; border: 1px solid rgba(176,141,87,0.6); pointer-events: none; }
  .luxe .toast-title { font: italic 500 clamp(34px, 3.2vw, 60px)/1 var(--serif); letter-spacing: -0.01em; margin: 12px 0 14px; }
  .luxe .toast-name { font: 600 clamp(18px, 1.5vw, 28px)/1.1 var(--serif); }
  .luxe .toast-meta { color: var(--muted); font-size: clamp(11px, 0.8vw, 14px); margin-top: 6px; }
  .luxe .toast-gift { font: 500 clamp(26px, 2.3vw, 44px)/1.08 var(--serif); letter-spacing: -0.005em; margin-top: 14px; max-width: 18ch; margin-inline: auto; }
  .luxe .toast.miss { min-width: clamp(220px, 19vw, 360px); padding-bottom: clamp(14px, 1.3vw, 24px); }
  .luxe .toast.miss .toast-title { font-size: clamp(28px, 2.5vw, 46px); margin: 10px 0 12px; }
  .luxe .state-title { font: 600 clamp(20px, 1.75vw, 34px)/1.08 var(--serif); margin: clamp(12px, 1vw, 18px) auto 0; letter-spacing: -0.005em; text-wrap: balance; }
  .luxe .state-title em { font-style: italic; font-weight: 500; color: var(--gold-deep); display: block; text-wrap: balance; }
  .luxe .state-card { width: clamp(240px, 21vw, 400px); }
  .luxe .cd { display: flex; justify-content: center; margin-top: clamp(14px, 1.2vw, 22px); }
  .luxe .cd-u { display: grid; justify-items: center; gap: clamp(5px, 0.45vw, 8px); padding: 0 clamp(8px, 0.8vw, 14px); }
  .luxe .cd-u + .cd-u { border-left: 1px solid rgba(176,141,87,0.38); }
  .luxe .cd-n { font: 500 clamp(26px, 2.5vw, 48px)/1 var(--serif); letter-spacing: 0; }
  .luxe .cd-l { font: 600 clamp(8px, 0.55vw, 10px)/1 'Inter Tight', system-ui, sans-serif; letter-spacing: 0.22em; text-transform: uppercase; color: var(--gold-deep); }
  .luxe .pearl {
    width: clamp(22px, 1.8vw, 32px); aspect-ratio: 1; border-radius: 50%; margin: 14px auto 0;
    box-shadow: 0 6px 14px -6px rgba(60,45,25,0.5);
  }
  /* Last, so it wins over the font shorthands above. */
  .luxe .num { font-variant-numeric: tabular-nums lining-nums; }
  @keyframes luxeIn { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
  @keyframes toastIn { from { opacity: 0; transform: translate(-50%, calc(-50% + 12px)) scale(.98) } to { opacity: 1; transform: translate(-50%, -50%) } }
`

// Swatch for the win card, matching the ball finishes.
function prizeSwatch(color?: string) {
  switch (color?.toLowerCase()) {
    case '#c8a46a': return 'radial-gradient(circle at 35% 28%, #FFF4D8 0%, #E4C287 30%, #A8844A 70%, #5E4626 100%)'
    case '#dcdde0': return 'radial-gradient(circle at 35% 28%, #FFFFFF 0%, #E6E6E4 28%, #8E8E8C 62%, #3A3A38 100%)'
    case '#cdbb98': return 'radial-gradient(circle at 35% 28%, #F6EBD6 0%, #D8C3A0 40%, #9C8564 100%)'
    case '#24211d': return 'radial-gradient(circle at 35% 28%, #77716A 0%, #24211D 32%, #0B0A09 100%)'
    case '#f1ebdf': return 'radial-gradient(circle at 35% 28%, #FFFFFF 0%, #F3EADC 35%, #E6D6CF 62%, #BBA98F 100%)'
    default: return `radial-gradient(circle at 32% 28%, #fff 0%, ${color ?? '#ccc'} 42%, rgba(0,0,0,0.25) 115%)`
  }
}

const glass: CSSProperties = {
  background: 'rgba(255, 252, 247, 0.55)',
  backdropFilter: 'blur(18px) saturate(160%)',
  WebkitBackdropFilter: 'blur(18px) saturate(160%)',
  border: '1px solid rgba(255, 255, 255, 0.7)',
  boxShadow: '0 10px 40px rgba(60, 45, 25, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.85)',
}

const bubble: CSSProperties = {
  background: 'linear-gradient(160deg, rgba(255,255,255,0.72), rgba(255,255,255,0.42))', color: INK, borderRadius: 'clamp(10px, 1vw, 16px)',
  backdropFilter: 'blur(16px) saturate(180%)', WebkitBackdropFilter: 'blur(16px) saturate(180%)',
  border: '1px solid rgba(255, 255, 255, 0.75)',
  padding: 'clamp(7px, 0.8vw, 12px) clamp(10px, 1.2vw, 18px)', textAlign: 'center',
  fontSize: 'clamp(11px, 0.95vw, 15px)', fontWeight: 600, lineHeight: 1.35, whiteSpace: 'nowrap',
  boxShadow: '0 10px 30px rgba(40, 10, 80, 0.3), inset 0 1px 0 rgba(255,255,255,0.9)',
}

function urgency(t: number) {
  if (LOOK === 'studio') return t > 5 ? GOLD : RUBIS
  return t > 10 ? '#25a55a' : t > 5 ? '#e8951c' : '#e0392b'
}

export default function GameScreen() {
  const glRef = useRef<HTMLCanvasElement>(null)
  const timerRefs = useRef<Record<number, HTMLDivElement | null>>({})
  const [qr, setQr] = useState('')
  const [win, setWin] = useState<WinEvent | null>(null)
  const [chips, setChips] = useState<Chip[]>([])
  const [queue, setQueue] = useState(0)
  const [campaign, setCampaign] = useState<CampaignInfo | null>(null)
  const playSlug = campaign?.slug

  useEffect(() => {
    if (!playSlug) return
    const origin = import.meta.env.DEV
      ? `${window.location.protocol}//${window.location.hostname}:3000`
      : window.location.origin
    QRCode.toDataURL(`${origin}/play/${playSlug}`, {
      width: 420, margin: 0, color: { dark: INK, light: LOOK === 'studio' ? '#FBF8F2' : '#ffffff' },
    }).then(setQr)
  }, [playSlug])

  useEffect(() => {
    const scene = new ClawScene(glRef.current!, new URLSearchParams(window.location.search).get('brand') ?? '', LOOK)
    const resize = () => scene.resize(window.innerWidth, window.innerHeight)
    resize()
    window.addEventListener('resize', resize)

    // Timers follow their claw every frame; written straight to the DOM to avoid re-rendering at 60 fps.
    scene.onFrame = (anchors: TimerAnchor[]) => {
      for (const slot of [1, 2, 3]) {
        const el = timerRefs.current[slot]
        if (!el) continue
        const a = anchors.find(x => x.slot === slot)
        if (!a) { el.style.opacity = '0'; continue }
        el.style.opacity = '1'
        el.style.transform = `translate(${a.x}px, ${a.y}px) translate(-50%, -50%)`
        const ring = el.querySelector<SVGCircleElement>('[data-ring]')!
        ring.style.strokeDashoffset = String(RING_C * (1 - Math.max(0, Math.min(1, a.timeLeft / TURN_DURATION))))
        ring.style.stroke = urgency(a.timeLeft)
        const num = el.querySelector<HTMLSpanElement>('[data-num]')!
        num.textContent = String(a.timeLeft)
        num.style.color = a.timeLeft <= 5 ? urgency(a.timeLeft) : INK
      }
    }
    scene.start()

    let chipKey = ''
    const socket: Socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      query: { type: 'screen', campaign: SLUG ?? '', ...(THEME ? { theme: THEME } : {}) },
    })
    socket.on('campaign', (c: CampaignInfo) => setCampaign(c))
    socket.on('prizes', (list: PrizeView[]) => scene.setPrizes(list))
    socket.on('state', (s: GameState) => {
      scene.setPlayers(s.players)
      const next = s.players.map(p => ({ slot: p.slot, score: p.score, name: p.name ?? `Joueur ${p.slot}` })).sort((a, b) => a.slot - b.slot)
      const key = JSON.stringify(next) + s.queueLength
      if (key !== chipKey) { chipKey = key; setChips(next); setQueue(s.queueLength) }
    })
    let winTimer: ReturnType<typeof setTimeout> | undefined
    socket.on('win', (ev: WinEvent) => {
      setWin(ev)
      clearTimeout(winTimer)
      winTimer = setTimeout(() => setWin(null), ev.gift ? 4200 : 2200)
    })

    return () => {
      clearTimeout(winTimer)
      socket.disconnect()
      window.removeEventListener('resize', resize)
      scene.dispose()
    }
  }, [])

  const edge = 'clamp(16px, 2.6vw, 40px)'
  // Until the server answers, keep the corner empty rather than flash a QR code.
  const live = campaign?.state === 'live'
  const closed = campaign && !live ? closedCopy(campaign) : null

  if (LOOK === 'studio') return (
    <div className="luxe" style={{ position: 'fixed', inset: 0, background: '#F6F1E7', overflow: 'hidden' }}>
      <style>{LUXE_CSS}</style>
      <canvas ref={glRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />

      {[1, 2, 3].map(slot => (
        <div key={slot} ref={el => { timerRefs.current[slot] = el }} className="timer">
          <svg viewBox="0 0 64 64" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
            <circle cx="32" cy="32" r={RING_R} fill="none" stroke="rgba(176,141,87,0.16)" strokeWidth="2" />
            <circle
              data-ring cx="32" cy="32" r={RING_R} fill="none" strokeWidth="2" strokeLinecap="round"
              strokeDasharray={RING_C} style={{ transition: 'stroke-dashoffset 1s linear, stroke .4s' }}
            />
          </svg>
          <span data-num className="num timer-num" />
          <span className="gem" style={{ position: 'absolute', top: '6%', right: '6%', background: PLAYER_COLORS[slot] }} />
        </div>
      ))}

      <div style={{ position: 'absolute', top: edge, left: edge, display: 'flex', gap: 'clamp(8px, 0.8vw, 14px)', flexWrap: 'wrap', maxWidth: '70vw' }}>
        {chips.map(c => (
          <div key={c.slot} className="pill chip">
            <span className="gem" style={{ background: PLAYER_COLORS[c.slot] }} />
            <span className="chip-name">{c.name}</span>
            <span className="num chip-score">{c.score}</span>
          </div>
        ))}
      </div>

      {queue > 0 && (
        <div className="pill" style={{
          position: 'absolute', top: edge, right: edge, display: 'flex', alignItems: 'baseline', gap: 10,
          padding: 'clamp(8px, 0.7vw, 13px) clamp(14px, 1.2vw, 22px)', animation: 'luxeIn .5s ease-out both',
        }}>
          <span className="num" style={{ font: `600 clamp(18px, 1.4vw, 26px)/1 ${SERIF}` }}>{queue}</span>
          <span className="label">en attente</span>
        </div>
      )}

      {live && (
        <div className="qr-card">
          <div className="label">Scannez pour jouer</div>
          {qr && <img className="qr-img" src={qr} alt="QR code pour jouer" />}
          <div className="qr-title">Tentez votre <em>chance</em></div>
          <div className="qr-sub">Jusqu'à 3 joueurs · sans application</div>
        </div>
      )}

      {closed && (
        <div key={campaign!.state} className="qr-card state-card">
          <div className="label">{closed.eyebrow}</div>
          <div className="state-title">{closed.title} <em>{closed.em}</em></div>
          {campaign!.state === 'upcoming' && <Countdown to={campaign!.startsAt} />}
          <div className="rule" style={{ margin: 'clamp(12px, 1vw, 18px) auto 0', width: '40%' }} />
          <div className="qr-sub" style={{ marginTop: 10 }}>{campaign!.clientName || closed.sub}</div>
        </div>
      )}

      {win && (win.gift ? (
        <div key={`${win.slot}-${win.score}`} className="toast">
          <div className="label">Cadeau remporté</div>
          <div className="toast-title">Félicitations</div>
          <div className="rule" />
          <div className="toast-gift">{win.gift.name}</div>
          <div className="pearl" style={{ background: prizeSwatch(win.prize?.color) }} />
          <div className="toast-name" style={{ marginTop: 12 }}>
            <span className="gem" style={{ display: 'inline-block', background: PLAYER_COLORS[win.slot], marginRight: 10, verticalAlign: '0.15em' }} />
            {win.name ?? `Joueur ${win.slot}`}
          </div>
        </div>
      ) : (
        <div key={`${win.slot}-${win.score}`} className="toast miss">
          <div className="label">Balle attrapée</div>
          <div className="toast-title">Pas de chance</div>
          <div className="rule" />
          <div className="toast-name" style={{ marginTop: 12 }}>
            <span className="gem" style={{ display: 'inline-block', background: PLAYER_COLORS[win.slot], marginRight: 10, verticalAlign: '0.15em' }} />
            {win.name ?? `Joueur ${win.slot}`}
          </div>
          <div className="toast-meta">cette fois — retentez votre chance !</div>
        </div>
      ))}
    </div>
  )

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0c0814', overflow: 'hidden', color: INK }}>
      <style>{`
        @keyframes pop { 0% { opacity: 0; transform: translate(-50%, -12px) scale(.94) } 60% { transform: translate(-50%, 2px) scale(1.02) } 100% { opacity: 1; transform: translate(-50%, 0) scale(1) } }
        @keyframes pulse { 0%, 100% { opacity: .35; transform: scale(.8) } 50% { opacity: 1; transform: scale(1) } }
        @keyframes chipIn { from { opacity: 0; transform: translateY(-6px) } to { opacity: 1; transform: none } }
        @keyframes float { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
        @media (max-aspect-ratio: 1/1) {
          .qr-stack { flex-direction: column !important; align-items: center !important; }
          .qr-bubbles { align-items: center !important; margin-bottom: 0 !important; }
        }
        .num { font-variant-numeric: tabular-nums; }
        .cd-neon { display: flex; justify-content: center; gap: 14px; margin-top: 10px; }
        .cd-neon .cd-u { display: grid; justify-items: center; gap: 3px; }
        .cd-neon .cd-n { font-weight: 800; font-size: 1.5em; letter-spacing: -0.02em; }
        .cd-neon .cd-l { font-size: 0.5em; letter-spacing: 0.16em; text-transform: uppercase; opacity: 0.7; }
      `}</style>
      <canvas ref={glRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />

      {[1, 2, 3].map(slot => (
        <div
          key={slot}
          ref={el => { timerRefs.current[slot] = el }}
          style={{
            position: 'absolute', left: 0, top: 0, opacity: 0, transition: 'opacity .3s',
            width: 'clamp(52px, 4.6vw, 76px)', aspectRatio: '1', borderRadius: '50%', ...glass,
            display: 'grid', placeItems: 'center', pointerEvents: 'none',
          }}
        >
          <svg viewBox="0 0 64 64" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
            <circle cx="32" cy="32" r={RING_R} fill="none" stroke="rgba(29,26,22,0.08)" strokeWidth="3" />
            <circle
              data-ring cx="32" cy="32" r={RING_R} fill="none" strokeWidth="3" strokeLinecap="round"
              strokeDasharray={RING_C} style={{ transition: 'stroke-dashoffset 1s linear, stroke .4s' }}
            />
          </svg>
          <span data-num className="num" style={{ fontWeight: 700, fontSize: 'clamp(15px, 1.5vw, 24px)', letterSpacing: '-0.02em' }} />
          <span style={{
            position: 'absolute', top: -4, right: -4, width: '28%', aspectRatio: '1', borderRadius: '50%',
            background: PLAYER_COLORS[slot], border: '2px solid #fffdf8',
          }} />
        </div>
      ))}

      <div style={{ position: 'absolute', top: edge, left: edge, display: 'flex', gap: 10 }}>
        {chips.map(c => (
          <div key={c.slot} style={{
            ...glass, borderRadius: 999, padding: '8px 14px 8px 10px', display: 'flex', alignItems: 'center', gap: 10,
            animation: 'chipIn .4s ease-out', fontSize: 'clamp(12px, 1vw, 15px)',
          }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: PLAYER_COLORS[c.slot], boxShadow: `0 0 12px ${PLAYER_COLORS[c.slot]}` }} />
            <span style={{ fontWeight: 600 }}>{c.name}</span>
            <span className="num" style={{ fontWeight: 700, background: INK, color: '#fff', borderRadius: 999, padding: '2px 9px', fontSize: '0.85em' }}>{c.score}</span>
          </div>
        ))}
      </div>

      {queue > 0 && (
        <div style={{
          position: 'absolute', top: edge, right: edge, ...glass, borderRadius: 999, padding: '8px 16px',
          fontSize: 'clamp(12px, 1vw, 15px)', fontWeight: 600,
        }}>
          <span className="num">{queue}</span> <span style={{ color: MUTED, fontWeight: 500 }}>en attente</span>
        </div>
      )}

      {/* Neon style: QR sitting on the ball pile, with speech bubbles beside it */}
      {LOOK === 'neon' && closed && (
        <div style={{ ...bubble, position: 'absolute', left: '50%', bottom: 'clamp(40px, 13vh, 140px)', transform: 'translateX(-50%)', fontSize: 'clamp(14px, 1.3vw, 22px)', padding: '14px 26px' }}>
          {closed.title} {closed.em}
          {campaign!.state === 'upcoming' && <Countdown to={campaign!.startsAt} className="cd-neon" />}
        </div>
      )}

      {LOOK === 'neon' && live && <div className="qr-stack" style={{
        position: 'absolute', left: '50%', bottom: 'clamp(40px, 13vh, 140px)', transform: 'translateX(-50%)',
        display: 'flex', alignItems: 'flex-end', gap: 'clamp(8px, 1.2vw, 18px)', pointerEvents: 'none',
      }}>
        <div className="qr-bubbles" style={{
          display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 'clamp(6px, 0.8vw, 12px)',
          marginBottom: 'clamp(30px, 5vh, 70px)', animation: 'float 5s ease-in-out infinite',
        }}>
          <div style={bubble}>Scannez le QR<br />pour lancer la partie</div>
          <div style={bubble}>Jusqu'à 3 joueurs · sans appli<br />Attrapez une balle, gagnez un cadeau</div>
        </div>
        <div style={{
          background: 'linear-gradient(160deg, rgba(255,255,255,0.55), rgba(255,255,255,0.25))', borderRadius: 'clamp(14px, 1.6vw, 24px)', padding: 'clamp(7px, 0.8vw, 12px)',
          backdropFilter: 'blur(18px) saturate(180%)', WebkitBackdropFilter: 'blur(18px) saturate(180%)', border: '1px solid rgba(255,255,255,0.7)',
          boxShadow: '0 16px 50px rgba(40, 10, 80, 0.4), inset 0 1px 0 rgba(255,255,255,0.9)',
        }}>
          <div style={{ background: '#fff', borderRadius: 'clamp(8px, 1vw, 14px)', padding: 'clamp(6px, 0.6vw, 10px)' }}>
            {qr && <img src={qr} alt="QR code pour jouer" style={{ width: 'clamp(80px, 8.5vw, 142px)', height: 'clamp(80px, 8.5vw, 142px)', display: 'block' }} />}
          </div>
        </div>
      </div>}

      {win && (
        <div style={{
          position: 'absolute', top: `calc(${edge} + 56px)`, left: '50%', transform: 'translateX(-50%)',
          ...glass, background: 'rgba(255, 252, 247, 0.78)', borderRadius: 999, padding: '10px 22px 10px 10px',
          display: 'flex', alignItems: 'center', gap: 14, animation: 'pop .5s cubic-bezier(.2,.8,.2,1)',
        }}>
          <div style={{
            width: 40, height: 40, borderRadius: '50%',
            background: `radial-gradient(circle at 32% 28%, #fff 0%, ${win.prize?.color ?? '#ccc'} 42%, rgba(0,0,0,0.25) 115%)`,
          }} />
          <div>
            <div style={{ fontWeight: 800, fontSize: 20, letterSpacing: '-0.02em' }}>
              {win.gift ? `${win.name ?? `Joueur ${win.slot}`} gagne : ${win.gift.name}` : `${win.name ?? `Joueur ${win.slot}`} : pas de chance`}
            </div>
            <div style={{ color: MUTED, fontSize: 13 }}>{win.gift ? 'Félicitations !' : 'Retentez votre chance !'}</div>
          </div>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: PLAYER_COLORS[win.slot], marginLeft: 4 }} />
        </div>
      )}
    </div>
  )
}
