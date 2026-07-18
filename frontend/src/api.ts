import type {
  BoardSort,
  Format,
  MetaResponse,
  PlayerPage,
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
