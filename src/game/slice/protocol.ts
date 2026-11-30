// Éclats wire protocol (see the shared contract). Field: x ∈ [0,1] left→right,
// y ∈ [0,1] bottom→top; radii are in stage-height units (the server tests hits in
// (x·16/9, y) space), velocities in field units per second, times in server ms.

export type SliceKind = 'pearl' | 'gold' | 'chrome' | 'champagne' | 'joyau' | 'onyx'

export interface SliceObject { id: string | number; kind: SliceKind; x0: number; y0: number; vx: number; vy: number; r: number; t0: number }
export interface SliceConfig { G: number; roundSeconds: number; slashSpeed: number; now: number }
export interface SlicePlayer { slot: number; name?: string; score: number; combo?: number; timeLeft: number }
export interface SliceState { players: SlicePlayer[]; playerCount: number; queueLength: number }
export interface SliceHit { id: string | number; slot: number; kind: SliceKind; points: number; x: number; y: number; angle: number; t: number }
export interface BladeSample { slot: number; x: number; y: number; t: number }
export interface SliceWin { slot: number; name?: string; score: number; gift: { name: string } | null }

/** The TV stage keeps this aspect ratio (letterboxed when the window does not). */
export const STAGE_ASPECT = 16 / 9
export const DEFAULT_G = 1.1
export const DEFAULT_ROUND_SECONDS = 40

export const PLAYER_COLORS: Record<number, string> = { 1: '#A8343A', 2: '#2C5491', 3: '#2B7457' }

/** Position at server time `t` (ms), from the contract's parabola. */
export function positionAt(o: SliceObject, t: number, G: number) {
  const dt = (t - o.t0) / 1000
  return { x: o.x0 + o.vx * dt, y: o.y0 + o.vy * dt - 0.5 * G * dt * dt, vx: o.vx, vy: o.vy - G * dt }
}

/** Past its apex and fully below the bottom edge. */
export function expired(o: SliceObject, t: number, G: number) {
  const p = positionAt(o, t, G)
  return p.vy < 0 && p.y < -o.r
}
