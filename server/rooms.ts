import type { Server, Socket } from 'socket.io'
import { getCampaignBySlug, resolveDefaultCampaign, type CampaignRow } from './campaigns'
import { findPlayerByToken } from './players'
import { ClawRoom } from './clawRoom'
import { SliceRoom, type SliceOptions } from './sliceRoom'
import type { GameRoom } from './roomBase'

// One game room per campaign, of the campaign's game (claw or Éclats). The shared rules live in
// roomBase.ts; each game in its own file.

export { PLAYER_COLORS, type LimitReason } from './roomBase'
export type Room = ClawRoom | SliceRoom

export interface RoomsOptions {
  /** Claw turn length in seconds (tests use short turns). */
  turnSeconds?: number
  /** Éclats round length in seconds. */
  roundSeconds?: number
  slice?: SliceOptions
}

export class Rooms {
  private rooms = new Map<string, Room>()

  constructor(private io: Server, private opts: RoomsOptions = {}) {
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

  private roomFor(c: CampaignRow): Room {
    let room = this.rooms.get(c.id)
    // The campaign switched game since the room opened: its clients reload into the new one.
    if (room && room.gameType !== c.game_type) { room.retire(c); room = undefined }
    if (!room) {
      const onDrop = (r: GameRoom) => { if (this.rooms.get(c.id) === r) this.rooms.delete(c.id) }
      room = c.game_type === 'slice'
        ? new SliceRoom(this.io, c, onDrop, this.opts.roundSeconds, this.opts.slice)
        : new ClawRoom(this.io, c, onDrop, this.opts.turnSeconds)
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
      room.addScreen(socket, { theme: q.theme })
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
