import fs from 'fs'
import path from 'path'
import type { Db, Queryable } from './db'
import { emailKey } from './email'

// Append-only list: never edit a shipped migration, add a new one.
const MIGRATIONS: { version: number; name: string; sql: string; after?: (q: Queryable) => Promise<void> }[] = [
  {
    version: 1,
    name: 'campaigns, prizes, players, plays, wins',
    sql: `
      CREATE TABLE IF NOT EXISTS campaigns (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        slug text NOT NULL UNIQUE,
        client_name text NOT NULL DEFAULT '',
        name text NOT NULL,
        starts_at timestamptz NOT NULL,
        ends_at timestamptz NOT NULL,
        status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
        win_probability real NOT NULL DEFAULT 0.3 CHECK (win_probability >= 0 AND win_probability <= 1),
        max_plays_per_player_per_day int NULL CHECK (max_plays_per_player_per_day IS NULL OR max_plays_per_player_per_day > 0),
        ball_theme text NOT NULL DEFAULT 'studio',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS prizes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name text NOT NULL,
        description text NOT NULL DEFAULT '',
        stock_total int NOT NULL DEFAULT 0 CHECK (stock_total >= 0),
        weight int NOT NULL DEFAULT 1 CHECK (weight >= 0),
        daily_cap int NULL CHECK (daily_cap IS NULL OR daily_cap >= 0),
        sort_order int NOT NULL DEFAULT 0,
        active boolean NOT NULL DEFAULT true
      );
      CREATE INDEX IF NOT EXISTS prizes_campaign_idx ON prizes (campaign_id, sort_order);

      CREATE TABLE IF NOT EXISTS players (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        token uuid NOT NULL UNIQUE,
        first_name text NOT NULL,
        email text NOT NULL,
        marketing_opt_in boolean NOT NULL DEFAULT false,
        terms_version text NOT NULL,
        accepted_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (campaign_id, email)
      );
      CREATE INDEX IF NOT EXISTS players_campaign_idx ON players (campaign_id, accepted_at);

      CREATE TABLE IF NOT EXISTS plays (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        started_at timestamptz NOT NULL DEFAULT now(),
        ended_at timestamptz NULL,
        grabs int NOT NULL DEFAULT 0,
        result text NULL CHECK (result IS NULL OR result IN ('win', 'lose', 'no_grab'))
      );
      CREATE INDEX IF NOT EXISTS plays_campaign_idx ON plays (campaign_id, started_at);
      CREATE INDEX IF NOT EXISTS plays_player_idx ON plays (player_id, started_at);

      CREATE TABLE IF NOT EXISTS wins (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        play_id uuid NULL REFERENCES plays(id) ON DELETE SET NULL,
        prize_id uuid NOT NULL REFERENCES prizes(id),
        won_at timestamptz NOT NULL DEFAULT now(),
        claim_code text NOT NULL,
        redeemed_at timestamptz NULL,
        UNIQUE (campaign_id, claim_code)
      );
      CREATE INDEX IF NOT EXISTS wins_prize_idx ON wins (prize_id, won_at);
      CREATE INDEX IF NOT EXISTS wins_campaign_idx ON wins (campaign_id, won_at);
      CREATE INDEX IF NOT EXISTS wins_player_idx ON wins (player_id);
    `,
  },
  {
    version: 2,
    name: 'one participation per person: total play cap, email key, device links',
    sql: `
      ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS max_plays_per_player int NULL
        CHECK (max_plays_per_player IS NULL OR max_plays_per_player > 0);
      ALTER TABLE players ADD COLUMN IF NOT EXISTS email_key text NULL;
      CREATE INDEX IF NOT EXISTS players_email_key_idx ON players (campaign_id, email_key);

      CREATE TABLE IF NOT EXISTS player_devices (
        campaign_id uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        device_id text NOT NULL,
        player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        first_seen timestamptz NOT NULL DEFAULT now(),
        ip text NULL,
        user_agent text NULL,
        PRIMARY KEY (campaign_id, device_id)
      );
      CREATE INDEX IF NOT EXISTS player_devices_player_idx ON player_devices (player_id)
    `,
    after: async q => {
      const rows = (await q.query<{ id: string; email: string }>('SELECT id, email FROM players WHERE email_key IS NULL')).rows
      for (const r of rows) await q.query('UPDATE players SET email_key = $2 WHERE id = $1', [r.id, emailKey(r.email)])
    },
  },
  {
    version: 3,
    name: 'campaign game type: claw or slice (Éclats)',
    sql: `
      ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS game_type text NOT NULL DEFAULT 'claw'
        CHECK (game_type IN ('claw', 'slice'))
    `,
  },
  {
    version: 4,
    name: 'publish the seven-day Éclats demo alongside Digital Bike',
    sql: `
      INSERT INTO campaigns (slug, client_name, name, starts_at, ends_at, status, game_type, win_probability)
      SELECT 'eclats-demo', 'Démo', 'Éclats', LEAST(starts_at, now()) - interval '1 second',
             now() + interval '7 days', 'active', 'slice', 0
      FROM campaigns WHERE slug = 'digital-bike'
      ON CONFLICT (slug) DO NOTHING
    `,
  },
  {
    version: 5,
    name: 'client logo per campaign (shown in the game background)',
    sql: `
      ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS logo_updated_at timestamptz NULL;
      CREATE TABLE IF NOT EXISTS campaign_logos (
        campaign_id uuid PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
        mime text NOT NULL,
        data bytea NOT NULL
      )
    `,
    // The claw used to show one built-in logo (Digital Bike's) on every campaign: it now
    // belongs to that campaign only.
    after: q => seedBuiltInLogo(q),
  },
]

/** Give the built-in logo (Digital Bike's) to the `digital-bike` campaign if it has none. */
export async function seedBuiltInLogo(q: Queryable) {
  const file = [path.join(process.cwd(), 'public/brand/logo.png'), path.join(process.cwd(), 'dist/brand/logo.png')]
    .find(f => fs.existsSync(f))
  if (!file) return
  const c = (await q.query<{ id: string }>(`SELECT id FROM campaigns WHERE slug = 'digital-bike' AND logo_updated_at IS NULL`)).rows[0]
  if (!c) return
  await q.query(`INSERT INTO campaign_logos (campaign_id, mime, data) VALUES ($1, 'image/png', $2)
    ON CONFLICT (campaign_id) DO NOTHING`, [c.id, fs.readFileSync(file)])
  await q.query('UPDATE campaigns SET logo_updated_at = now() WHERE id = $1', [c.id])
}

export async function migrate(db: Db) {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version int PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`)
  for (const m of MIGRATIONS) {
    await db.tx(async q => {
      // Serialises concurrent boots (two Railway instances during a deploy overlap).
      await q.query('SELECT pg_advisory_xact_lock(724113)')
      const done = await q.query('SELECT 1 FROM schema_migrations WHERE version = $1', [m.version])
      if (done.rows.length) return
      for (const stmt of m.sql.split(';').map(s => s.trim()).filter(Boolean)) await q.query(stmt)
      await m.after?.(q)
      await q.query('INSERT INTO schema_migrations (version, name) VALUES ($1, $2)', [m.version, m.name])
      console.log(`[db] migration ${m.version} applied: ${m.name}`)
    })
  }
  // Plays left open by a crash or a redeploy: close them so stats stay right.
  await db.query(`UPDATE plays SET ended_at = now(),
    result = CASE WHEN EXISTS (SELECT 1 FROM wins w WHERE w.play_id = plays.id) THEN 'win'
                  WHEN grabs > 0 THEN 'lose' ELSE 'no_grab' END
    WHERE ended_at IS NULL`)
}
