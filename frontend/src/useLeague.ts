import { useContext } from 'react'

import { LeagueContext } from './leagueContextState'
import type { LeagueContextValue } from './leagueContextState'

export function useLeague(): LeagueContextValue {
  const context = useContext(LeagueContext)
  if (!context) throw new Error('useLeague must be used inside LeagueProvider.')
  return context
}
