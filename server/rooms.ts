import type { Server, Socket } from 'socket.io'
import {
  campaignInfo, campaignState, getCampaignById, getCampaignBySlug, resolveDefaultCampaign, type CampaignRow,
} from './campaigns'
import { drawPrize } from './prizes'
import { endPlay, findPlayerByToken, participation, startPlay, type PlayerRow } from './players'
import { THEMES, isTheme, type BallKind } from './themes'
import { parisDay } from './time'

// One game room per campaign: own balls, claws, queue and loop. Screens and phones of a
// campaign join the socket.io room `c:<campaign id>`; events never cross rooms.

type Slot = 1 | 2 | 3

interface Player {
  socketId: string
  playerId: string
  name: string
  slot: Slot
  clawX: number
  clawY: number
  phase: 'idle' | 'descending' | 'ascending'
  grabbedBallId: number | null
  score: number
  isMovingLeft: boolean
  isMovingRight: boolean
  timeLeft: number
  holdLeft: number // seconds the claw stays at the bottom while closing
  /** The play row of this turn; created on the turn's first move or grab, null while untouched. */
  playId: Promise<string | null> | null
}

interface Ball {
  id: number
  color: string
  kind: BallKind
  grabbed: boolean
}

interface ControllerData {
  player: PlayerRow
}

/** What a person has used of their participation; shared by all their phones in the room. */
interface Usage { day: string; today: number; total: number; won: boolean }
export type LimitReason = 'won' | 'total' | 'daily'

// ---- Constants ----

const TURN_DURATION = 25
const CLAW_SPEED = 0.4
const GRAB_SPEED = 0.7
const BOTTOM_HOLD = 0.6
const BALL_COUNT = 300
const GRAB_SUCCESS = 0.6
const REFRESH_MS = 10_000
const IDLE_DROP_MS = 30_000

export const PLAYER_COLORS: Record<Slot, string> = { 1: '#A8343A', 2: '#2C5491', 3: '#2B7457' }
const PLAYER_START_X: Record<Slot, number> = { 1: 20, 2: 50, 3: 80 }

function freshBalls(theme: string): Ball[] {
  const mix = THEMES[theme] ?? THEMES.studio
  const total = mix.reduce((s, m) => s + m[2], 0)
  return Array.from({ length: BALL_COUNT }, (_, i) => {
    let roll = Math.random() * total
    const [color, kind] = mix.find(m => (roll -= m[2]) < 0) ?? mix[0]
    return { id: i + 1, color, kind, grabbed: false }
  })
}

export class Room {
  readonly key: string
  private players = new Map<string, Player>()
  private queue: string[] = []
  private balls: Ball[]
  private theme: string
  private themeOverride: string | null = null
  private members = new Set<string>()
  private usage = new Map<string, Usage>()
  private loop: ReturnType<typeof setInterval>
  private refresher: ReturnType<typeof setInterval>
  private dropTimer: ReturnType<typeof setTimeout> | null = null
  private boundaryTimer: ReturnType<typeof setTimeout> | null = null
  private infoKey: string
  private prevTime = Date.now()

  constructor(
    private io: Server, public campaign: CampaignRow, private onDrop: (room: Room) => void,
    private turnSeconds = TURN_DURATION,
  ) {
    this.key = `c:${campaign.id}`
    this.theme = isTheme(campaign.ball_theme) ? campaign.ball_theme : 'studio'
    this.balls = freshBalls(this.theme)
    this.infoKey = JSON.stringify(campaignInfo(campaign))
    this.loop = setInterval(() => this.tick(), 16)
    this.refresher = setInterval(() => { this.refresh().catch(e => console.error('[room] refresh', e)) }, REFRESH_MS)
    this.scheduleBoundary()
  }

  get live() { return campaignState(this.campaign) === 'live' }
  get size() { return this.members.size }

  private emit(event: string, payload: unknown) { this.io.to(this.key).emit(event, payload) }
  private sock(id: string) { return this.io.sockets.sockets.get(id) }
  private data(id: string) { return this.sock(id)?.data as ControllerData | undefined }

  // ---- Membership ----

  private join(socket: Socket) {
    socket.join(this.key)
    this.members.add(socket.id)
    if (this.dropTimer) { clearTimeout(this.dropTimer); this.dropTimer = null }
  }

  leave(socket: Socket) {
    this.members.delete(socket.id)
    const qi = this.queue.indexOf(socket.id)
    if (qi !== -1) { this.queue.splice(qi, 1); this.broadcastQueuePositions() }
    const p = this.players.get(socket.id)
    if (p) {
      this.releaseGrab(p)
      this.endTurn(p)
      this.players.delete(socket.id)
      this.tryAssignQueue()
    }
    this.emit('state', this.getState())
    if (this.members.size === 0 && !this.dropTimer) {
      this.dropTimer = setTimeout(() => { if (this.members.size === 0) this.stop() }, IDLE_DROP_MS)
    }
  }

  stop() {
    clearInterval(this.loop)
    clearInterval(this.refresher)
    if (this.boundaryTimer) clearTimeout(this.boundaryTimer)
    if (this.dropTimer) clearTimeout(this.dropTimer)
    for (const p of this.players.values()) this.endTurn(p)
    this.players.clear()
    this.onDrop(this)
  }

  addScreen(socket: Socket, theme: unknown) {
    this.join(socket)
    if (isTheme(theme)) { this.themeOverride = theme; this.applyTheme() }
    socket.emit('campaign', campaignInfo(this.campaign))
    socket.emit('prizes', this.balls)
    socket.emit('state', this.getState())
  }

  async addController(socket: Socket, player: PlayerRow) {
    const db = await participation(player.id)
    if (!socket.connected) return
    const mem = this.usageOf(player.id)
    // Plays started in this room may not be written yet: keep the higher count.
    this.usage.set(player.id, {
      day: mem.day, today: Math.max(mem.today, db.today), total: Math.max(mem.total, db.total), won: mem.won || db.won,
    })
    const data: ControllerData = { player }
    socket.data = data
    this.join(socket)
    socket.emit('profile', { firstName: player.first_name })
    socket.emit('campaign', campaignInfo(this.campaign))
    if (!this.live) { socket.disconnect(true); return }
    if (!this.canStartPlay(socket.id)) { this.sendLimit(socket.id); socket.disconnect(true); return }

    const slot = this.getFreeSlot()
    if (slot && this.queue.length === 0) this.assignSlot(socket, slot)
    else { this.queue.push(socket.id); this.broadcastQueuePositions(); this.tryAssignQueue() }
    this.emit('state', this.getState())

    socket.on('move', (msg: { dir?: string } | undefined) => {
      const p = this.players.get(socket.id)
      if (!p || p.phase !== 'idle') return
      p.isMovingLeft = msg?.dir === 'left'
      p.isMovingRight = msg?.dir === 'right'
      if (p.isMovingLeft || p.isMovingRight) this.touchPlay(p)
    })

    socket.on('grab', () => {
      const p = this.players.get(socket.id)
      if (!p || p.phase !== 'idle') return
      this.touchPlay(p)
      p.isMovingLeft = false
      p.isMovingRight = false
      p.phase = 'descending'
      this.emit('state', this.getState())
    })

    socket.on('requeue', () => {
      if (this.players.has(socket.id) || this.queue.includes(socket.id) || !this.live) return
      if (!this.canStartPlay(socket.id)) { this.sendLimit(socket.id); return }
      this.queue.push(socket.id)
      this.broadcastQueuePositions()
      this.tryAssignQueue()
      this.emit('state', this.getState())
    })
  }

  // ---- Campaign changes (admin edits, start/end times) ----

  /** Re-check exactly when the campaign opens or ends, so screens flip at the announced time. */
  private scheduleBoundary() {
    if (this.boundaryTimer) clearTimeout(this.boundaryTimer)
    this.boundaryTimer = null
    const now = Date.now()
    const next = [new Date(this.campaign.starts_at).getTime(), new Date(this.campaign.ends_at).getTime()]
      .filter(t => t > now).sort((a, b) => a - b)[0]
    // setTimeout overflows past ~24.8 days; the periodic refresh covers anything further.
    if (next === undefined || next - now > 20 * 24 * 3600_000) return
    this.boundaryTimer = setTimeout(() => {
      this.refresh().catch(e => console.error('[room] refresh', e))
    }, next - now + 50)
  }

  async refresh() {
    const fresh = await getCampaignById(this.campaign.id)
    if (fresh) this.campaign = fresh
    else this.campaign = { ...this.campaign, status: 'archived' }
    this.scheduleBoundary()
    this.applyTheme()
    const info = campaignInfo(this.campaign)
    const key = JSON.stringify(info)
    if (key === this.infoKey) return
    this.infoKey = key
    this.emit('campaign', info)
    if (!this.live) this.closeAll()
  }

  /** The campaign stopped taking players: end every turn and send phones away. */
  private closeAll() {
    for (const p of this.players.values()) { this.releaseGrab(p); this.endTurn(p) }
    const ids = [...this.players.keys(), ...this.queue]
    this.players.clear()
    this.queue = []
    for (const id of ids) this.sock(id)?.disconnect(true)
    this.emit('state', this.getState())
  }

  private applyTheme() {
    const want = this.themeOverride ?? (isTheme(this.campaign.ball_theme) ? this.campaign.ball_theme : 'studio')
    if (want === this.theme) return
    this.theme = want
    for (const p of this.players.values()) p.grabbedBallId = null
    this.balls = freshBalls(this.theme)
    this.emit('prizes', this.balls)
  }

  // ---- Participation: one gift per person, total and daily play caps ----

  private usageOf(playerId: string): Usage {
    const today = parisDay()
    let u = this.usage.get(playerId)
    if (!u) { u = { day: today, today: 0, total: 0, won: false }; this.usage.set(playerId, u) }
    if (u.day !== today) { u.day = today; u.today = 0 }
    return u
  }

  /** Why this phone's player may not start another turn, or null if they may. */
  private limitReason(socketId: string): LimitReason | null {
    const d = this.data(socketId)
    if (!d) return 'total'
    const u = this.usageOf(d.player.id)
    if (u.won) return 'won'
    const total = this.campaign.max_plays_per_player
    if (total && u.total >= total) return 'total'
    const daily = this.campaign.max_plays_per_player_per_day
    if (daily && u.today >= daily) return 'daily'
    return null
  }

  private canStartPlay(socketId: string) { return this.limitReason(socketId) === null }

  private sendLimit(socketId: string) {
    const reason = this.limitReason(socketId) ?? 'total'
    const max = reason === 'daily' ? this.campaign.max_plays_per_player_per_day
      : reason === 'total' ? this.campaign.max_plays_per_player : 1
    this.sock(socketId)?.emit('limit_reached', { reason, max })
  }

  private beginPlay(socketId: string): Promise<string | null> {
    const d = this.data(socketId)
    if (!d) return Promise.resolve(null)
    const u = this.usageOf(d.player.id)
    u.today++
    u.total++
    return startPlay(this.campaign.id, d.player.id).catch(e => { console.error('[room] startPlay', e); return null })
  }

  /** A turn becomes a play (and counts toward the daily limit) only once the player acts. */
  private touchPlay(p: Player) {
    if (!p.playId) p.playId = this.beginPlay(p.socketId)
  }

  private endTurn(p: Player) {
    const playId = p.playId
    p.playId = null
    playId?.then(id => { if (id) return endPlay(id) }).catch(e => console.error('[room] endPlay', e))
  }

  // ---- Game ----

  private getFreeSlot(): Slot | null {
    const used = new Set([...this.players.values()].map(p => p.slot))
    for (const s of [1, 2, 3] as Slot[]) if (!used.has(s)) return s
    return null
  }

  private getState() {
    return {
      players: [...this.players.values()].map(p => ({
        slot: p.slot,
        name: p.name,
        clawX: p.clawX,
        clawY: p.clawY,
        phase: p.phase,
        grabbedPrizeId: p.grabbedBallId,
        score: p.score,
        timeLeft: Math.max(0, Math.ceil(p.timeLeft)),
      })),
      playerCount: this.players.size,
      queueLength: this.queue.length,
    }
  }

  private broadcastQueuePositions() {
    this.queue.forEach((id, idx) => {
      this.sock(id)?.emit('queue_position', { position: idx + 1, total: this.queue.length })
    })
  }

  private assignSlot(socket: Socket, slot: Slot) {
    const d = socket.data as ControllerData
    this.players.set(socket.id, {
      socketId: socket.id,
      playerId: d.player.id,
      name: d.player.first_name || `Joueur ${slot}`,
      slot,
      clawX: PLAYER_START_X[slot],
      clawY: 0,
      phase: 'idle',
      grabbedBallId: null,
      score: 0,
      isMovingLeft: false,
      isMovingRight: false,
      timeLeft: this.turnSeconds,
      holdLeft: 0,
      playId: null,
    })
    socket.emit('assigned', { slot, color: PLAYER_COLORS[slot] })
  }

  private tryAssignQueue() {
    while (this.queue.length > 0) {
      const slot = this.getFreeSlot()
      if (!slot) break
      const nextId = this.queue.shift()!
      const sock = this.sock(nextId)
      if (!sock) continue
      if (!this.canStartPlay(nextId)) { this.sendLimit(nextId); continue }
      this.assignSlot(sock, slot)
      this.broadcastQueuePositions()
      break
    }
  }

  private kickPlayer(socketId: string) {
    const p = this.players.get(socketId)
    if (!p) return
    this.releaseGrab(p)
    this.endTurn(p)
    this.players.delete(socketId)
    // No automatic requeue: the phone shows "Rejouer" and the player goes back to the end of
    // the queue only by pressing it, so an abandoned phone does not cycle through turns.
    if (this.canStartPlay(socketId)) this.sock(socketId)?.emit('time_up')
    else this.sendLimit(socketId)
    this.tryAssignQueue()
  }

  private releaseGrab(player: Player) {
    if (player.grabbedBallId === null) return
    const ball = this.balls.find(b => b.id === player.grabbedBallId)
    if (ball) ball.grabbed = false
    player.grabbedBallId = null
    this.emit('prizes', this.balls)
  }

  // The screen decides which physical ball sits under the claw; the server only decides
  // whether the grab holds and which ball identity is taken.
  private checkGrab(player: Player) {
    const available = this.balls.filter(b => !b.grabbed)
    if (!available.length || Math.random() > GRAB_SUCCESS) return
    const ball = available[Math.floor(Math.random() * available.length)]
    ball.grabbed = true
    player.grabbedBallId = ball.id
    this.emit('prizes', this.balls)
  }

  /** A ball reached the top: draw the gift, then tell the screen and the player's phone. */
  private async resolveWin(p: Player, ball: Ball | undefined) {
    const { socketId, playerId, slot, name, score } = p
    let res: Awaited<ReturnType<typeof drawPrize>> = null
    try {
      res = await drawPrize({ campaignId: this.campaign.id, playerId, playId: p.playId ? await p.playId : null })
    } catch (e) {
      console.error('[room] draw failed', e)
    }
    if (res) {
      // One gift per person: the participation ends with this turn, freeing the claw.
      this.usageOf(playerId).won = true
      if (this.players.get(socketId) === p) p.timeLeft = Math.min(p.timeLeft, 0)
    }
    // No claim code in the room broadcast: anyone can open a screen socket.
    this.emit('win', { prize: ball, score, slot, name, gift: res ? { name: res.prize.name } : null })
    this.sock(socketId)?.emit('result', {
      gift: res ? { name: res.prize.name, description: res.prize.description } : null,
      claimCode: res?.claimCode ?? null,
    })
  }

  private tick() {
    const now = Date.now()
    const dt = (now - this.prevTime) / 1000
    this.prevTime = now
    if (this.players.size === 0) return

    const toKick: string[] = []
    for (const player of this.players.values()) {
      if (player.phase === 'idle') {
        if (player.isMovingLeft) player.clawX = Math.max(3, player.clawX - CLAW_SPEED)
        else if (player.isMovingRight) player.clawX = Math.min(97, player.clawX + CLAW_SPEED)
      }

      if (player.phase === 'descending') {
        player.clawY = Math.min(100, player.clawY + GRAB_SPEED)
        if (player.clawY >= 100) {
          this.checkGrab(player)
          player.phase = 'ascending'
          player.holdLeft = BOTTOM_HOLD
        }
      } else if (player.phase === 'ascending') {
        if (player.holdLeft > 0) {
          player.holdLeft -= dt
        } else {
          player.clawY = Math.max(0, player.clawY - GRAB_SPEED)
          if (player.clawY <= 0) {
            if (player.grabbedBallId !== null) {
              const ball = this.balls.find(b => b.id === player.grabbedBallId)
              player.score++
              void this.resolveWin(player, ball)
              this.balls = this.balls.filter(b => b.id !== player.grabbedBallId)
              player.grabbedBallId = null
              this.emit('prizes', this.balls)
              if (this.balls.length === 0) {
                setTimeout(() => { this.balls = freshBalls(this.theme); this.emit('prizes', this.balls) }, 3000)
              }
            }
            player.phase = 'idle'
          }
        }
      }

      player.timeLeft -= dt
      if (player.timeLeft <= 0 && player.phase === 'idle') {
        const played = player.playId !== null
        if (!played || this.queue.length > 0 || !this.canStartPlay(player.socketId)) toKick.push(player.socketId)
        else {
          // Played this turn and nobody waiting: a fresh turn, which counts only if used.
          this.endTurn(player)
          player.timeLeft = this.turnSeconds
        }
      }
    }

    for (const id of toKick) this.kickPlayer(id)
    this.emit('state', this.getState())
  }
}

export class Rooms {
  private rooms = new Map<string, Room>()

  constructor(private io: Server, private opts: { turnSeconds?: number } = {}) {
    io.on('connection', socket => {
      let room: Room | null = null
      let gone = false
      socket.on('disconnect', () => { gone = true; room?.leave(socket) })
      this.onConnection(socket).then(r => {
        room = r
        // Left while the database lookups were running.
        if (gone && r) r.leave(socket)
      }).catch(e => {
        console.error('[rooms] connection failed', e)
        socket.disconnect(true)
      })
    })
  }

  get(campaignId: string) { return this.rooms.get(campaignId) }

  private roomFor(c: CampaignRow) {
    let room = this.rooms.get(c.id)
    if (!room) {
      room = new Room(this.io, c, r => { if (this.rooms.get(c.id) === r) this.rooms.delete(c.id) }, this.opts.turnSeconds)
      this.rooms.set(c.id, room)
    }
    return room
  }

  private async onConnection(socket: Socket): Promise<Room | null> {
    const q = socket.handshake.query
    const slug = typeof q.campaign === 'string' && q.campaign ? q.campaign : null
    const c = slug ? await getCampaignBySlug(slug) : await resolveDefaultCampaign()
    if (!socket.connected) return null
    if (!c) {
      socket.emit('campaign', { slug, state: 'unknown' })
      socket.disconnect(true)
      return null
    }

    if (q.type === 'screen') {
      const room = this.roomFor(c)
      room.addScreen(socket, q.theme)
      return room
    }

    // Only phones that went through this campaign's sign-up may play.
    const player = await findPlayerByToken(q.token)
    if (!socket.connected) return null
    if (!player || player.campaign_id !== c.id) {
      socket.emit('auth_required')
      socket.disconnect(true)
      return null
    }
    const room = this.roomFor(c)
    await room.addController(socket, player)
    // addController may have refused the phone (closed campaign, daily limit).
    if (!socket.connected) { room.leave(socket); return null }
    return room
  }

  /** Re-read a campaign now (after an admin edit) instead of waiting for the periodic refresh. */
  refresh(campaignId: string) {
    this.rooms.get(campaignId)?.refresh().catch(e => console.error('[rooms] refresh', e))
  }

  stopAll() {
    for (const r of [...this.rooms.values()]) r.stop()
  }
}
