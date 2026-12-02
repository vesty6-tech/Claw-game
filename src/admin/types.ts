// Admin API types — mirror the back-office contract exactly (JSON, camelCase).

export type CampaignStatus = 'draft' | 'active' | 'archived'
export type CampaignState = 'draft' | 'upcoming' | 'live' | 'ended' | 'archived'
/** Which game the campaign runs: the claw ("Pince") or the slice game ("Éclats"). */
export type GameType = 'claw' | 'slice'
export const GAME_TYPES: readonly GameType[] = ['claw', 'slice']

export interface CampaignSummary {
  id: string
  slug: string
  name: string
  clientName: string
  startsAt: string
  endsAt: string
  status: CampaignStatus
  state: CampaignState
  /** Absent from servers older than the slice game: treat as 'claw'. */
  gameType?: GameType
  /** Total plays per person over the campaign (null = unlimited); may be absent from the list. */
  maxPlaysPerPlayer?: number | null
  /** Client logo shown in the game background (null = none). */
  logoUrl?: string | null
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
  gameType: GameType
  /** Total plays per person over the whole campaign; null = unlimited. */
  maxPlaysPerPlayer: number | null
  maxPlaysPerPlayerPerDay: number | null
  /** Only used by the claw. */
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
  /** Client logo shown in the game background (null = none); changed with uploadLogo/removeLogo. */
  logoUrl?: string | null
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
