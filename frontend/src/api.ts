import type {
  BoardSort,
  DataStatusResponse,
  DefenseHistoryResponse,
  DefenseSummaryPage,
  Format,
  HistoricalPlayerPage,
  MetaResponse,
  PlayerPage,
  PlayerHistoryResponse,
  TradeFormat,
  TradeResult,
} from './types'

async function request<T>(input: RequestInfo, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init)
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { detail?: string } | null
    throw new Error(payload?.detail ?? `Request failed with status ${response.status}`)
  }
  return response.json() as Promise<T>
}

export function getMeta(signal?: AbortSignal): Promise<MetaResponse> {
  return request('/api/meta', { signal })
}

export function getPlayers(
  options: {
    format: Format
    position?: string
    search?: string
    sort?: BoardSort
    limit?: number
  },
  signal?: AbortSignal,
): Promise<PlayerPage> {
  const params = new URLSearchParams({
    format: options.format,
    position: options.position ?? 'ALL',
    search: options.search ?? '',
    sort: options.sort ?? 'rank',
    limit: String(options.limit ?? 100),
  })
  return request(`/api/players?${params}`, { signal })
}

export function evaluateTrade(
  format: TradeFormat,
  send: string[],
  receive: string[],
  signal?: AbortSignal,
): Promise<TradeResult> {
  return request('/api/trades/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ format, send, receive }),
    signal,
  })
}

export function searchHistoricalPlayers(
  search: string,
  position: string,
  signal?: AbortSignal,
): Promise<HistoricalPlayerPage> {
  const params = new URLSearchParams({ search, position, limit: '80' })
  return request(`/api/stats/players?${params}`, { signal })
}

export function getPlayerHistory(
  playerId: string,
  season: number | null,
  signal?: AbortSignal,
): Promise<PlayerHistoryResponse> {
  const params = new URLSearchParams()
  if (season !== null) params.set('season', String(season))
  return request(`/api/stats/players/${encodeURIComponent(playerId)}?${params}`, { signal })
}

export function getDefenseSummaries(
  season: number,
  signal?: AbortSignal,
): Promise<DefenseSummaryPage> {
  return request(`/api/stats/defenses?season=${season}`, { signal })
}

export function getDefenseHistory(
  team: string,
  season: number | null,
  signal?: AbortSignal,
): Promise<DefenseHistoryResponse> {
  const params = new URLSearchParams()
  if (season !== null) params.set('season', String(season))
  return request(`/api/stats/defenses/${encodeURIComponent(team)}?${params}`, { signal })
}

export function getDataStatus(signal?: AbortSignal): Promise<DataStatusResponse> {
  return request('/api/data/status', { signal })
}
