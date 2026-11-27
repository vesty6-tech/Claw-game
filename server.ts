import express from 'express'
import { createServer } from 'http'
import { Server, Socket } from 'socket.io'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const app = express()
const httpServer = createServer(app)
const io = new Server(httpServer, { cors: { origin: '*' } })

// ---- Types ----

type Slot = 1 | 2 | 3

interface Player {
  socketId: string
  slot: Slot
  clawX: number
  clawY: number
  phase: 'idle' | 'descending' | 'ascending'
  grabbedPrizeId: number | null
  score: number
  isMovingLeft: boolean
  isMovingRight: boolean
  timeLeft: number   // seconds remaining this turn
}

interface Prize {
  id: number
  x: number
  y: number
  color: string
  grabbed: boolean
}

// ---- Constants ----

const TURN_DURATION = 25   // seconds per turn
const CLAW_SPEED   = 0.4
const GRAB_SPEED   = 0.7

export const PLAYER_COLORS: Record<Slot, string> = {
  1: '#e74c3c',
  2: '#3498db',
  3: '#2ecc71',
}

const PLAYER_START_X: Record<Slot, number> = {
  1: 20,
  2: 50,
  3: 80,
}

// ---- Prize pool ----

const RUBY     = '#dd1133'
const SAPPHIRE = '#1144ee'
const GOLD     = '#ddaa00'
const EMERALD  = '#11aa44'
const AMETHYST = '#8822dd'
const SILVER   = '#99aabb'
const ROSE     = '#ee2266'
const TEAL     = '#11aaaa'

const INITIAL_PRIZES: Prize[] = [
  { id: 1,  x: 7,  y: 90, color: RUBY,     grabbed: false },
  { id: 2,  x: 21, y: 90, color: SAPPHIRE, grabbed: false },
  { id: 3,  x: 35, y: 90, color: GOLD,     grabbed: false },
  { id: 4,  x: 49, y: 90, color: EMERALD,  grabbed: false },
  { id: 5,  x: 63, y: 90, color: AMETHYST, grabbed: false },
  { id: 6,  x: 77, y: 90, color: SILVER,   grabbed: false },
  { id: 7,  x: 91, y: 90, color: ROSE,     grabbed: false },
  { id: 8,  x: 14, y: 79, color: TEAL,     grabbed: false },
  { id: 9,  x: 28, y: 79, color: RUBY,     grabbed: false },
  { id: 10, x: 42, y: 79, color: GOLD,     grabbed: false },
  { id: 11, x: 56, y: 79, color: SAPPHIRE, grabbed: false },
  { id: 12, x: 70, y: 79, color: EMERALD,  grabbed: false },
  { id: 13, x: 84, y: 79, color: AMETHYST, grabbed: false },
  { id: 14, x: 7,  y: 68, color: ROSE,     grabbed: false },
  { id: 15, x: 21, y: 68, color: SILVER,   grabbed: false },
  { id: 16, x: 35, y: 68, color: TEAL,     grabbed: false },
  { id: 17, x: 49, y: 68, color: RUBY,     grabbed: false },
  { id: 18, x: 63, y: 68, color: GOLD,     grabbed: false },
  { id: 19, x: 77, y: 68, color: SAPPHIRE, grabbed: false },
  { id: 20, x: 14, y: 57, color: EMERALD,  grabbed: false },
  { id: 21, x: 28, y: 57, color: AMETHYST, grabbed: false },
  { id: 22, x: 42, y: 57, color: ROSE,     grabbed: false },
  { id: 23, x: 56, y: 57, color: GOLD,     grabbed: false },
  { id: 24, x: 70, y: 57, color: TEAL,     grabbed: false },
]

function freshPrizes(): Prize[] {
  return INITIAL_PRIZES.map(p => ({ ...p }))
}

// ---- State ----

const players = new Map<string, Player>()
const queue: string[] = []   // socket IDs waiting
let prizes: Prize[] = freshPrizes()

function getFreeSlot(): Slot | null {
  const used = new Set([...players.values()].map(p => p.slot))
  for (const s of [1, 2, 3] as Slot[]) if (!used.has(s)) return s
  return null
}

function getState() {
  return {
    players: [...players.values()].map(p => ({
      slot: p.slot,
      clawX: p.clawX,
      clawY: p.clawY,
      phase: p.phase,
      grabbedPrizeId: p.grabbedPrizeId,
      score: p.score,
      timeLeft: Math.max(0, Math.ceil(p.timeLeft)),
    })),
    prizes,
    playerCount: players.size,
    queueLength: queue.length,
  }
}

function broadcastQueuePositions() {
  queue.forEach((id, idx) => {
    io.sockets.sockets.get(id)?.emit('queue_position', { position: idx + 1, total: queue.length })
  })
}

function assignSlot(socket: Socket, slot: Slot) {
  const player: Player = {
    socketId: socket.id,
    slot,
    clawX: PLAYER_START_X[slot],
    clawY: 0,
    phase: 'idle',
    grabbedPrizeId: null,
    score: 0,
    isMovingLeft: false,
    isMovingRight: false,
    timeLeft: TURN_DURATION,
  }
  players.set(socket.id, player)
  socket.emit('assigned', { slot, color: PLAYER_COLORS[slot] })
}

function tryAssignQueue() {
  while (queue.length > 0) {
    const slot = getFreeSlot()
    if (!slot) break
    const nextId = queue.shift()!
    const sock = io.sockets.sockets.get(nextId)
    if (!sock) continue   // disconnected while waiting
    assignSlot(sock, slot)
    broadcastQueuePositions()
    break
  }
}

function kickPlayer(socketId: string) {
  const player = players.get(socketId)
  if (!player) return
  players.delete(socketId)
  const sock = io.sockets.sockets.get(socketId)
  sock?.emit('time_up')
  // Requeue them automatically
  queue.push(socketId)
  broadcastQueuePositions()
  tryAssignQueue()
}

function checkGrab(player: Player) {
  const available = prizes.filter(p => !p.grabbed)
  const nearby = available.filter(p => Math.abs(p.x - player.clawX) < 14)
  if (!nearby.length) return
  if (Math.random() > 0.4) {
    const prize = nearby.sort((a, b) => Math.abs(a.x - player.clawX) - Math.abs(b.x - player.clawX))[0]
    prize.grabbed = true
    player.grabbedPrizeId = prize.id
  }
}

// ---- Game loop ~60fps ----

let prevTime = Date.now()

setInterval(() => {
  const now = Date.now()
  const dt = (now - prevTime) / 1000
  prevTime = now

  let changed = false
  const toKick: string[] = []

  for (const player of players.values()) {
    // Movement
    if (player.phase === 'idle') {
      if (player.isMovingLeft) { player.clawX = Math.max(3, player.clawX - CLAW_SPEED); changed = true }
      else if (player.isMovingRight) { player.clawX = Math.min(97, player.clawX + CLAW_SPEED); changed = true }
    }

    // Descent
    if (player.phase === 'descending') {
      player.clawY = Math.min(100, player.clawY + GRAB_SPEED)
      changed = true
      if (player.clawY >= 100) { checkGrab(player); player.phase = 'ascending' }
    }

    // Ascent
    if (player.phase === 'ascending') {
      player.clawY = Math.max(0, player.clawY - GRAB_SPEED)
      changed = true
      if (player.clawY <= 0) {
        if (player.grabbedPrizeId !== null) {
          const prize = prizes.find(p => p.id === player.grabbedPrizeId)
          player.score++
          io.emit('win', { prize, score: player.score, slot: player.slot })
          prizes = prizes.filter(p => p.id !== player.grabbedPrizeId)
          player.grabbedPrizeId = null
          if (prizes.length === 0) {
            setTimeout(() => { prizes = freshPrizes(); io.emit('state', getState()) }, 3000)
          }
        }
        player.phase = 'idle'
      }
    }

    // Timer countdown (always ticks)
    player.timeLeft -= dt
    changed = true

    // Kick when time's up and idle
    if (player.timeLeft <= 0 && player.phase === 'idle') {
      if (queue.length > 0) {
        toKick.push(player.socketId)
      } else {
        // No one waiting — reset timer for another turn
        player.timeLeft = TURN_DURATION
      }
    }
  }

  for (const id of toKick) kickPlayer(id)
  if (toKick.length > 0) changed = true

  if (changed) io.emit('state', getState())
}, 16)

// ---- Socket handling ----

io.on('connection', (socket: Socket) => {
  const isScreen = socket.handshake.query.type === 'screen'
  if (isScreen) { socket.emit('state', getState()); return }

  const slot = getFreeSlot()
  if (slot) {
    assignSlot(socket, slot)
  } else {
    queue.push(socket.id)
    broadcastQueuePositions()
  }
  io.emit('state', getState())

  socket.on('move', ({ dir }: { dir: 'left' | 'right' | 'stop' }) => {
    const p = players.get(socket.id)
    if (!p || p.phase !== 'idle') return
    p.isMovingLeft = dir === 'left'
    p.isMovingRight = dir === 'right'
  })

  socket.on('grab', () => {
    const p = players.get(socket.id)
    if (!p || p.phase !== 'idle') return
    p.isMovingLeft = false
    p.isMovingRight = false
    p.phase = 'descending'
    io.emit('state', getState())
  })

  socket.on('requeue', () => {
    if (!players.has(socket.id) && !queue.includes(socket.id)) {
      queue.push(socket.id)
      broadcastQueuePositions()
      tryAssignQueue()
      io.emit('state', getState())
    }
  })

  socket.on('disconnect', () => {
    const qi = queue.indexOf(socket.id)
    if (qi !== -1) { queue.splice(qi, 1); broadcastQueuePositions() }
    if (players.has(socket.id)) {
      players.delete(socket.id)
      tryAssignQueue()
    }
    io.emit('state', getState())
  })
})

// ---- Static files ----

app.use(express.static(path.join(__dirname, 'dist')))
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'dist', 'index.html')))

const PORT = Number(process.env.PORT) || 3001
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`🎮 Server on http://localhost:${PORT}`)
})
