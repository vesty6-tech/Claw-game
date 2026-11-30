import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freshDb, makeCampaign } from './helpers'
import { migrate } from '../server/migrations'

test('migration 3 upgrades existing campaigns, defaults to claw and stays idempotent', async () => {
  const db = await freshDb()
  try {
    const existing = await makeCampaign()
    // Model a database that had finished migration 2 before this release.
    await db.query('ALTER TABLE campaigns DROP COLUMN game_type')
    await db.query('DELETE FROM schema_migrations WHERE version = 3')
    await migrate(db)
    const upgraded = await db.query<{ game_type: string }>('SELECT game_type FROM campaigns WHERE id = $1', [existing.id])
    assert.equal(upgraded.rows[0].game_type, 'claw')
    const fresh = await db.query<{ game_type: string }>(
      `INSERT INTO campaigns (slug, name, starts_at, ends_at) VALUES ('migration-new', 'New', now(), now() + interval '1 day') RETURNING game_type`)
    assert.equal(fresh.rows[0].game_type, 'claw')
    await assert.rejects(db.query("UPDATE campaigns SET game_type = 'other' WHERE id = $1", [existing.id]))
    await migrate(db)
    const versions = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM schema_migrations WHERE version = 3')
    assert.equal(versions.rows[0].n, 1)
  } finally {
    await db.close()
  }
})
