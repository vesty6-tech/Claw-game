import type { Server, Socket } from 'socket.io'
import { campaignInfo, campaignState, getCampaignById, type CampaignRow, type GameType } from './campaigns'
import { drawPrize } from './prizes'
import { endPlay, participation, startPlay, type PlayerRow } from './players'
import { parisDay } from './time'
import { isUnlimited } from './email'

// What every game room shares, whatever the game: membership, the 3 slots and the queue,
// participation rules (one gift per person, total and daily caps, a turn counts as a play only
// once the player acts), turn timers (untouched turn → "Rejouer", played turn with nobody
// waiting → fresh turn), the gift draw, campaign refresh and idle drop.
// Screens and phones of a campaign join the socket.io room `c:<campaign id>`; screens also join
// `c:<campaign id>:screens`. Events never cross rooms.

export type Slot = 1 | 2 | 3

export interface BasePlayer {
  socketId: string
  playerId: string
  name: string
  slot: Slot
  score: number
  timeLeft: number
  /** The play row of this turn; created on the turn's first action, null while untouched. */
  playId: Promise<string | null> | null
}

export interface ControllerData {
  player: PlayerRow
}

/** What a person has used of their participation; shared by all their phones in the room. */
interface Usage { day: string; today: number; total: number; won: boolean }
export type LimitReason = 'won' | 'total' | 'daily'

const REFRESH_MS = 10_000
const IDLE_DROP_MS = 30_000

export const PLAYER_COLORS: Record<Slot, string> = { 1: '#A8343A', 2: '#2C5491', 3: '#2B7457' }

export abstract class GameRoom<P extends BasePlayer = BasePlayer> {
  abstract readonly gameType: GameType
  readonly key: string
  readonly screensKey: string
  protected players = new Map<string, P>()
  protected queue: string[] = []
  private members = new Set<string>()
  private usage = new Map<string, Usage>()
  private loop: ReturnType<typeof setInterval>
  private refresher: ReturnType<typeof setInterval>
  private dropTimer: ReturnType<typeof setTimeout> | null = null
  private boundaryTimer: ReturnType<typeof setTimeout> | null = null
  private infoKey: string
  private prevTime = Date.now()
  private stopped = false

  constructor(
    protected io: Server, public campaign: CampaignRow, private onDrop: (room: GameRoom) => void,
    protected turnSeconds: number, tickMs: number,
  ) {
    this.key = `c:${campaign.id}`
    this.screensKey = `${this.key}:screens`
    this.infoKey = JSON.stringify(campaignInfo(campaign))
    this.loop = setInterval(() => this.tick(), tickMs)
    this.refresher = setInterval(() => { this.refresh().catch(e => console.error('[room] refresh', e)) }, REFRESH_MS)
    this.scheduleBoundary()
  }

  get live() { return campaignState(this.campaign) === 'live' }
  get size() { return this.members.size }
  get closed() { return this.stopped }

  protected emit(event: string, payload: unknown) { this.io.to(this.key).emit(event, payload) }
  protected sock(id: string) { return this.io.sockets.sockets.get(id) }
  protected data(id: string) { return this.sock(id)?.data as ControllerData | undefined }

  // ---- Game hooks ----

  /** Game-specific fields of a player who just got a slot. */
  protected abstract makePlayer(base: BasePlayer): P
  /** The periodic `state` payload. */
  protected abstract getState(): unknown
  /** Advance the game by dt seconds (runs even with no player). */
  protected abstract step(dt: number, now: number): void
  /** After the turn timers ran, with at least one player: emit `state` as often as the game needs. */
  protected abstract tickState(now: number): void
  /** Wire the phone's game controls (called once the phone joined). */
  protected abstract bindControls(socket: Socket): void
  /** Extra events for a joining screen, after `campaign` and before `state`. */
  protected greetScreen(_socket: Socket, _query: { theme?: unknown }) {}
  /** Extra events for a joining phone, after `campaign`. */
  protected greetController(_socket: Socket) {}
  /** The player leaves their slot (left, kicked, closed): drop what they hold. */
  protected releasePlayer(_p: P) {}
  /** May the turn end now that its time is up (the claw waits for the claw to come back up). */
  protected turnMayEnd(_p: P) { return true }
  /** A played turn rolled over into a fresh one. */
  protected onFreshTurn(_p: P) {}
  /** The campaign row was re-read. */
  protected campaignReloaded() {}
  /** Timers of the game itself, cleared on stop. */
  protected dispose() {}

  // ---- Membership ----

  private join(socket: Socket, screen: boolean) {
    socket.join(this.key)
    if (screen) socket.join(this.screensKey)
    this.members.add(socket.id)
    if (this.dropTimer) { clearTimeout(this.dropTimer); this.dropTimer = null }
  }

  leave(socket: Socket) {
    if (this.stopped) return
    this.members.delete(socket.id)
    const qi = this.queue.indexOf(socket.id)
    if (qi !== -1) { this.queue.splice(qi, 1); this.broadcastQueuePositions() }
    const p = this.players.get(socket.id)
    if (p) {
      this.releasePlayer(p)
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
    if (this.stopped) return
    this.stopped = true
    clearInterval(this.loop)
    clearInterval(this.refresher)
    if (this.boundaryTimer) clearTimeout(this.boundaryTimer)
    if (this.dropTimer) clearTimeout(this.dropTimer)
    this.dispose()
    for (const p of this.players.values()) this.endTurn(p)
    this.players.clear()
    this.onDrop(this)
  }

  /**
   * The campaign now runs another game: tell everyone (clients reload into the right game),
   * disconnect them and drop the room.
   */
  retire(c: CampaignRow) {
    if (this.stopped) return
    this.campaign = c
    this.emit('campaign', campaignInfo(c))
    this.stop()
    this.io.in(this.key).disconnectSockets(true)
  }

  addScreen(socket: Socket, query: { theme?: unknown } = {}) {
    this.join(socket, true)
    socket.emit('campaign', campaignInfo(this.campaign))
    this.greetScreen(socket, query)
    socket.emit('state', this.getState())
  }

  async addController(socket: Socket, player: PlayerRow) {
    const db = await participation(player.id)
    if (!socket.connected) return
    // Retired meanwhile (the campaign switched game): the phone reloads into the new room.
    if (this.stopped) { socket.emit('campaign', campaignInfo(this.campaign)); socket.disconnect(true); return }
    const mem = this.usageOf(player.id)
    // Plays started in this room may not be written yet: keep the higher count.
    this.usage.set(player.id, {
      day: mem.day, today: Math.max(mem.today, db.today), total: Math.max(mem.total, db.total), won: mem.won || db.won,
    })
    const data: ControllerData = { player }
    socket.data = data
    this.join(socket, false)
    socket.emit('profile', { firstName: player.first_name })
    socket.emit('campaign', campaignInfo(this.campaign))
    if (!this.live) { socket.disconnect(true); return }
    if (!this.canStartPlay(socket.id)) { this.sendLimit(socket.id); socket.disconnect(true); return }
    this.greetController(socket)

    const slot = this.getFreeSlot()
    if (slot && this.queue.length === 0) this.assignSlot(socket, slot)
    else { this.queue.push(socket.id); this.broadcastQueuePositions(); this.tryAssignQueue() }
    this.emit('state', this.getState())

    this.bindControls(socket)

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
    if (this.stopped) return
    const fresh = await getCampaignById(this.campaign.id)
    if (this.stopped) return
    if (fresh) this.campaign = fresh
    else this.campaign = { ...this.campaign, status: 'archived' }
    if (this.campaign.game_type !== this.gameType) { this.retire(this.campaign); return }
    this.scheduleBoundary()
    this.campaignReloaded()
    const info = campaignInfo(this.campaign)
    const key = JSON.stringify(info)
    if (key === this.infoKey) return
    this.infoKey = key
    this.emit('campaign', info)
    if (!this.live) this.closeAll()
  }

  /** The campaign stopped taking players: end every turn and send phones away. */
  private closeAll() {
    for (const p of this.players.values()) { this.releasePlayer(p); this.endTurn(p) }
    const ids = [...this.players.keys(), ...this.queue]
    this.players.clear()
    this.queue = []
    for (const id of ids) this.sock(id)?.disconnect(true)
    this.emit('state', this.getState())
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
    if (isUnlimited(d.player.email)) return null
    const u = this.usageOf(d.player.id)
    if (u.won) return 'won'
    const total = this.campaign.max_plays_per_player
    if (total && u.total >= total) return 'total'
    const daily = this.campaign.max_plays_per_player_per_day
    if (daily && u.today >= daily) return 'daily'
    return null
  }

  protected canStartPlay(socketId: string) { return this.limitReason(socketId) === null }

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

  /** A turn becomes a play (and counts toward the limits) only once the player acts. */
  protected touchPlay(p: P) {
    if (p.playId) return true
    // Two phones can hold slots for the same registered person. The first action consumes
    // the shared quota; refuse a later first action from the other phone.
    if (!this.canStartPlay(p.socketId)) { this.kickPlayer(p.socketId); return false }
    p.playId = this.beginPlay(p.socketId)
    return true
  }

  private endTurn(p: P) {
    const playId = p.playId
    p.playId = null
    playId?.then(id => { if (id) return endPlay(id) }).catch(e => console.error('[room] endPlay', e))
  }

  /**
   * One grab (claw: a ball brought up; Éclats: a joyau cut): draw the gift, then tell the room
   * (`win`, no claim code: anyone can open a screen socket) and the player's phone (`result`).
   * A won gift ends the participation with this turn.
   */
  protected async resolveDraw(p: P, extra: Record<string, unknown> = {}) {
    const { socketId, playerId, slot, name, score } = p
    const unlimited = isUnlimited(this.data(socketId)?.player.email ?? '')
    let res: Awaited<ReturnType<typeof drawPrize>> = null
    try {
      res = await drawPrize({ campaignId: this.campaign.id, playerId, playId: p.playId ? await p.playId : null, unlimited })
    } catch (e) {
      console.error('[room] draw failed', e)
    }
    if (res) {
      this.usageOf(playerId).won = true
      if (this.players.get(socketId) === p) p.timeLeft = Math.min(p.timeLeft, 0)
    }
    this.emit('win', { ...extra, score, slot, name, gift: res ? { name: res.prize.name } : null })
    this.sock(socketId)?.emit('result', {
      gift: res ? { name: res.prize.name, description: res.prize.description } : null,
      claimCode: res?.claimCode ?? null,
    })
    return res
  }

  // ---- Slots, queue, turns ----

  private getFreeSlot(): Slot | null {
    const used = new Set([...this.players.values()].map(p => p.slot))
    for (const s of [1, 2, 3] as Slot[]) if (!used.has(s)) return s
    return null
  }

  private broadcastQueuePositions() {
    this.queue.forEach((id, idx) => {
      this.sock(id)?.emit('queue_position', { position: idx + 1, total: this.queue.length })
    })
  }

  private assignSlot(socket: Socket, slot: Slot) {
    const d = socket.data as ControllerData
    this.players.set(socket.id, this.makePlayer({
      socketId: socket.id,
      playerId: d.player.id,
      name: d.player.first_name || `Joueur ${slot}`,
      slot,
      score: 0,
      timeLeft: this.turnSeconds,
      playId: null,
    }))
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
    this.releasePlayer(p)
    this.endTurn(p)
    this.players.delete(socketId)
    // No automatic requeue: the phone shows "Rejouer" and the player goes back to the end of
    // the queue only by pressing it, so an abandoned phone does not cycle through turns.
    if (this.canStartPlay(socketId)) this.sock(socketId)?.emit('time_up')
    else this.sendLimit(socketId)
    this.tryAssignQueue()
  }

  private tick() {
    const now = Date.now()
    const dt = (now - this.prevTime) / 1000
    this.prevTime = now
    this.step(dt, now)
    if (this.players.size === 0) return

    const toKick: string[] = []
    for (const player of this.players.values()) {
      player.timeLeft -= dt
      if (player.timeLeft <= 0 && this.turnMayEnd(player)) {
        const played = player.playId !== null
        if (!played || this.queue.length > 0 || !this.canStartPlay(player.socketId)) toKick.push(player.socketId)
        else {
          // Played this turn and nobody waiting: a fresh turn, which counts only if used.
          this.endTurn(player)
          player.timeLeft = this.turnSeconds
          this.onFreshTurn(player)
        }
      }
    }

    for (const id of toKick) this.kickPlayer(id)
    this.tickState(now)
  }
}
