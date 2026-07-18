export type Format =
  | 'redraft'
  | 'redraft-superflex'
  | 'dynasty'
  | 'dynasty-superflex'

export type TradeFormat = Extract<Format, 'dynasty' | 'dynasty-superflex'>

export interface Player {
  id: string
  name: string
  position: string
  team: string | null
  bye: number | null
  rank: number
  rank_sd: number | null
  best_rank: number | null
  worst_rank: number | null
  market_value: number | null
  age: number | null
  draft_year: number | null
  owned_percent: number | null
}

export interface PlayerPage {
  items: Player[]
  total: number
  format: Format
  updated_at: string
}

export interface SourceInfo {
  name: string
  dataset: string
  as_of: string
  url: string
}

export interface MetaResponse {
  season: number
  player_count: number
  formats: Format[]
  sources: SourceInfo[]
}

export interface TradeResult {
  send: { players: Player[]; total: number }
  receive: { players: Player[]; total: number }
  delta: number
  balance_percent: number
  verdict: string
  format: TradeFormat
  updated_at: string
}

export type BoardSort = 'rank' | 'value' | 'uncertainty'
