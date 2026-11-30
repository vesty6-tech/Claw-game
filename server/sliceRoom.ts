import type { Server, Socket } from 'socket.io'
import type { CampaignRow } from './campaigns'
import { GameRoom, type BasePlayer } from './roomBase'
import {
  G, MIN_SAMPLE_MS, NORMAL_KINDS, SLASH_SPEED, clampAim, findSlashHits, isGone, tossObject,
  type AimSample, type SliceKind, type SliceObject,
} from './slice'

// Éclats: spheres are tossed up on parabolas; up to 3 players cut them with their phone as a
// blade. The server is authoritative: it spawns the objects, receives each phone's aim samples,
// decides the cuts, scores them and draws the gift when a joyau is cut.

interface SlicePlayer extends BasePlayer {
  combo: number
  lastHitAt: number
  /** Last accepted aim sample (start of the next blade segment). */
  last: AimSample | null
  lastBladeAt: number
}

export const ROUND_SECONDS = 40
const TICK_MS = 50
const STATE_MS = 100
const CONFIG_MS = 10_000
/** Blade samples relayed to screens at most every 25 ms per player (≤ 40 Hz). */
const BLADE_MS = 25
const WAVE_MIN_MS = 800
const WAVE_MAX_MS = 1600
const WAVE_MAX_OBJECTS = 4
const JOYAU_CHANCE = 0.06
const ONYX_CHANCE = 0.1
/** Consecutive cuts within this window build the combo. */
const COMBO_MS = 1200

export const POINTS: Record<SliceKind, number> = { pearl: 1, gold: 1, chrome: 1, champagne: 1, joyau: 5, onyx: -3 }
const NORMAL_WEIGHTS: [SliceKind, number][] = [['pearl', 35], ['gold', 25], ['chrome', 25], ['champagne', 15]]

export interface SliceOptions {
  /** Random waves while someone plays (default true; tests inject objects instead). */
  autoSpawn?: boolean
  random?: () => number
}

export class SliceRoom extends GameRoom<SlicePlayer> {
  readonly gameType = 'slice' as const
  private objects = new Map<number, SliceObject>()
  private nextId = 1
  private nextWaveAt = 0
  private lastStateAt = 0
  private configTimer: ReturnType<typeof setInterval>
  private autoSpawn: boolean
  private random: () => number

  constructor(
    io: Server, campaign: CampaignRow, onDrop: (room: GameRoom) => void,
    roundSeconds = ROUND_SECONDS, opts: SliceOptions = {},
  ) {
    super(io, campaign, onDrop, roundSeconds, TICK_MS)
    this.autoSpawn = opts.autoSpawn ?? true
    this.random = opts.random ?? Math.random
    // Lets clients correct their clock drift.
    this.configTimer = setInterval(() => this.emit('slice_config', this.config()), CONFIG_MS)
  }

  private config() {
    return { G, roundSeconds: this.turnSeconds, slashSpeed: SLASH_SPEED, now: Date.now() }
  }

  protected dispose() { clearInterval(this.configTimer) }

  protected makePlayer(base: BasePlayer): SlicePlayer {
    return { ...base, combo: 0, lastHitAt: 0, last: null, lastBladeAt: 0 }
  }

  protected greetScreen(socket: Socket) {
    socket.emit('slice_config', this.config())
    if (this.objects.size) socket.emit('slice_spawn', { objects: [...this.objects.values()] })
  }

  protected greetController(socket: Socket) {
    socket.emit('slice_config', this.config())
  }

  protected bindControls(socket: Socket) {
    socket.on('aim', (msg: { x?: unknown; y?: unknown } | undefined) => {
      const p = this.players.get(socket.id)
      if (!p || p.timeLeft <= 0) return
      const x = clampAim(msg?.x), y = clampAim(msg?.y)
      if (x === null || y === null) return
      const now = Date.now()
      if (p.last && now - p.last.t < MIN_SAMPLE_MS) return
      if (!this.touchPlay(p)) return
      if (now - p.lastBladeAt >= BLADE_MS) {
        p.lastBladeAt = now
        this.io.to(this.screensKey).emit('blade', { slot: p.slot, x, y, t: now })
      }
      const prev = p.last
      p.last = { x, y, t: now }
      if (!prev) return
      const slash = findSlashHits(prev, p.last, this.objects.values())
      if (slash) for (const h of slash.hits) this.cut(p, h.object, h.x, h.y, slash.angle, now)
    })
  }

  /** First blade through an object gets it. */
  private cut(p: SlicePlayer, o: SliceObject, x: number, y: number, angle: number, now: number) {
    if (!this.objects.delete(o.id)) return
    const points = this.score(p, o.kind, now)
    this.emit('slice_hit', { id: o.id, slot: p.slot, kind: o.kind, points, x, y, angle, t: now })
    if (o.kind === 'joyau') void this.resolveDraw(p)
  }

  /** Applies a cut to the player's score and combo; returns the points of the cut. */
  private score(p: SlicePlayer, kind: SliceKind, now: number) {
    if (kind === 'onyx') {
      p.score = Math.max(0, p.score + POINTS.onyx)
      p.combo = 0
      p.lastHitAt = 0
      return POINTS.onyx
    }
    p.combo = p.lastHitAt && now - p.lastHitAt <= COMBO_MS ? p.combo + 1 : 1
    p.lastHitAt = now
    // Combo is shown for feedback; the contract gives fixed points per object kind.
    const points = POINTS[kind]
    p.score += points
    return points
  }

  /** A fresh round: fresh score. */
  protected onFreshTurn(p: SlicePlayer) {
    p.score = 0
    p.combo = 0
    p.lastHitAt = 0
  }

  protected getState() {
    const now = Date.now()
    return {
      players: [...this.players.values()].map(p => ({
        slot: p.slot,
        name: p.name,
        score: p.score,
        combo: p.lastHitAt && now - p.lastHitAt <= COMBO_MS ? p.combo : 0,
        timeLeft: Math.max(0, Math.ceil(p.timeLeft)),
      })),
      playerCount: this.players.size,
      queueLength: this.queue.length,
    }
  }

  protected tickState(now: number) {
    if (now - this.lastStateAt < STATE_MS) return
    this.lastStateAt = now
    this.emit('state', this.getState())
  }

  // ---- Objects ----

  protected step(_dt: number, now: number) {
    const gone: number[] = []
    for (const o of this.objects.values()) if (isGone(o, now)) gone.push(o.id)
    if (gone.length) {
      for (const id of gone) this.objects.delete(id)
      this.emit('slice_gone', { ids: gone })
    }

    if (this.players.size === 0 || !this.autoSpawn) { this.nextWaveAt = 0; return }
    if (!this.nextWaveAt) this.nextWaveAt = now + 400
    if (now < this.nextWaveAt) return
    this.nextWaveAt = now + WAVE_MIN_MS + this.random() * (WAVE_MAX_MS - WAVE_MIN_MS)
    this.spawnWave(now)
  }

  private spawnWave(now: number) {
    const n = 1 + Math.floor(this.random() * WAVE_MAX_OBJECTS)
    // At most one joyau in the air; ~6 % of waves carry one (≈ 2 per 40 s round).
    let joyau = ![...this.objects.values()].some(o => o.kind === 'joyau') && this.random() < JOYAU_CHANCE
    const objects: SliceObject[] = []
    for (let i = 0; i < n; i++) {
      let kind: SliceKind
      if (joyau) { kind = 'joyau'; joyau = false }
      else if (this.random() < ONYX_CHANCE) kind = 'onyx'
      else kind = this.normalKind()
      objects.push(tossObject(this.nextId++, kind, now, this.random))
    }
    this.add(objects)
  }

  private normalKind(): SliceKind {
    const total = NORMAL_WEIGHTS.reduce((s, w) => s + w[1], 0)
    let roll = this.random() * total
    return NORMAL_WEIGHTS.find(w => (roll -= w[1]) < 0)?.[0] ?? NORMAL_KINDS[0]
  }

  private add(objects: SliceObject[]) {
    for (const o of objects) this.objects.set(o.id, o)
    this.emit('slice_spawn', { objects })
  }

  /** Test hook: put given objects in the air now (missing fields get a toss's values). */
  inject(specs: (Partial<Omit<SliceObject, 'id'>> & { kind: SliceKind })[]) {
    const now = Date.now()
    const objects = specs.map(s => ({ ...tossObject(this.nextId++, s.kind, now, this.random), ...s }) as SliceObject)
    this.add(objects)
    return objects
  }

  /** Objects currently in the air (tests, debugging). */
  get liveObjects() { return [...this.objects.values()] }
}
