// Admin API types — mirror the back-office contract exactly (JSON, camelCase).

export type CampaignStatus = 'draft' | 'active' | 'archived'
export type CampaignState = 'draft' | 'upcoming' | 'live' | 'ended' | 'archived'

export interface CampaignSummary {
  id: string
  slug: string
  name: string
  clientName: string
  startsAt: string
  endsAt: string
  status: CampaignStatus
  state: CampaignState
  players: number
  plays: number
  wins: number
  prizesRemaining: number
  prizesTotal: number
}

export interface PrizeInput {
  id?: string
  name: string
  description: string
  stockTotal: number
  weight: number
  dailyCap: number | null
  active: boolean
}

export interface Prize extends PrizeInput {
  id: string
  sortOrder?: number
  won: number
  remaining: number
}

export interface CampaignInput {
  slug: string
  name: string
  clientName: string
  startsAt: string
  endsAt: string
  status: CampaignStatus
  winProbability: number
  maxPlaysPerPlayerPerDay: number | null
  ballTheme: string
  prizes: PrizeInput[]
}

export interface Campaign extends Omit<CampaignInput, 'prizes'> {
  id: string
  state: CampaignState
  createdAt: string
  updatedAt: string
  prizes: Prize[]
  urls: { screen: string; play: string }
}

export interface Stats {
  /** Effective range (Paris calendar days) the server used. */
  range?: { from: string; to: string }
  totals: {
    players: number
    optIns: number
    optInRate: number
    plays: number
    uniquePlayers: number
    /** Balls brought up; each one triggers a draw. */
    grabs: number
    wins: number
    /** wins / grabs */
    winRate: number
    redeemed: number
  }
  byDay: { date: string; players: number; plays: number; wins: number }[]
  byHour: { hour: number; plays: number }[]
  prizes: { id: string; name: string; stockTotal: number; won: number; remaining: number; redeemed: number }[]
}

export interface PlayerWin {
  prizeName: string
  claimCode: string
  wonAt: string
  redeemedAt: string | null
}

export interface PlayerRow {
  id: string
  firstName: string
  email: string
  marketingOptIn: boolean
  acceptedAt: string
  plays: number
  wins: PlayerWin[]
}

export interface PlayersPage {
  total: number
  items: PlayerRow[]
}

export interface Win {
  id: string
  wonAt: string
  prizeName: string
  claimCode: string
  redeemedAt: string | null
  player: { firstName: string; email: string }
}

export const BALL_THEMES = ['studio', 'neon', 'pastel', 'silver'] as const

export interface StatsRange { from?: string; to?: string }
