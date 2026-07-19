import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import type { ReactNode } from 'react'

import { getLeagueRostered, getLeagueRosters, getLeagueSummary } from './api'
import type { LeagueSummary, RosterEntry } from './types'
import { LeagueContext } from './leagueContextState'
import type { LeagueContextValue } from './leagueContextState'

const LEAGUE_STORAGE_KEY = 'hb:sleeperLeagueId'


function loadLeagueId(): string {
  try {
    return window.localStorage.getItem(LEAGUE_STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

function storeLeagueId(leagueId: string): void {
  try {
    if (leagueId) window.localStorage.setItem(LEAGUE_STORAGE_KEY, leagueId)
    else window.localStorage.removeItem(LEAGUE_STORAGE_KEY)
  } catch {
    // A blocked storage API must not prevent an in-memory league connection.
  }
}

export function LeagueProvider({ children }: { children: ReactNode }) {
  const [leagueId, setLeagueId] = useState(loadLeagueId)
  const [summary, setSummary] = useState<LeagueSummary | null>(null)
  const [rosters, setRosters] = useState<RosterEntry[]>([])
  const [rosteredPlayerIds, setRosteredPlayerIds] = useState<string[] | null>(null)
  const [loading, setLoading] = useState(Boolean(leagueId))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!leagueId) {
      setSummary(null)
      setRosters([])
      setRosteredPlayerIds(null)
      setLoading(false)
      setError(null)
      return
    }

    const controller = new AbortController()
    setLoading(true)
    setError(null)
    setSummary(null)
    setRosters([])
    setRosteredPlayerIds(null)

    Promise.all([
      getLeagueSummary(leagueId, controller.signal),
      getLeagueRosters(leagueId, controller.signal),
      getLeagueRostered(leagueId, controller.signal),
    ])
      .then(([leagueSummary, leagueRosters, rostered]) => {
        setSummary(leagueSummary)
        setRosters(leagueRosters)
        setRosteredPlayerIds(rostered.player_ids)
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            reason instanceof Error ? reason.message : 'Sleeper league data could not be loaded.',
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [leagueId])

  const connect = useCallback((candidate: string) => {
    const normalized = candidate.trim()
    if (!/^\d+$/.test(normalized)) {
      setError('Sleeper league IDs contain only numbers.')
      return false
    }
    storeLeagueId(normalized)
    setLeagueId(normalized)
    return true
  }, [])

  const disconnect = useCallback(() => {
    storeLeagueId('')
    setLeagueId('')
  }, [])

  const rosteredIds = useMemo(
    () => (rosteredPlayerIds === null ? undefined : new Set(rosteredPlayerIds)),
    [rosteredPlayerIds],
  )
  const value = useMemo<LeagueContextValue>(
    () => ({
      leagueId,
      summary,
      rosters,
      rosteredIds,
      loading,
      error,
      connect,
      disconnect,
    }),
    [leagueId, summary, rosters, rosteredIds, loading, error, connect, disconnect],
  )

  return <LeagueContext.Provider value={value}>{children}</LeagueContext.Provider>
}
