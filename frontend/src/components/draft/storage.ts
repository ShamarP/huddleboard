export const SETTINGS_KEY = 'hb:draft:settings'
export const BOARD_KEY = 'hb:draft:board'
export const QUEUE_KEY = 'hb:draft:queue'

export type DraftedBy = 'mine' | 'other'

/** One recorded pick; overall pick number is its 1-based index in the picks array. */
export interface DraftPick {
  id: string
  by: DraftedBy
  name: string
  position: string
  team: string | null
}

export interface QueuedPlayer {
  id: string
  name: string
  position: string
  team: string | null
  rank: number
}

export function loadJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key)
    return raw === null ? null : JSON.parse(raw)
  } catch {
    return null
  }
}

export function saveJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or unavailable; draft state simply stops persisting.
  }
}

function isDraftedBy(value: unknown): value is DraftedBy {
  return value === 'mine' || value === 'other'
}

export function loadPicks(): DraftPick[] {
  const raw = loadJson(BOARD_KEY)
  const picks = raw && typeof raw === 'object' && 'picks' in raw ? raw.picks : null
  if (!Array.isArray(picks)) return []
  const valid: DraftPick[] = []
  for (const entry of picks as unknown[]) {
    if (!entry || typeof entry !== 'object') continue
    const id = 'id' in entry && typeof entry.id === 'string' ? entry.id : null
    const by = 'by' in entry && isDraftedBy(entry.by) ? entry.by : null
    if (id === null || by === null) continue
    valid.push({
      id,
      by,
      name: 'name' in entry && typeof entry.name === 'string' ? entry.name : 'Unknown player',
      position: 'position' in entry && typeof entry.position === 'string' ? entry.position : '—',
      team: 'team' in entry && typeof entry.team === 'string' ? entry.team : null,
    })
  }
  return valid
}

export function savePicks(picks: DraftPick[]): void {
  saveJson(BOARD_KEY, { picks })
}

export function loadQueue(): QueuedPlayer[] {
  const raw = loadJson(QUEUE_KEY)
  if (!Array.isArray(raw)) return []
  const valid: QueuedPlayer[] = []
  for (const entry of raw as unknown[]) {
    if (!entry || typeof entry !== 'object') continue
    const id = 'id' in entry && typeof entry.id === 'string' ? entry.id : null
    const name = 'name' in entry && typeof entry.name === 'string' ? entry.name : null
    if (id === null || name === null) continue
    const rank = 'rank' in entry && typeof entry.rank === 'number' && Number.isFinite(entry.rank) ? entry.rank : 0
    valid.push({
      id,
      name,
      position: 'position' in entry && typeof entry.position === 'string' ? entry.position : '—',
      team: 'team' in entry && typeof entry.team === 'string' ? entry.team : null,
      rank,
    })
  }
  return valid
}
