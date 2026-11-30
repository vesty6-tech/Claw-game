import path from 'path'
import { fileURLToPath } from 'url'
import { openDb, setDb, DATA_DIR } from './server/db'
import { migrate } from './server/migrations'
import { bootstrapData } from './server/legacy'
import { createApp } from './server/app'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

async function main() {
  const url = process.env.DATABASE_URL
  // Without DATABASE_URL (local dev), an embedded Postgres persisted under DATA_DIR.
  const db = await openDb(url ? { url } : { dataDir: path.join(DATA_DIR, 'pglite') })
  setDb(db)
  console.log(`[db] ${db.kind === 'pg' ? 'PostgreSQL (DATABASE_URL)' : `PGlite in ${path.join(DATA_DIR, 'pglite')}`}`)
  await migrate(db)
  await bootstrapData(db, DATA_DIR)
  if (!process.env.ADMIN_PASSWORD) console.warn('[admin] ADMIN_PASSWORD is not set: the back office is disabled.')

  const { httpServer, io, rooms } = createApp({ distDir: path.join(__dirname, 'dist') })
  const PORT = Number(process.env.PORT) || 3001
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`🎮 Server on http://localhost:${PORT}`)
  })

  let stopping = false
  const shutdown = async (signal: string) => {
    if (stopping) return
    stopping = true
    console.log(`[server] ${signal}: closing`)
    rooms.stopAll()
    io.close()
    // Let the endPlay writes queued by stopAll land before the pool closes.
    await new Promise(r => setTimeout(r, 300))
    await db.close().catch(() => {})
    process.exit(0)
  }
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
  process.on('SIGINT', () => void shutdown('SIGINT'))
}

main().catch(err => {
  console.error('[server] failed to start', err)
  process.exit(1)
})
