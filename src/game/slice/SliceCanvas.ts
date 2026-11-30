import { ServerClock } from './clock'
import { DEFAULT_G, PLAYER_COLORS, positionAt, expired, type BladeSample, type SliceConfig, type SliceHit, type SliceKind, type SliceObject } from './protocol'

type Fragment = { kind: SliceKind; x: number; y: number; r: number; angle: number; t: number; slot: number }

/** Lightweight 2D renderer. Wire x/y stay normalised; r is always a fraction of stage height. */
export class SliceCanvas {
  private ctx: CanvasRenderingContext2D
  private objects = new Map<SliceObject['id'], SliceObject>()
  private blades: BladeSample[] = []
  private fragments: Fragment[] = []
  private frame = 0
  private w = 1
  private h = 1
  private dpr = 1
  private g = DEFAULT_G
  readonly clock = new ServerClock()

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.resize()
    this.frame = requestAnimationFrame(this.draw)
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect()
    this.w = Math.max(1, width)
    this.h = Math.max(1, height)
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    this.canvas.width = Math.round(this.w * this.dpr)
    this.canvas.height = Math.round(this.h * this.dpr)
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
  }

  configure(c: SliceConfig) { this.g = c.G; this.clock.sample(c.now) }
  spawn(objects: SliceObject[]) { for (const o of objects) this.objects.set(o.id, o) }
  gone(ids: SliceObject['id'][]) { for (const id of ids) this.objects.delete(id) }
  blade(b: BladeSample) { this.blades.push(b) }
  clear() { this.objects.clear(); this.blades = []; this.fragments = [] }
  hit(hit: SliceHit) {
    const obj = this.objects.get(hit.id)
    this.objects.delete(hit.id)
    this.fragments.push({ kind: hit.kind, x: hit.x, y: hit.y, r: obj?.r ?? 0.042, angle: hit.angle, t: hit.t, slot: hit.slot })
  }
  dispose() { cancelAnimationFrame(this.frame); this.clear() }

  private draw = () => {
    const c = this.ctx, w = this.w, h = this.h, now = this.clock.now()
    c.clearRect(0, 0, w, h)
    const paper = c.createLinearGradient(0, 0, w * .2, h)
    paper.addColorStop(0, '#FFFDF8'); paper.addColorStop(.53, '#F6F0E5'); paper.addColorStop(1, '#E8DCC9')
    c.fillStyle = paper; c.fillRect(0, 0, w, h)
    const halo = c.createRadialGradient(w * .52, h * .42, h * .03, w * .52, h * .42, h * .9)
    halo.addColorStop(0, 'rgba(255,255,255,.72)'); halo.addColorStop(1, 'rgba(255,255,255,0)')
    c.fillStyle = halo; c.fillRect(0, 0, w, h)
    // A few stationary cabinet details give scale without competing with the moving objects.
    c.strokeStyle = 'rgba(176,141,87,.17)'; c.lineWidth = 1
    for (let i = 1; i < 7; i++) { const x = w * i / 7; c.beginPath(); c.moveTo(x, h * .14); c.lineTo(x, h * .91); c.stroke() }
    c.fillStyle = 'rgba(176,141,87,.08)'; c.fillRect(0, h * .9, w, h * .1)
    const lip = c.createLinearGradient(0, h * .9, 0, h)
    lip.addColorStop(0, 'rgba(176,141,87,.3)'); lip.addColorStop(.1, 'rgba(255,255,255,.7)'); lip.addColorStop(1, 'rgba(123,89,43,.09)')
    c.fillStyle = lip; c.fillRect(0, h * .9, w, h * .1)

    c.save(); c.beginPath(); c.rect(0, 0, w, h); c.clip()
    for (const [id, o] of this.objects) {
      if (now < o.t0 || expired(o, now, this.g)) { if (expired(o, now, this.g)) this.objects.delete(id); continue }
      const p = positionAt(o, now, this.g)
      this.ball(p.x * w, (1 - p.y) * h, o.r * h, o.kind)
    }
    this.fragments = this.fragments.filter(f => now - f.t < 650)
    for (const f of this.fragments) this.fragment(f, now)
    this.blades = this.blades.filter(b => now - b.t < 280)
    for (const slot of [1, 2, 3]) this.trail(this.blades.filter(b => b.slot === slot), now, PLAYER_COLORS[slot])
    c.restore()

    // Thin porcelain and gold window bezel. Drawn last so flying objects pass behind it.
    c.strokeStyle = '#C4A46F'; c.lineWidth = Math.max(2, h * .006)
    c.strokeRect(h * .012, h * .012, w - h * .024, h - h * .024)
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 2
    c.strokeRect(h * .019, h * .019, w - h * .038, h - h * .038)
    c.strokeStyle = 'rgba(138,106,58,.4)'; c.lineWidth = 1
    c.strokeRect(h * .025, h * .025, w - h * .05, h - h * .05)
    this.frame = requestAnimationFrame(this.draw)
  }

  private ball(x: number, y: number, r: number, kind: SliceKind) {
    const c = this.ctx
    c.save()
    if (kind === 'joyau') {
      c.shadowColor = '#D0A64F'; c.shadowBlur = r * 1.4
      const verts = Array.from({ length: 8 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 4; return [x + Math.cos(a) * r, y + Math.sin(a) * r] as const })
      c.beginPath(); verts.forEach(([vx, vy], i) => i ? c.lineTo(vx, vy) : c.moveTo(vx, vy)); c.closePath()
      const fill = c.createLinearGradient(x - r, y - r, x + r, y + r)
      fill.addColorStop(0, '#FFF5C6'); fill.addColorStop(.38, '#E9C574'); fill.addColorStop(.7, '#AF7930'); fill.addColorStop(1, '#F6DE98')
      c.fillStyle = fill; c.fill(); c.shadowBlur = 0
      c.strokeStyle = '#8C6229'; c.lineWidth = Math.max(1, r * .045); c.stroke()
      for (let i = 0; i < verts.length; i++) {
        const [a, b] = verts[i], [d, e] = verts[(i + 1) % verts.length]
        c.beginPath(); c.moveTo(x, y); c.lineTo(a, b); c.lineTo(d, e); c.closePath()
        c.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,.46)' : i % 3 === 1 ? 'rgba(117,70,15,.14)' : 'rgba(255,238,170,.12)'; c.fill()
      }
      c.beginPath(); c.arc(x, y, r * .17, 0, Math.PI * 2); c.fillStyle = '#FFF4CB'; c.fill()
    } else {
      const tones: Record<Exclude<SliceKind, 'joyau'>, [string, string, string]> = {
        pearl: ['#FFFFFF', '#F2E9DD', '#B6A58D'], gold: ['#FFF4D4', '#D8B16A', '#73502C'],
        chrome: ['#FFFFFF', '#BBC2C7', '#5B6267'], champagne: ['#FFF9E8', '#D8C4A4', '#8D7555'],
        onyx: ['#73716F', '#282725', '#090807'],
      }
      const [hi, mid, dark] = tones[kind]
      const grad = c.createRadialGradient(x - r * .35, y - r * .42, r * .05, x + r * .1, y + r * .15, r * 1.15)
      grad.addColorStop(0, hi); grad.addColorStop(.42, mid); grad.addColorStop(1, dark)
      c.shadowColor = kind === 'onyx' ? 'rgba(30,12,15,.4)' : 'rgba(77,55,28,.28)'
      c.shadowBlur = r * .42; c.shadowOffsetY = r * .17
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = grad; c.fill()
      c.shadowBlur = 0; c.shadowOffsetY = 0
      c.strokeStyle = kind === 'onyx' ? '#A8343A' : 'rgba(255,255,255,.75)'
      c.lineWidth = kind === 'onyx' ? Math.max(2, r * .09) : Math.max(1, r * .04); c.stroke()
      if (kind === 'chrome') {
        c.save(); c.beginPath(); c.arc(x, y, r * .95, 0, Math.PI * 2); c.clip()
        c.fillStyle = 'rgba(255,255,255,.42)'; c.fillRect(x - r, y - r * .53, r * 2, r * .18)
        c.restore()
      }
      if (kind === 'champagne') {
        c.strokeStyle = 'rgba(255,255,255,.3)'; c.lineWidth = Math.max(1, r * .025)
        for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(x - r * .6, y + i * r * .18); c.lineTo(x + r * .65, y + i * r * .18); c.stroke() }
      }
      c.beginPath(); c.ellipse(x - r * .32, y - r * .43, r * .26, r * .12, -.55, 0, Math.PI * 2)
      c.fillStyle = 'rgba(255,255,255,.7)'; c.fill()
    }
    c.restore()
  }

  private fragment(f: Fragment, now: number) {
    const c = this.ctx, age = (now - f.t) / 650, x = f.x * this.w, y = (1 - f.y) * this.h, r = f.r * this.h
    const nx = -Math.sin(f.angle), ny = -Math.cos(f.angle)
    c.save(); c.globalAlpha = Math.max(0, 1 - age)
    for (const side of [-1, 1]) {
      const dx = nx * side * r * age * 1.3, dy = ny * side * r * age * 1.3 + age * age * r * 1.4
      c.save(); c.translate(x + dx, y + dy); c.rotate(-f.angle)
      c.beginPath(); c.rect(-r * 1.2, side < 0 ? -r * 1.2 : 0, r * 2.4, r * 1.2); c.clip()
      c.rotate(f.angle); this.ball(0, 0, r, f.kind); c.restore()
    }
    // Fine dust, deterministic from the hit position; no particle allocations per frame.
    for (let i = 0; i < 12; i++) {
      const a = i * 2.399 + f.x * 19, spread = r * (.45 + (i % 4) * .22) * (1 + age * 2.7)
      c.beginPath(); c.arc(x + Math.cos(a) * spread, y + Math.sin(a) * spread + age * age * r, Math.max(1, r * (i % 3 ? .035 : .06)), 0, Math.PI * 2)
      c.fillStyle = i % 3 ? '#D3AD69' : '#FFF9DF'; c.fill()
    }
    c.restore()
  }

  private trail(samples: BladeSample[], now: number, color: string) {
    if (!samples.length) return
    const c = this.ctx
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1], b = samples[i]
      // A reconnect/reposition must not paint a diagonal across the stage.
      if (b.t - a.t > 100 || Math.hypot((b.x - a.x) * 16 / 9, b.y - a.y) > .5) continue
      c.save(); c.globalAlpha = Math.max(0, (1 - (now - b.t) / 260) * .8)
      c.strokeStyle = color; c.lineWidth = Math.max(3, this.h * .008); c.lineCap = 'round'
      c.shadowColor = color; c.shadowBlur = this.h * .017
      c.beginPath(); c.moveTo(a.x * this.w, (1 - a.y) * this.h); c.lineTo(b.x * this.w, (1 - b.y) * this.h); c.stroke()
      c.strokeStyle = '#FFFDF8'; c.lineWidth *= .27; c.shadowBlur = 0; c.stroke()
      c.restore()
    }
    const tip = samples[samples.length - 1]
    c.save(); c.globalAlpha = Math.max(0, 1 - (now - tip.t) / 260)
    c.beginPath(); c.arc(tip.x * this.w, (1 - tip.y) * this.h, Math.max(3, this.h * .006), 0, Math.PI * 2)
    c.fillStyle = color; c.fill(); c.restore()
  }
}
