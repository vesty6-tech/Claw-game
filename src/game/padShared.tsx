import { useEffect, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { PLATE_CSS, type Auth } from './Signup'

// Phone pad pieces shared by the claw pad and the Éclats pad: the porcelain shell CSS,
// jewel colours, the player's sign-up and gifts kept per campaign, the result / limit /
// queue cards shown in the dial, and the press-and-hold button.

export const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin
export const TURN_DURATION = 25
export const RING_R = 44
export const RING_C = 2 * Math.PI * RING_R
export const DEFAULT_ACCENT = '#1C1A17' // onyx, before a slot is assigned

// Jewel tones: 1 rubis, 2 saphir, 3 émeraude.
export const PLAYER_COLORS: Record<number, string> = { 1: '#A8343A', 2: '#2C5491', 3: '#2B7457' }
export const JEWEL_NAMES: Record<number, string> = { 1: 'Rubis', 2: 'Saphir', 3: 'Émeraude' }

export interface Gift { name: string; description: string }
export interface Result { gift: Gift | null; claimCode: string | null; color: string }
export type LimitReason = 'won' | 'total' | 'daily'
export interface WonGift { name: string; claimCode: string; redeemedAt?: string | null }

export const PAD_CSS = PLATE_CSS + `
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
export const LEGACY_KEY = 'claw.player'
export const authKey = (slug: string) => `claw.player.${slug}`
export const winsKey = (slug: string) => `claw.wins.${slug}`

export function readJson<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null }
}
export function writeJson(key: string, v: unknown) {
  try {
    if (v == null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(v))
  } catch { /* private mode: the player signs up again next visit */ }
}

export function readAuth(slug: string): Auth | null {
  // Phones signed up before campaigns existed were imported into digital-bike with their token.
  const v = readJson<Auth>(authKey(slug)) ?? (slug === 'digital-bike' ? readJson<Auth>(LEGACY_KEY) : null)
  return v && typeof v.token === 'string' && typeof v.firstName === 'string' ? v : null
}

export function readWins(slug: string): WonGift[] {
  const v = readJson<WonGift[]>(winsKey(slug))
  return Array.isArray(v) ? v.filter(w => w && typeof w.name === 'string' && typeof w.claimCode === 'string') : []
}

export const ballStyle = (color: string, size: number): CSSProperties => ({
  width: size, height: size, borderRadius: '50%', margin: '0 auto',
  background: `radial-gradient(circle at 33% 27%, rgba(255,255,255,.85), rgba(255,255,255,0) 46%), radial-gradient(circle at 66% 78%, rgba(0,0,0,.3), rgba(0,0,0,0) 62%), ${color}`,
  boxShadow: '0 0 0 4px #FBF8F2, 0 0 0 5px #B08D57, 0 18px 28px -14px rgba(60,45,25,.55)',
})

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
export function HoldButton({ className, style, disabled, label, onDown, onUp, children }: HoldButtonProps) {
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

// ── Dial cards shared by both pads (same markup as the claw pad always had). ──

/** Sticky gift card with the claim code; stays until OK. */
export function GiftCard({ result, onDismiss }: { result: Result; onDismiss: () => void }) {
  return (
    <div key="win" style={{ animation: 'flash .5s cubic-bezier(.2,.7,.2,1) both', width: '100%' }}>
      <div style={{ ...ballStyle(result.color, 46), marginBottom: 14 }} />
      <div className="serif" style={{ fontSize: 44, lineHeight: 1, fontStyle: 'italic' }}>Gagné !</div>
      <div className="serif" style={{ fontSize: 24, lineHeight: 1.1, marginTop: 8, overflowWrap: 'anywhere' }}>{result.gift?.name}</div>
      <div className="rule" style={{ margin: '12px auto' }} />
      {result.claimCode && <div className="code num" aria-label={`Code ${result.claimCode.split('').join(' ')}`}>{result.claimCode}</div>}
      <div className="sub" style={{ fontSize: 13, marginTop: 9 }}>Présentez ce code au stand</div>
      <button type="button" className="btn pill ok" onClick={onDismiss}>OK</button>
    </div>
  )
}

export function MissCard({ color }: { color: string }) {
  return (
    <div key="miss" style={{ animation: 'flash .5s cubic-bezier(.2,.7,.2,1) both' }}>
      <div style={{ ...ballStyle(color, 64), marginBottom: 20 }} />
      <div className="serif" style={{ fontSize: 40, lineHeight: 1, fontStyle: 'italic' }}>Pas de chance</div>
      <div className="rule" />
      <div className="k">Cette fois · retente ta chance</div>
    </div>
  )
}

export function GainsCard({ wins, footer }: { wins: WonGift[]; footer: ReactNode }) {
  return (
    <div key="gains" className="fade" style={{ width: '100%', display: 'grid', gap: 8 }}>
      <div className="k">Mes gains</div>
      <div className="sub" style={{ fontSize: 12.5, marginTop: -2 }}>Présentez ces codes au stand</div>
      <div className="gains">
        {wins.length === 0 && <div className="sub" style={{ textAlign: 'center' }}>Aucun gain pour le moment</div>}
        {wins.map(w => (
          <div key={w.claimCode} className={`gain${w.redeemedAt ? ' done' : ''}`}>
            <span className="gain-name">{w.name}</span>
            {w.redeemedAt ? <span className="gain-done">Remis</span> : <b className="num gain-code">{w.claimCode}</b>}
          </div>
        ))}
      </div>
      <div className="sub" style={{ fontSize: 12 }}>{footer}</div>
    </div>
  )
}

/** `hint` tells where the gains are (« touche B » on the claw pad). */
export function LimitCard({ limit, wins, hint }: { limit: LimitReason; wins: WonGift[]; hint: string }) {
  const copy = limit === 'won'
    ? { k: 'Un lot par personne', a: 'Lot', em: 'gagné', b: ' !', sub: 'Ta participation est terminée. Présente ton code au stand.' }
    : limit === 'total'
      ? { k: 'Parties terminées', a: 'Merci d’avoir', em: 'joué', b: ' !', sub: 'Tu as joué toutes tes parties.' }
      : { k: 'Limite du jour', a: 'À', em: 'demain', b: ' !', sub: "Tu as joué toutes tes parties pour aujourd'hui." }
  return (
    <div key="limit" className="fade">
      <div className="k">{copy.k}</div>
      <div className="serif" style={{ fontSize: 38, lineHeight: 1.05, margin: '14px 0 0' }}>{copy.a} <em>{copy.em}</em>{copy.b}</div>
      <div className="rule" />
      <div className="sub">{copy.sub}</div>
      {wins.length > 0 && <div className="k" style={{ marginTop: 12 }}>{wins.length} gain{wins.length > 1 ? 's' : ''} · {hint}</div>}
    </div>
  )
}

export function ConnectingCard() {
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

export function WaitingCard({ position, total }: { position: number; total: number }) {
  return (
    <div key="wait" className="fade">
      <div className="k">File d'attente</div>
      <div className="serif num" style={{ fontSize: 108, fontWeight: 500, lineHeight: 1, margin: '14px 0 2px' }}>
        {position || '…'}
      </div>
      <div className="sub">
        {position <= 1 ? 'Tu es le prochain' : `sur ${total} en attente`}
      </div>
      <div className="rule" />
      <div className="k" style={{ animation: 'pulse 2.4s ease-in-out infinite' }}>On t'appelle bientôt</div>
    </div>
  )
}

export function TimeUpCard({ wins, sub, hint }: { wins: WonGift[]; sub: string; hint: string }) {
  return (
    <div key="up" className="fade">
      <div className="k" style={{ color: '#A8343A' }}>Fin du tour</div>
      <div className="serif" style={{ fontSize: 42, lineHeight: 1.05, margin: '14px 0 0' }}>Temps <em>écoulé</em></div>
      <div className="rule" />
      <div className="sub">{sub}</div>
      {wins.length > 0 && <div className="k" style={{ marginTop: 12 }}>{wins.length} gain{wins.length > 1 ? 's' : ''} · {hint}</div>}
    </div>
  )
}
