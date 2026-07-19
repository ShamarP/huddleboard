import { LoaderCircle, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

import { getPlayerHistory } from '../api'
import type { Player, PlayerHistoryResponse } from '../types'
import { PlayerAnalytics } from './charts/StatsCharts'

interface PlayerCardProps {
  player: Player
  onClose: () => void
}

function statTotal(history: PlayerHistoryResponse, season: number | null, field: string): number {
  return history.weeks.reduce((acc, week) => {
    if (season !== null && week.season !== season) return acc
    const value = week.stats[field]
    return acc + (typeof value === 'number' ? value : 0)
  }, 0)
}

export function PlayerCard({ player, onClose }: PlayerCardProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const [history, setHistory] = useState<PlayerHistoryResponse | null>(null)
  const [season, setSeason] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(Boolean(player.gsis_id))

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusFrame = window.requestAnimationFrame(() => dialogRef.current?.focus())

    return () => {
      window.cancelAnimationFrame(focusFrame)
      document.body.style.overflow = previousOverflow
      if (previouslyFocused?.isConnected) previouslyFocused.focus()
    }
  }, [])

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key !== 'Tab' || !dialogRef.current) return

    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    )
    if (!focusable.length) {
      event.preventDefault()
      return
    }
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || active === dialogRef.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  useEffect(() => {
    if (!player.gsis_id) return
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    setHistory(null)
    getPlayerHistory(player.gsis_id, null, controller.signal)
      .then((response) => {
        setHistory(response)
        setSeason(response.seasons[0] ?? null)
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'History could not be loaded.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [player.gsis_id])

  const summary = useMemo(() => {
    if (!history) return null
    const games = history.weeks.filter(
      (week) => season === null || week.season === season,
    ).length
    const ppr = statTotal(history, season, 'fantasy_points_ppr')
    return {
      games,
      ppr,
      pprPerGame: games ? ppr / games : 0,
      touchdowns:
        statTotal(history, season, 'passing_tds') +
        statTotal(history, season, 'rushing_tds') +
        statTotal(history, season, 'receiving_tds'),
    }
  }, [history, season])

  return (
    <div
      className="card-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className="player-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleDialogKeyDown}
      >
        <div className="player-card-head">
          <div>
            <span className="eyebrow">
              {player.position} · {player.team ?? 'FA'}
              {player.bye ? ` · Bye ${player.bye}` : ''}
            </span>
            <h2 id={titleId}>{player.name}</h2>
            <p>
              {player.age ? `Age ${player.age.toFixed(1)}` : 'Age —'}
              {player.draft_year ? ` · ${player.draft_year} class` : ''}
              {player.owned_percent !== null ? ` · ${player.owned_percent.toFixed(0)}% rostered` : ''}
            </p>
          </div>
          <button type="button" className="card-close" onClick={onClose} aria-label="Close player card">
            <X size={16} />
          </button>
        </div>

        <div className="stat-scoreboard">
          <div><span>ECR</span><strong>{player.rank.toFixed(1)}</strong></div>
          <div>
            <span>Expert range</span>
            <strong>{player.best_rank ?? '—'}–{player.worst_rank ?? '—'}</strong>
          </div>
          <div><span>Market</span><strong>{player.market_value?.toLocaleString() ?? '—'}</strong></div>
          <div>
            <span>PPR / game</span>
            <strong>{summary ? summary.pprPerGame.toFixed(1) : '—'}</strong>
          </div>
          <div><span>Games</span><strong>{summary?.games ?? '—'}</strong></div>
        </div>

        <div className="player-card-body">
          {!player.gsis_id && (
            <div className="player-card-note">
              No NFL game logs are linked to this player yet — usually a rookie or team defense.
            </div>
          )}
          {player.gsis_id && loading && (
            <div className="player-card-note">
              <LoaderCircle size={15} className="spin" /> Loading game logs…
            </div>
          )}
          {player.gsis_id && error && <div className="player-card-note">{error}</div>}
          {history && summary && (
            <>
              <div className="player-card-controls">
                <label className="select-field">
                  <span>Season</span>
                  <select
                    value={season ?? ''}
                    onChange={(event) => setSeason(Number(event.target.value))}
                  >
                    {history.seasons.map((year) => (
                      <option key={year} value={year}>{year}</option>
                    ))}
                  </select>
                </label>
                <span className="player-card-tally">
                  {summary.ppr.toFixed(1)} PPR pts · {summary.touchdowns} TD in {season}
                </span>
              </div>
              <PlayerAnalytics history={history} season={season} onWeekSelect={() => {}} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}
