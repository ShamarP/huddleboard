import { useEffect, useState } from 'react'

import { getPlayers } from './api'
import type { BoardSort, Format, PlayerPage } from './types'

interface Options {
  format: Format
  position?: string
  search?: string
  sort?: BoardSort
  limit?: number
}

export function usePlayers(options: Options) {
  const [data, setData] = useState<PlayerPage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const { format, position, search, sort, limit } = options

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    getPlayers({ format, position, search, sort, limit }, controller.signal)
      .then(setData)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'Player data could not be loaded.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [format, position, search, sort, limit])

  return { data, error, loading }
}
