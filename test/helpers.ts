import { openDb, setDb, type Db } from '../server/db'
import { migrate } from '../server/migrations'
import { createCampaign, parseCampaignInput } from '../server/campaigns'

export async function freshDb(): Promise<Db> {
  const db = await openDb({})
  setDb(db)
  await migrate(db)
  return db
}

const HOUR = 3600_000
let n = 0

export async function makeCampaign(over: Record<string, unknown> = {}) {
  const now = Date.now()
  return createCampaign(parseCampaignInput({
    slug: `test-${++n}-${Math.random().toString(36).slice(2, 7)}`,
    name: 'Campagne test',
    clientName: 'Client test',
    startsAt: new Date(now - HOUR).toISOString(),
    endsAt: new Date(now + HOUR).toISOString(),
    status: 'active',
    winProbability: 1,
    prizes: [],
    ...over,
  }))
}

export async function makePlayer(campaignId: string, email = `p${++n}@ex.com`) {
  const { db } = await import('../server/db')
  const r = await db().query<{ id: string; token: string }>(
    `INSERT INTO players (campaign_id, token, first_name, email, email_key, terms_version) VALUES ($1, gen_random_uuid(), 'Test', $2, $2, 'v') RETURNING id, token`,
    [campaignId, email])
  return r.rows[0]
}
