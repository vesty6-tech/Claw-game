import express from 'express'
import { createServer } from 'http'
import path from 'path'
import fs from 'fs'
import { Server } from 'socket.io'
import { adminApi } from './adminApi'
import { publicApi } from './publicApi'
import { Rooms, type RoomsOptions } from './rooms'

/** HTTP + socket.io server, without listening (tests listen on port 0). */
export function createApp(opts: { distDir: string } & RoomsOptions) {
  const app = express()
  const httpServer = createServer(app)
  const io = new Server(httpServer, { cors: { origin: '*' } })
  const rooms = new Rooms(io, { turnSeconds: opts.turnSeconds, roundSeconds: opts.roundSeconds, slice: opts.slice })

  app.set('trust proxy', 1)
  app.disable('x-powered-by')

  app.use('/api/admin', adminApi({ campaignChanged: id => rooms.refresh(id) }))
  app.use('/api', express.json({ limit: '10kb' }), publicApi())
  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Route inconnue.' }) })

  // SPA: /game/:slug, /play/:slug, /controller, /admin/... all load index.html; main.tsx routes.
  app.use(express.static(opts.distDir, { index: false }))
  const index = path.join(opts.distDir, 'index.html')
  app.get('*', (_req, res) => {
    if (!fs.existsSync(index)) return res.status(503).send('Build manquant : lancez « npm run build ».')
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(index)
  })

  return { app, httpServer, io, rooms }
}
