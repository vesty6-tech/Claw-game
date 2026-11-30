import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { CampaignState, GameType } from './types'

// ---------- icons (1.5px strokes, 16px box)
const P: Record<string, ReactNode> = {
  plus: <path d="M8 3v10M3 8h10" />,
  search: <><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14" /></>,
  copy: <><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 5.5V3.5A1 1 0 0 0 9.5 2.5h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" /></>,
  check: <path d="M3 8.5 6.5 12 13 4.5" />,
  ext: <><path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5" /><path d="M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" /></>,
  down: <><path d="M8 2.5v8M4.5 7 8 10.5 11.5 7" /><path d="M2.5 13.5h11" /></>,
  edit: <><path d="M10.5 2.5 13.5 5.5 6 13H3v-3z" /></>,
  dup: <><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M2.5 10.5v-7a1 1 0 0 1 1-1h7" /><path d="M9.5 7.5v4M7.5 9.5h4" /></>,
  archive: <><rect x="2" y="3" width="12" height="3" rx=".8" /><path d="M3 6v6.5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6M6.5 9h3" /></>,
  trash: <path d="M3 4.5h10M6.5 4.5V3a.5.5 0 0 1 .5-.5h2a.5.5 0 0 1 .5.5v1.5M4.5 4.5l.6 8.4a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.4" />,
  up: <path d="M4 10 8 6l4 4" />,
  dn: <path d="M4 6l4 4 4-4" />,
  left: <path d="M10 3.5 5.5 8 10 12.5" />,
  right: <path d="M6 3.5 10.5 8 6 12.5" />,
  cal: <><rect x="2.5" y="3.5" width="11" height="10" rx="1.2" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" /></>,
  eye: <><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="2" /></>,
  eyeOff: <><path d="M2 2l12 12M6.6 6.6a2 2 0 0 0 2.8 2.8M4.2 4.4C2.6 5.6 1.5 8 1.5 8S4 12.5 8 12.5c1.3 0 2.4-.4 3.4-1M7 3.6c.3 0 .7-.1 1-.1 4 0 6.5 4.5 6.5 4.5s-.6 1.1-1.6 2.3" /></>,
  out: <><path d="M6 13.5H3.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1H6M10.5 11 13.5 8l-3-3M13.5 8H6" /></>,
  gift: <><rect x="2.5" y="6" width="11" height="7.5" rx="1" /><path d="M1.5 4h13v2h-13zM8 4v9.5M8 4C6.5 1.5 4 2 4.5 3.5S8 4 8 4zM8 4c1.5-2.5 4-2 3.5-.5S8 4 8 4z" /></>,
  screen: <><rect x="1.5" y="2.5" width="13" height="8.5" rx="1" /><path d="M5.5 14h5M8 11v3" /></>,
  phone: <><rect x="4.5" y="1.5" width="7" height="13" rx="1.5" /><path d="M7 12.5h2" /></>,
  claw: <><path d="M8 1.5v4M8 5.5 4.6 8.9a1.6 1.6 0 0 0 0 2.2l1.1 1.1M8 5.5l3.4 3.4a1.6 1.6 0 0 1 0 2.2l-1.1 1.1" /><circle cx="8" cy="12.6" r="1.3" /></>,
  slice: <><path d="M3.6 12.9A4.6 4.6 0 0 1 9.9 5.1z" /><path d="M6.1 14.4a4.6 4.6 0 0 0 6.3-7.8z" /><path d="M1.8 14.2 14.2 1.8" /></>,
  qr: <><rect x="2" y="2" width="4.5" height="4.5" /><rect x="9.5" y="2" width="4.5" height="4.5" /><rect x="2" y="9.5" width="4.5" height="4.5" /><path d="M9.5 9.5h2v2M14 9.5v4.5h-4.5M11.5 14v-2" /></>,
}
export function Icon({ name, size = 16, label }: { name: keyof typeof P | string; size?: number; label?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}>
      {P[name]}
    </svg>
  )
}

// ---------- state badge
export const STATE_LABEL: Record<CampaignState, string> = {
  draft: 'Brouillon', upcoming: 'À venir', live: 'En cours', ended: 'Terminée', archived: 'Archivée',
}
export function StateBadge({ state }: { state: CampaignState }) {
  return <span className={`badge ${state}`}><i aria-hidden="true" />{STATE_LABEL[state]}</span>
}

// ---------- game type
export const GAME_LABEL: Record<GameType, string> = { claw: 'Pince', slice: 'Éclats' }
/** Older servers may not send gameType yet: anything unknown is the claw. */
export const gameOf = (g: unknown): GameType => (g === 'slice' ? 'slice' : 'claw')
export function GameBadge({ game }: { game: GameType }) {
  return <span className={`badge game ${game}`} title={`Jeu : ${GAME_LABEL[game]}`}><Icon name={game} size={13} />{GAME_LABEL[game]}</span>
}

// ---------- toggle
export function Toggle({ checked, onChange, label, disabled, hideLabel }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; hideLabel?: boolean
}) {
  return (
    <label className="toggle">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} aria-label={hideLabel ? label : undefined} />
      <span className="tr" aria-hidden="true" />
      {!hideLabel && <span>{label}</span>}
    </label>
  )
}

// ---------- field wrapper: label + control + hint/error, ids wired for a11y
export function Field({ label, hint, error, children, className }: {
  label: string; hint?: ReactNode; error?: string; className?: string
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode
}) {
  const id = useId()
  const descId = hint || error ? `${id}-d` : undefined
  return (
    <div className={`field ${className ?? ''}`}>
      <label className="lbl" htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': descId })}
      {error ? <span className="ferr" id={descId} role="alert">{error}</span> : hint ? <span className="hint" id={descId}>{hint}</span> : null}
    </div>
  )
}

// ---------- toasts
interface ToastItem { id: number; text: string; kind: 'ok' | 'err' }
const ToastCtx = createContext<(text: string, kind?: 'ok' | 'err') => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const n = useRef(0)
  const push = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = ++n.current
    setItems(xs => [...xs.slice(-2), { id, text, kind }])
    setTimeout(() => setItems(xs => xs.filter(x => x.id !== id)), kind === 'err' ? 5000 : 2600)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map(t => (
          <div key={t.id} className={`toast ${t.kind === 'err' ? 'err' : ''}`}>
            {t.kind === 'ok' && <Icon name="check" />}{t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

// ---------- confirm dialog
export function Confirm({ title, body, confirmLabel, danger, onConfirm, onCancel, busy }: {
  title: string; body: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean
  onConfirm: () => void; onCancel: () => void
}) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onCancel])
  return (
    <div className="dlg-back" onMouseDown={e => { if (e.target === e.currentTarget) onCancel() }}>
      <div className="dlg card" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t">
        <h2 id="dlg-t">{title}</h2>
        <p>{body}</p>
        <div className="acts">
          <button type="button" className="btn ghost" onClick={onCancel}>Annuler</button>
          <button type="button" ref={ref} className={`btn ${danger ? 'danger' : 'primary'}`} onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}

export function Loading({ label = 'Chargement…' }: { label?: string }) {
  return <div className="loading" role="status"><span className="spin" aria-hidden="true" />{label}</div>
}

// ---------- helpers
export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true } catch { /* fall through */ }
  const ta = document.createElement('textarea')
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'
  document.body.appendChild(ta); ta.select()
  const ok = document.execCommand('copy')
  ta.remove()
  return ok
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Debounced value (search boxes). */
export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}
