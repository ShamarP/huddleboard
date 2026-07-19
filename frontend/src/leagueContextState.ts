import { createContext } from 'react'

import type { LeagueSummary, RosterEntry } from './types'

export interface LeagueContextValue {
  leagueId: string
  summary: LeagueSummary | null
  rosters: RosterEntry[]
  rosteredIds: Set<string> | undefined
  loading: boolean
  error: string | null
  connect: (leagueId: string) => boolean
  disconnect: () => void
}

export const LeagueContext = createContext<LeagueContextValue | null>(null)
