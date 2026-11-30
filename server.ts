import express from 'express'
import { createServer } from 'http'
import { Server, Socket } from 'socket.io'
import path from 'path'
import { fileURLToPath } from 'url'
import { register, findByToken, recordWin, exportCsv, adminKeyMatches, allowSignup } from './registrations'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const app = express()
const httpServer = createServer(app)
const io = new Server(httpServer, { cors: { origin: '*' } })

// ---- Types ----

type Slot = 1 | 2 | 3

interface Player {
  socketId: string
  token: string
  name: string
  slot: Slot
  clawX: number
  clawY: number
  phase: 'idle' | 'descending' | 'ascending'
  grabbedPrizeId: number | null
  score: number
  isMovingLeft: boolean
  isMovingRight: boolean
  timeLeft: number
  holdLeft: number   // seconds the claw stays at the bottom while closing
}

type BallKind = 'ball' | 'fluted' | 'striped' | 'ridged' | 'bubble'

interface Prize {
  id: number
  color: string
  kind: BallKind
  grabbed: boolean
}

// ---- Constants ----

const TURN_DURATION = 25
const CLAW_SPEED = 0.4
const GRAB_SPEED = 0.7
const BOTTOM_HOLD = 0.6
const PRIZE_COUNT = 300
const GRAB_SUCCESS = 0.6

// Jewel tones: rubis, saphir, émeraude.
export const PLAYER_COLORS: Record<Slot, string> = {
  1: '#A8343A',
  2: '#2C5491',
  3: '#2B7457',
}

const PLAYER_START_X: Record<Slot, number> = { 1: 20, 2: 50, 3: 80 }

// ---- Prize pool ----

// Weighted ball mixes; the screen can pick one with /game?theme=<name>.
const THEMES: Record<string, [color: string, kind: BallKind, weight: number][]> = {
  // Jewellery-window mix; the screen maps each colour to a finish (pearl, polished gold,
  // mirror chrome, brushed champagne, black onyx).
  studio: [
    ['#f1ebdf', 'ball', 36], // pearl
    ['#c8a46a', 'ball', 24], // polished gold
    ['#dcdde0', 'ball', 20], // mirror chrome
    ['#cdbb98', 'ball', 10], // brushed champagne
    ['#24211d', 'ball', 6], // black onyx
    ['#c8a46a', 'fluted', 4], // fluted gold
  ],
  neon: [
    ['#e5342b', 'ball', 22], // red
    ['#e45bd4', 'ball', 13], // magenta
    ['#a05cf0', 'ball', 9], // violet
    ['#2f58e6', 'ball', 10], // blue
    ['#f1f0f5', 'ball', 10], // white
    ['#d9a63d', 'ball', 5], // gold
    ['#b6d64a', 'ball', 3], // lime
    ['#ffffff', 'striped', 9],
    ['#e4e6ec', 'ridged', 9],
    ['#e4e6ec', 'bubble', 10],
  ],
  pastel: [
    ['#dcdeb9', 'ball', 18], // celadon
    ['#e5d46c', 'ball', 17], // butter
    ['#a2c25e', 'ball', 13], // lime
    ['#5e9dd5', 'ball', 11], // sky
    ['#dd86c1', 'ball', 11], // pink
    ['#b3d4e1', 'ball', 10], // aqua
    ['#efefea', 'ball', 12], // white
    ['#ecebe6', 'fluted', 5],
    ['#a9abae', 'fluted', 3],
  ],
  silver: [
    ['#b4b8be', 'ball', 52],
    ['#ede8dc', 'ball', 28],
    ['#e6d38e', 'ball', 14],
    ['#ecebe6', 'fluted', 6],
  ],
}
let theme = 'studio'

function freshPrizes(): Prize[] {
  const mix = THEMES[theme]
  const total = mix.reduce((s, m) => s + m[2], 0)
  return Array.from({ length: PRIZE_COUNT }, (_, i) => {
    let roll = Math.random() * total
    const [color, kind] = mix.find(m => (roll -= m[2]) < 0) ?? mix[0]
    return { id: i + 1, color, kind, grabbed: false }
  })
}

// ---- State ----

const players = new Map<string, Player>()
const queue: string[] = []
let prizes: Prize[] = freshPrizes()

function setTheme(name: unknown) {
  if (typeof name !== 'string' || !(name in THEMES) || name === theme) return
  theme = name
  for (const p of players.values()) p.grabbedPrizeId = null
  prizes = freshPrizes()
  broadcastPrizes()
}

function getFreeSlot(): Slot | null {
  const used = new Set([...players.values()].map(p => p.slot))
  for (const s of [1, 2, 3] as Slot[]) if (!used.has(s)) return s
  return null
}

function getState() {
  return {
    players: [...players.values()].map(p => ({
      slot: p.slot,
      name: p.name,
      clawX: p.clawX,
      clawY: p.clawY,
      phase: p.phase,
      grabbedPrizeId: p.grabbedPrizeId,
      score: p.score,
      timeLeft: Math.max(0, Math.ceil(p.timeLeft)),
    })),
    playerCount: players.size,
    queueLength: queue.length,
  }
}

function broadcastPrizes() {
  io.emit('prizes', prizes)
}

function broadcastQueuePositions() {
  queue.forEach((id, idx) => {
    io.sockets.sockets.get(id)?.emit('queue_position', { position: idx + 1, total: queue.length })
  })
}

function assignSlot(socket: Socket, slot: Slot) {
  const reg = findByToken(socket.data.token)
  players.set(socket.id, {
    socketId: socket.id,
    token: socket.data.token,
    name: reg?.firstName ?? `Joueur ${slot}`,
    slot,
    clawX: PLAYER_START_X[slot],
    clawY: 0,
    phase: 'idle',
    grabbedPrizeId: null,
    score: 0,
    isMovingLeft: false,
    isMovingRight: false,
    timeLeft: TURN_DURATION,
    holdLeft: 0,
  })
  socket.emit('assigned', { slot, color: PLAYER_COLORS[slot] })
}

function tryAssignQueue() {
  while (queue.length > 0) {
    const slot = getFreeSlot()
    if (!slot) break
    const nextId = queue.shift()!
    const sock = io.sockets.sockets.get(nextId)
    if (!sock) continue
    assignSlot(sock, slot)
    broadcastQueuePositions()
    break
  }
}

function kickPlayer(socketId: string) {
  if (!players.has(socketId)) return
  releaseGrab(players.get(socketId)!)
  players.delete(socketId)
  io.sockets.sockets.get(socketId)?.emit('time_up')
  queue.push(socketId)
  broadcastQueuePositions()
  tryAssignQueue()
}

function releaseGrab(player: Player) {
  if (player.grabbedPrizeId === null) return
  const prize = prizes.find(p => p.id === player.grabbedPrizeId)
  if (prize) prize.grabbed = false
  player.grabbedPrizeId = null
  broadcastPrizes()
}

// The screen decides which physical ball sits under the claw; the server only
// decides whether the grab succeeds and which prize identity is taken.
function checkGrab(player: Player) {
  const available = prizes.filter(p => !p.grabbed)
  if (!available.length || Math.random() > GRAB_SUCCESS) return
  const prize = available[Math.floor(Math.random() * available.length)]
  prize.grabbed = true
  player.grabbedPrizeId = prize.id
  broadcastPrizes()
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
    if (player.phase === 'idle') {
      if (player.isMovingLeft) { player.clawX = Math.max(3, player.clawX - CLAW_SPEED); changed = true }
      else if (player.isMovingRight) { player.clawX = Math.min(97, player.clawX + CLAW_SPEED); changed = true }
    }

    if (player.phase === 'descending') {
      player.clawY = Math.min(100, player.clawY + GRAB_SPEED)
      changed = true
      if (player.clawY >= 100) {
        checkGrab(player)
        player.phase = 'ascending'
        player.holdLeft = BOTTOM_HOLD
      }
    } else if (player.phase === 'ascending') {
      changed = true
      if (player.holdLeft > 0) {
        player.holdLeft -= dt
      } else {
        player.clawY = Math.max(0, player.clawY - GRAB_SPEED)
        if (player.clawY <= 0) {
          if (player.grabbedPrizeId !== null) {
            const prize = prizes.find(p => p.id === player.grabbedPrizeId)
            player.score++
            recordWin(player.token, prize)
            io.emit('win', { prize, score: player.score, slot: player.slot, name: player.name })
            prizes = prizes.filter(p => p.id !== player.grabbedPrizeId)
            player.grabbedPrizeId = null
            broadcastPrizes()
            if (prizes.length === 0) {
              setTimeout(() => { prizes = freshPrizes(); broadcastPrizes() }, 3000)
            }
          }
          player.phase = 'idle'
        }
      }
    }

    player.timeLeft -= dt
    changed = true

    if (player.timeLeft <= 0 && player.phase === 'idle') {
      if (queue.length > 0) toKick.push(player.socketId)
      else player.timeLeft = TURN_DURATION
    }
  }

  for (const id of toKick) kickPlayer(id)
  if (toKick.length > 0) changed = true

  if (changed) io.emit('state', getState())
}, 16)

// ---- Socket handling ----

io.on('connection', (socket: Socket) => {
  const isScreen = socket.handshake.query.type === 'screen'
  if (isScreen) {
    setTheme(socket.handshake.query.theme)
    socket.emit('prizes', prizes)
    socket.emit('state', getState())
    return
  }

  // Only phones that went through the sign-up form may play.
  const reg = findByToken(socket.handshake.query.token)
  if (!reg) {
    socket.emit('auth_required')
    socket.disconnect(true)
    return
  }
  socket.data.token = reg.token
  socket.emit('profile', { firstName: reg.firstName })

  const slot = getFreeSlot()
  if (slot) assignSlot(socket, slot)
  else { queue.push(socket.id); broadcastQueuePositions() }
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
    const p = players.get(socket.id)
    if (p) {
      releaseGrab(p)
      players.delete(socket.id)
      tryAssignQueue()
    }
    io.emit('state', getState())
  })
})

// ---- API ----

app.set('trust proxy', 1)
app.use(express.json({ limit: '10kb' }))

app.post('/api/register', (req, res) => {
  if (!allowSignup(req.ip ?? '')) return res.status(429).json({ ok: false, error: 'Trop de tentatives, réessaie dans quelques minutes.' })
  const result = register(req.body)
  res.status(result.ok ? 200 : 400).json(result)
})

// Export of sign-ups and wins. Disabled unless ADMIN_TOKEN is set.
app.get('/api/admin/players.csv', (req, res) => {
  if (!adminKeyMatches(req.get('x-admin-token') ?? req.query.key)) return res.status(404).end()
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', 'attachment; filename="inscrits.csv"')
  res.send(exportCsv())
})

// ---- Static files ----

app.use(express.static(path.join(__dirname, 'dist')))
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'dist', 'index.html')))

const PORT = Number(process.env.PORT) || 3001
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`🎮 Server on http://localhost:${PORT}`)
})
