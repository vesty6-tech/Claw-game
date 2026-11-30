import path from 'path'
import fs from 'fs'

// One tiny interface over node-postgres (production, DATABASE_URL) and PGlite (local dev
// and tests). Both speak the same SQL; counts are always cast to ::int and dates to text
// in queries so the two drivers return the same JS types.

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>
}

export interface Db extends Queryable {
  kind: 'pg' | 'pglite'
  /** Runs fn inside BEGIN/COMMIT; rolls back on throw. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>
  close(): Promise<void>
}

export interface DbOptions {
  /** Postgres connection string; when absent PGlite is used. */
  url?: string
  /** PGlite data directory; undefined = in-memory (tests). */
  dataDir?: string
}

export async function openDb(opts: DbOptions): Promise<Db> {
  if (opts.url) return openPg(opts.url)
  return openPglite(opts.dataDir)
}

async function openPg(url: string): Promise<Db> {
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({ connectionString: url, max: 10 })
  pool.on('error', err => console.error('[db] idle client error', err))
  return {
    kind: 'pg',
    async query(sql, params) {
      const r = await pool.query(sql, params as unknown[])
      return { rows: r.rows }
    },
    async tx(fn) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const out = await fn({
          async query(sql, params) {
            const r = await client.query(sql, params as unknown[])
            return { rows: r.rows }
          },
        })
        await client.query('COMMIT')
        return out
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {})
        throw err
      } finally {
        client.release()
      }
    },
    close: () => pool.end(),
  }
}

async function openPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite')
  if (dataDir) fs.mkdirSync(path.dirname(dataDir), { recursive: true })
  const db = new PGlite(dataDir)
  await db.waitReady
  // PGlite runs one transaction at a time: other queries wait for it, which gives the same
  // isolation guarantees the row locks give on a real server.
  return {
    kind: 'pglite',
    async query(sql, params) {
      const r = await db.query(sql, params as unknown[])
      return { rows: r.rows as never[] }
    },
    tx: fn => db.transaction(tx => fn({
      async query(sql, params) {
        const r = await tx.query(sql, params as unknown[])
        return { rows: r.rows as never[] }
      },
    })),
    close: () => db.close(),
  }
}

// ---- Process-wide handle ----

let current: Db | null = null

export function setDb(db: Db) { current = db }

export function db(): Db {
  if (!current) throw new Error('Database not initialised')
  return current
}

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data')

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v)
