import type {
  BoardSort,
  DataStatusResponse,
  DefenseHistoryResponse,
  DefenseSummaryPage,
  Format,
  HistoricalPlayerPage,
  LeagueSummary,
  MetaResponse,
  PlayerPage,
  PlayerHistoryResponse,
  RosteredResponse,
  RosterEntry,
  TradeFormat,
  TradePicksResponse,
  TradeResult,
} from './types'

async function request<T>(input: RequestInfo, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init)
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { detail?: unknown } | null
    const detail = payload?.detail
    const message =
      typeof detail === 'string'
        ? detail
        : Array.isArray(detail)
          ? detail
              .map((item) =>
                item && typeof item === 'object' && 'msg' in item ? String(item.msg) : '',
              )
              .filter(Boolean)
              .join(', ')
          : ''
    throw new Error(message || `Request failed with status ${response.status}`)
  }
  return response.json() as Promise<T>
}

const GET_CACHE_TTL_MS = 5 * 60 * 1000
const GET_CACHE_MAX_ENTRIES = 120

interface CachedGet {
  expiresAt: number
  promise: Promise<unknown>
}

const getCache = new Map<string, CachedGet>()

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) {
    return Promise.reject(new DOMException('The request was aborted.', 'AbortError'))
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new DOMException('The request was aborted.', 'AbortError'))
    signal.addEventListener('abort', abort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', abort)
        resolve(value)
      },
      (reason: unknown) => {
        signal.removeEventListener('abort', abort)
        reject(reason)
      },
    )
  })
}

function cachedGet<T>(url: string, signal?: AbortSignal): Promise<T> {
  const now = Date.now()
  let entry = getCache.get(url)
  if (!entry || entry.expiresAt <= now) {
    const promise = request<T>(url).catch((reason: unknown) => {
      getCache.delete(url)
      throw reason
    })
    entry = { expiresAt: now + GET_CACHE_TTL_MS, promise }
    if (getCache.size >= GET_CACHE_MAX_ENTRIES) {
      const oldestKey = getCache.keys().next().value
      if (oldestKey !== undefined) getCache.delete(oldestKey)
    }
    getCache.set(url, entry)
  }
  return abortable(entry.promise as Promise<T>, signal)
}

export function getMeta(signal?: AbortSignal): Promise<MetaResponse> {
  return cachedGet('/api/meta', signal)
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
  return cachedGet(`/api/players?${params}`, signal)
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

export function fetchTradePicks(
  format: 'dynasty' | 'dynasty-superflex',
  signal?: AbortSignal,
): Promise<TradePicksResponse> {
  return cachedGet(`/api/trades/picks?format=${format}`, signal)
}

export function searchHistoricalPlayers(
  search: string,
  position: string,
  signal?: AbortSignal,
): Promise<HistoricalPlayerPage> {
  const params = new URLSearchParams({ search, position, limit: '80' })
  return cachedGet(`/api/stats/players?${params}`, signal)
}

export function getPlayerHistory(
  playerId: string,
  season: number | null,
  signal?: AbortSignal,
): Promise<PlayerHistoryResponse> {
  const params = new URLSearchParams()
  if (season !== null) params.set('season', String(season))
  return cachedGet(`/api/stats/players/${encodeURIComponent(playerId)}?${params}`, signal)
}

export function getDefenseSummaries(
  season: number,
  signal?: AbortSignal,
): Promise<DefenseSummaryPage> {
  return cachedGet(`/api/stats/defenses?season=${season}`, signal)
}

export function getDefenseHistory(
  team: string,
  season: number | null,
  signal?: AbortSignal,
): Promise<DefenseHistoryResponse> {
  const params = new URLSearchParams()
  if (season !== null) params.set('season', String(season))
  return cachedGet(`/api/stats/defenses/${encodeURIComponent(team)}?${params}`, signal)
}

export function getDataStatus(signal?: AbortSignal): Promise<DataStatusResponse> {
  return cachedGet('/api/data/status', signal)
}

export function getLeagueSummary(
  leagueId: string,
  signal?: AbortSignal,
): Promise<LeagueSummary> {
  return cachedGet(`/api/league/${encodeURIComponent(leagueId)}`, signal)
}

export function getLeagueRosters(
  leagueId: string,
  signal?: AbortSignal,
): Promise<RosterEntry[]> {
  return cachedGet(`/api/league/${encodeURIComponent(leagueId)}/rosters`, signal)
}

export function getLeagueRostered(
  leagueId: string,
  signal?: AbortSignal,
): Promise<RosteredResponse> {
  return cachedGet(`/api/league/${encodeURIComponent(leagueId)}/rostered`, signal)
}
