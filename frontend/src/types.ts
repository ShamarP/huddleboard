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


export interface HistoricalPlayer {
  player_id: string
  name: string
  position: string
  team: string | null
  headshot_url: string | null
  first_season: number
  last_season: number
  games: number
  passing_yards: number
  rushing_yards: number
  receiving_yards: number
  total_touchdowns: number
  field_goals_made: number
}

export interface HistoricalPlayerPage {
  items: HistoricalPlayer[]
  total: number
  start_season: number
  end_season: number
}

export interface WeeklyPlayerStats {
  season: number
  week: number
  season_type: string
  game_id: string
  team: string | null
  opponent_team: string | null
  stats: Record<string, unknown>
}

export interface PlayerHistoryResponse {
  player_id: string
  name: string
  position: string
  headshot_url: string | null
  seasons: number[]
  fields: string[]
  totals: Record<string, number>
  weeks: WeeklyPlayerStats[]
}

export interface DefenseSummary {
  team: string
  season: number
  games: number
  sacks: number
  takeaways: number
  touchdowns: number
  average_points_allowed: number
  average_yards_allowed: number
}

export interface DefenseSummaryPage {
  items: DefenseSummary[]
  season: number
}

export interface WeeklyDefenseStats {
  season: number
  week: number
  season_type: string
  game_id: string
  team: string
  opponent_team: string
  opponent_score: number
  passing_yards_allowed: number
  rushing_yards_allowed: number
  total_yards_allowed: number
  sacks: number
  interceptions: number
  forced_fumbles: number
  fumble_recoveries: number
  takeaways: number
  defensive_tds: number
  special_teams_tds: number
  safeties: number
}

export interface DefenseHistoryResponse {
  team: string
  seasons: number[]
  totals: Record<string, number>
  weeks: WeeklyDefenseStats[]
}

export interface DatasetStatus {
  dataset: string
  table_name: string
  row_count: number
  min_season: number | null
  max_season: number | null
  source_as_of: string
  refreshed_at: string
  parquet_path: string
}

export interface DataStatusResponse {
  database_path: string
  database_size_bytes: number
  history_start_season: number
  history_end_season: number
  datasets: DatasetStatus[]
}
