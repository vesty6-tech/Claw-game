export interface Sphere { x: number; y: number; z: number; r: number }

const GRAVITY = 70
const ITERATIONS = 4
const SUBSTEPS = 2
const MAX_SPEED = 35

// Position-based sphere stacking: integrate, resolve overlaps, derive velocity from displacement.
export class BallWorld {
  readonly R = 1
  n = 0
  readonly ids: Int32Array
  readonly color: Int32Array
  readonly kinematic: Uint8Array
  readonly px: Float32Array; readonly py: Float32Array; readonly pz: Float32Array
  readonly vx: Float32Array; readonly vy: Float32Array; readonly vz: Float32Array
  private ox: Float32Array; private oy: Float32Array; private oz: Float32Array
  private next: Int32Array
  private head = new Int32Array(1)
  private gx = 1; private gy = 1; private gz = 1
  w = 10; h = 10; d = 8
  corner = 0

  constructor(readonly cap: number) {
    this.ids = new Int32Array(cap); this.color = new Int32Array(cap); this.kinematic = new Uint8Array(cap)
    this.px = new Float32Array(cap); this.py = new Float32Array(cap); this.pz = new Float32Array(cap)
    this.vx = new Float32Array(cap); this.vy = new Float32Array(cap); this.vz = new Float32Array(cap)
    this.ox = new Float32Array(cap); this.oy = new Float32Array(cap); this.oz = new Float32Array(cap)
    this.next = new Int32Array(cap)
  }

  setBounds(w: number, h: number, d: number, corner = 0) {
    this.w = w; this.h = h; this.d = d; this.corner = corner
    const cell = 2 * this.R
    this.gx = Math.max(1, Math.ceil(w / cell)); this.gy = Math.max(1, Math.ceil(h / cell)); this.gz = Math.max(1, Math.ceil(d / cell))
    this.head = new Int32Array(this.gx * this.gy * this.gz)
  }

  clear() { this.n = 0 }

  add(id: number, color: number, x: number, y: number, z: number) {
    if (this.n >= this.cap) return -1
    const i = this.n++
    this.ids[i] = id; this.color[i] = color; this.kinematic[i] = 0
    this.px[i] = x; this.py[i] = y; this.pz[i] = z
    this.vx[i] = 0; this.vy[i] = 0; this.vz[i] = 0
    return i
  }

  indexOf(id: number) {
    for (let i = 0; i < this.n; i++) if (this.ids[i] === id) return i
    return -1
  }

  removeAt(i: number) {
    const last = --this.n
    if (i === last) return
    this.ids[i] = this.ids[last]; this.color[i] = this.color[last]; this.kinematic[i] = this.kinematic[last]
    this.px[i] = this.px[last]; this.py[i] = this.py[last]; this.pz[i] = this.pz[last]
    this.vx[i] = this.vx[last]; this.vy[i] = this.vy[last]; this.vz[i] = this.vz[last]
  }

  // Swap identities (id + color) of two balls without moving them.
  swapIdentity(a: number, b: number) {
    const id = this.ids[a]; this.ids[a] = this.ids[b]; this.ids[b] = id
    const c = this.color[a]; this.color[a] = this.color[b]; this.color[b] = c
  }

  // Highest ball surface within `radius` of the vertical axis through (x, z).
  surfaceUnder(x: number, z: number, radius: number) {
    let top = 0
    for (let i = 0; i < this.n; i++) {
      if (this.kinematic[i]) continue
      const dx = this.px[i] - x, dz = this.pz[i] - z
      if (dx * dx + dz * dz < radius * radius) top = Math.max(top, this.py[i] + this.R)
    }
    return top
  }

  step(dt: number, colliders: Sphere[]) {
    const h = Math.min(dt, 1 / 30) / SUBSTEPS
    for (let s = 0; s < SUBSTEPS; s++) this.substep(h, colliders)
  }

  private substep(h: number, colliders: Sphere[]) {
    const { n, px, py, pz, vx, vy, vz, ox, oy, oz, kinematic } = this
    for (let i = 0; i < n; i++) {
      ox[i] = px[i]; oy[i] = py[i]; oz[i] = pz[i]
      if (kinematic[i]) continue
      vy[i] -= GRAVITY * h
      px[i] += vx[i] * h; py[i] += vy[i] * h; pz[i] += vz[i] * h
    }

    for (let it = 0; it < ITERATIONS; it++) {
      this.solvePairs()
      this.solveColliders(colliders)
      this.solveWalls()
    }

    for (let i = 0; i < n; i++) {
      if (kinematic[i]) { vx[i] = vy[i] = vz[i] = 0; continue }
      let nvx = (px[i] - ox[i]) / h, nvy = (py[i] - oy[i]) / h, nvz = (pz[i] - oz[i]) / h
      const sp2 = nvx * nvx + nvy * nvy + nvz * nvz
      if (sp2 > MAX_SPEED * MAX_SPEED) {
        const k = MAX_SPEED / Math.sqrt(sp2); nvx *= k; nvy *= k; nvz *= k
      }
      // Rolling friction; extra damping at low speed lets the pile come to rest.
      const damp = sp2 < 0.04 ? 0.94 : 0.995
      vx[i] = nvx * damp; vy[i] = nvy * damp; vz[i] = nvz * damp
    }
  }

  private cellOf(i: number) {
    const cx = Math.min(this.gx - 1, Math.max(0, Math.floor((this.px[i] + this.w / 2) / 2)))
    const cy = Math.min(this.gy - 1, Math.max(0, Math.floor(this.py[i] / 2)))
    const cz = Math.min(this.gz - 1, Math.max(0, Math.floor((this.pz[i] + this.d / 2) / 2)))
    return [cx, cy, cz] as const
  }

  private solvePairs() {
    const { n, px, py, pz, kinematic, head, next, gx, gy, gz } = this
    head.fill(-1)
    for (let i = 0; i < n; i++) {
      const [cx, cy, cz] = this.cellOf(i)
      const c = (cy * gz + cz) * gx + cx
      next[i] = head[c]; head[c] = i
    }
    const minD = 2 * this.R, minD2 = minD * minD
    for (let i = 0; i < n; i++) {
      const [cx, cy, cz] = this.cellOf(i)
      for (let dy = -1; dy <= 1; dy++) {
        const yy = cy + dy; if (yy < 0 || yy >= gy) continue
        for (let dz = -1; dz <= 1; dz++) {
          const zz = cz + dz; if (zz < 0 || zz >= gz) continue
          for (let dx = -1; dx <= 1; dx++) {
            const xx = cx + dx; if (xx < 0 || xx >= gx) continue
            for (let j = head[(yy * gz + zz) * gx + xx]; j !== -1; j = next[j]) {
              if (j <= i) continue
              const ex = px[j] - px[i], ey = py[j] - py[i], ez = pz[j] - pz[i]
              const d2 = ex * ex + ey * ey + ez * ez
              if (d2 >= minD2 || d2 < 1e-8) continue
              const d = Math.sqrt(d2)
              const pen = minD - d
              const nx = ex / d, ny = ey / d, nz = ez / d
              const ki = kinematic[i], kj = kinematic[j]
              if (ki && kj) continue
              const wi = ki ? 0 : kj ? 1 : 0.5
              const wj = kj ? 0 : ki ? 1 : 0.5
              px[i] -= nx * pen * wi; py[i] -= ny * pen * wi; pz[i] -= nz * pen * wi
              px[j] += nx * pen * wj; py[j] += ny * pen * wj; pz[j] += nz * pen * wj
            }
          }
        }
      }
    }
  }

  private solveColliders(colliders: Sphere[]) {
    const { n, px, py, pz, kinematic, R } = this
    for (const c of colliders) {
      const minD = c.r + R
      for (let i = 0; i < n; i++) {
        if (kinematic[i]) continue
        const ex = px[i] - c.x, ey = py[i] - c.y, ez = pz[i] - c.z
        const d2 = ex * ex + ey * ey + ez * ez
        if (d2 >= minD * minD) continue
        const d = Math.sqrt(d2) || 1e-4
        const pen = minD - d
        px[i] += (ex / d) * pen; py[i] += (ey / d) * pen; pz[i] += (ez / d) * pen
      }
    }
  }

  // Keep ball centres inside the box shrunk by R. With rounded corners that region is
  // a smaller box (the core) grown by (corner - R): clamp to the core, then cap the offset.
  private solveWalls() {
    const { n, px, py, pz, kinematic, R } = this
    const rr = Math.max(R, this.corner)
    const grow = rr - R
    const ax = this.w / 2 - rr, ay = this.h / 2 - rr, az = this.d / 2 - rr
    const cy = this.h / 2
    for (let i = 0; i < n; i++) {
      if (kinematic[i]) continue
      const x = px[i], y = py[i] - cy, z = pz[i]
      const qx = Math.max(-ax, Math.min(ax, x))
      const qy = Math.max(-ay, Math.min(ay, y))
      const qz = Math.max(-az, Math.min(az, z))
      const dx = x - qx, dy = y - qy, dz = z - qz
      const len2 = dx * dx + dy * dy + dz * dz
      if (len2 <= grow * grow) continue
      const k = grow / Math.sqrt(len2)
      px[i] = qx + dx * k; py[i] = qy + dy * k + cy; pz[i] = qz + dz * k
    }
  }
}
