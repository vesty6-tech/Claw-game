// Éclats (slice game): physics and slash geometry, pure and unit-testable.
//
// Wire coordinates are normalised: x ∈ [0,1] left→right, y ∈ [0,1] bottom→top, velocities in
// normalised units per second. The stage is 16:9 and every length (radius, slash speed,
// anti-teleport threshold) is measured in stage heights, so geometry runs in the
// aspect-corrected space X = x·16/9, Y = y.

export const ASPECT = 16 / 9
/** Gravity, in stage heights / s² (y is already in stage heights). */
export const G = 1.6
/** Minimum blade speed for a segment to cut, in stage heights / s. */
export const SLASH_SPEED = 1.2
/** Extra reach added to an object's radius, in stage heights. */
export const HIT_TOLERANCE = 0.01
/** A segment longer than this (stage heights) is a reposition, never a cut (anti-teleport). */
export const MAX_SEGMENT = 0.5
/** Samples closer together than this are dropped (rate limit). */
export const MIN_SAMPLE_MS = 12
export const AIM_MIN = -0.1
export const AIM_MAX = 1.1

export type SliceKind = 'pearl' | 'gold' | 'chrome' | 'champagne' | 'joyau' | 'onyx'
export const NORMAL_KINDS: SliceKind[] = ['pearl', 'gold', 'chrome', 'champagne']

export interface SliceObject {
  id: number
  kind: SliceKind
  x0: number
  y0: number
  vx: number
  vy: number
  /** Radius in stage heights. */
  r: number
  /** Server ms at which the object is at (x0, y0). */
  t0: number
}

export interface AimSample { x: number; y: number; t: number }

export function positionAt(o: SliceObject, t: number, g = G) {
  const dt = (t - o.t0) / 1000
  return { x: o.x0 + o.vx * dt, y: o.y0 + o.vy * dt - 0.5 * g * dt * dt }
}

/** Fallen back below the bottom edge after its apex. */
export function isGone(o: SliceObject, t: number, g = G) {
  const dt = (t - o.t0) / 1000
  return dt > o.vy / g && positionAt(o, t, g).y < -o.r
}

/** Distance from point P to segment AB, all in aspect-corrected space. */
function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  const u = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
  return Math.hypot(px - (ax + u * dx), py - (ay + u * dy))
}

export interface SlashHit { object: SliceObject; x: number; y: number }

/**
 * Objects cut by the blade moving from `prev` to `cur`, tested at time `cur.t` (the server's
 * current time). Returns null when the segment is not a slash: too slow, a reposition (longer
 * than MAX_SEGMENT), or no time elapsed. `angle` is the slash direction in radians, on screen
 * (aspect-corrected, y up).
 */
export function findSlashHits(prev: AimSample, cur: AimSample, objects: Iterable<SliceObject>, g = G) {
  const ax = prev.x * ASPECT, ay = prev.y, bx = cur.x * ASPECT, by = cur.y
  const len = Math.hypot(bx - ax, by - ay)
  const secs = (cur.t - prev.t) / 1000
  if (secs <= 0 || len > MAX_SEGMENT || len / secs < SLASH_SPEED) return null
  const hits: SlashHit[] = []
  for (const o of objects) {
    if (cur.t < o.t0 || isGone(o, cur.t, g)) continue
    const pos = positionAt(o, cur.t, g)
    if (distToSegment(pos.x * ASPECT, pos.y, ax, ay, bx, by) <= o.r + HIT_TOLERANCE) hits.push({ object: o, ...pos })
  }
  return { hits, angle: Math.atan2(by - ay, bx - ax) }
}

/** Clamp a phone's aim to [AIM_MIN, AIM_MAX]; null when not a finite number. */
export function clampAim(v: unknown) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(AIM_MAX, Math.max(AIM_MIN, v)) : null
}

// ---- Spawning ----

const rand = (a: number, b: number, r: () => number) => a + (b - a) * r()

/**
 * A sphere tossed up from just below the bottom edge, peaking between 55 % and 92 % of the
 * stage height, drifting towards the middle. Air time ≈ 1.8–2.2 s with G = 1.6.
 */
export function tossObject(id: number, kind: SliceKind, t0: number, r: () => number = Math.random, g = G): SliceObject {
  const radius = kind === 'joyau' ? 0.045 : kind === 'onyx' ? 0.04 : rand(0.035, 0.05, r)
  const x0 = rand(0.12, 0.88, r)
  const y0 = -radius
  const apex = rand(0.55, 0.92, r)
  const vy = Math.sqrt(2 * g * (apex - y0))
  const tApex = vy / g
  const xApex = Math.min(0.85, Math.max(0.15, x0 + rand(-0.25, 0.25, r)))
  return { id, kind, x0, y0, vx: (xApex - x0) / tApex, vy, r: radius, t0 }
}
