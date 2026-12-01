import type { Server, Socket } from 'socket.io'
import type { CampaignRow } from './campaigns'
import { GameRoom, type BasePlayer, type Slot } from './roomBase'
import { THEMES, isTheme, type BallKind } from './themes'

// The claw ("pince"): a cabinet of balls, up to 3 claws. The screen runs the physics of the
// balls; the server moves the claws, decides whether a grab holds and draws the gift.

interface ClawPlayer extends BasePlayer {
  clawX: number
  clawY: number
  phase: 'idle' | 'descending' | 'ascending'
  grabbedBallId: number | null
  isMovingLeft: boolean
  isMovingRight: boolean
  holdLeft: number // seconds the claw stays at the bottom while closing
}

interface Ball {
  id: number
  color: string
  kind: BallKind
  grabbed: boolean
}

export const TURN_DURATION = 25
const CLAW_SPEED = 0.4
// Percent of the drop per 16 ms tick: about 3.6 s down and 3.6 s up.
const GRAB_SPEED = 0.45
const BOTTOM_HOLD = 0.6
const BALL_COUNT = 560
const GRAB_SUCCESS = 0.6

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

export class ClawRoom extends GameRoom<ClawPlayer> {
  readonly gameType = 'claw' as const
  private balls: Ball[]
  private theme: string
  private themeOverride: string | null = null

  constructor(io: Server, campaign: CampaignRow, onDrop: (room: GameRoom) => void, turnSeconds = TURN_DURATION) {
    super(io, campaign, onDrop, turnSeconds, 16)
    this.theme = isTheme(campaign.ball_theme) ? campaign.ball_theme : 'studio'
    this.balls = freshBalls(this.theme)
  }

  protected makePlayer(base: BasePlayer): ClawPlayer {
    return {
      ...base,
      clawX: PLAYER_START_X[base.slot],
      clawY: 0,
      phase: 'idle',
      grabbedBallId: null,
      isMovingLeft: false,
      isMovingRight: false,
      holdLeft: 0,
    }
  }

  protected greetScreen(socket: Socket, query: { theme?: unknown }) {
    if (isTheme(query.theme)) { this.themeOverride = query.theme; this.applyTheme() }
    socket.emit('prizes', this.balls)
  }

  protected bindControls(socket: Socket) {
    socket.on('move', (msg: { dir?: string } | undefined) => {
      const p = this.players.get(socket.id)
      if (!p || p.phase !== 'idle') return
      p.isMovingLeft = msg?.dir === 'left'
      p.isMovingRight = msg?.dir === 'right'
      if ((p.isMovingLeft || p.isMovingRight) && !this.touchPlay(p)) return
    })

    socket.on('grab', () => {
      const p = this.players.get(socket.id)
      if (!p || p.phase !== 'idle') return
      if (!this.touchPlay(p)) return
      p.isMovingLeft = false
      p.isMovingRight = false
      p.phase = 'descending'
      this.emit('state', this.getState())
    })
  }

  protected campaignReloaded() { this.applyTheme() }

  private applyTheme() {
    const want = this.themeOverride ?? (isTheme(this.campaign.ball_theme) ? this.campaign.ball_theme : 'studio')
    if (want === this.theme) return
    this.theme = want
    for (const p of this.players.values()) p.grabbedBallId = null
    this.balls = freshBalls(this.theme)
    this.emit('prizes', this.balls)
  }

  protected getState() {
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

  /** The claw must be back up before its turn can end. */
  protected turnMayEnd(p: ClawPlayer) { return p.phase === 'idle' }

  protected releasePlayer(player: ClawPlayer) {
    if (player.grabbedBallId === null) return
    const ball = this.balls.find(b => b.id === player.grabbedBallId)
    if (ball) ball.grabbed = false
    player.grabbedBallId = null
    this.emit('prizes', this.balls)
  }

  // The screen decides which physical ball sits under the claw; the server only decides
  // whether the grab holds and which ball identity is taken.
  private checkGrab(player: ClawPlayer) {
    const available = this.balls.filter(b => !b.grabbed)
    if (!available.length || Math.random() > GRAB_SUCCESS) return
    const ball = available[Math.floor(Math.random() * available.length)]
    ball.grabbed = true
    player.grabbedBallId = ball.id
    this.emit('prizes', this.balls)
  }

  protected step(dt: number) {
    if (this.players.size === 0) return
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
              // A ball reached the top: draw the gift, then tell the screen and the player's phone.
              const ball = this.balls.find(b => b.id === player.grabbedBallId)
              player.score++
              void this.resolveDraw(player, { prize: ball })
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
    }
  }

  protected tickState() { this.emit('state', this.getState()) }
}
