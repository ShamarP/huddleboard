import { Check, Plus, UserCheck, UserX } from 'lucide-react'
import { Fragment, memo, useEffect, useState } from 'react'

import type { Player } from '../types'

export interface DraftedEntry {
  by: 'mine' | 'other'
  overall: number
  label: string
}

interface PlayerTableProps {
  players: Player[]
  showValue?: boolean
  showAdp?: boolean
  selectedIds?: Set<string>
  actionLabel?: string
  onAction?: (player: Player) => void
  onSelect?: (player: Player) => void
  /** Player id -> drafted entry; drafted rows are muted and lose their draft buttons. */
  drafted?: Map<string, DraftedEntry>
  /** When set, renders two per-row buttons: drafted by someone / drafted by me. */
  onDraft?: (player: Player, by: 'mine' | 'other') => void
  /** Player ids already rostered in the connected league; rows get a badge and muting. */
  rosteredIds?: Set<string>
  /** Player id -> tier number; a separator row renders whenever the tier increases. */
  tiers?: Map<string, number>
  /** Render large boards incrementally to keep initial interaction responsive. */
  initialRows?: number
  /** Resets incremental rendering when the underlying query changes. */
  resetKey?: string
}


export const PlayerTable = memo(function PlayerTable({
  players,
  showValue = false,
  showAdp = false,
  selectedIds,
  actionLabel = 'Add player',
  onAction,
  onSelect,
  drafted,
  onDraft,
  rosteredIds,
  tiers,
  initialRows,
  resetKey,
}: PlayerTableProps) {
  const [visibleCount, setVisibleCount] = useState(initialRows ?? players.length)

  useEffect(() => {
    setVisibleCount(initialRows ?? players.length)
  }, [initialRows, resetKey, players.length])

  const visiblePlayers =
    initialRows === undefined ? players : players.slice(0, visibleCount)
  if (!players.length) {
    return (
      <div className="empty-state">
        <strong>No players match this board.</strong>
        <span>Change the position or search term.</span>
      </div>
    )
  }

  const columnCount =
    6 + (showAdp ? 2 : 0) + (showValue ? 1 : 0) + (onDraft ? 1 : 0) + (onAction ? 1 : 0)
  let previousTier: number | undefined

  return (
    <>
      <div className="table-scroll">
      <table className="player-table">
        <thead>
          <tr>
            <th className="rank-column">ECR</th>
            <th>Player</th>
            <th>Pos</th>
            <th>Team</th>
            <th>Bye</th>
            <th>Expert range</th>
            {showAdp && <th>ADP</th>}
            {showAdp && <th>Edge</th>}
            {showValue && <th>Market</th>}
            {onDraft && <th className="draft-column">Draft</th>}
            {onAction && <th aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {visiblePlayers.map((player) => {
            const selected = selectedIds?.has(player.id) ?? false
            const draftedEntry = drafted?.get(player.id)
            const rostered = !draftedEntry && (rosteredIds?.has(player.id) ?? false)
            const tier = tiers?.get(player.id)
            const tierBreak =
              tier !== undefined && tier > 1 && (previousTier === undefined || tier > previousTier)
                ? tier
                : null
            if (tier !== undefined) previousTier = tier
            const rowClasses = [
              draftedEntry ? 'is-drafted' : '',
              draftedEntry?.by === 'mine' ? 'is-drafted-mine' : '',
              rostered ? 'is-rostered' : '',
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <Fragment key={player.id}>
                {tierBreak !== null && (
                  <tr className="tier-break-row">
                    <td colSpan={columnCount}>
                      <span>Tier {tierBreak}</span>
                    </td>
                  </tr>
                )}
                <tr className={rowClasses || undefined}>
                <td className="rank-number">
                  {player.rank < 10 ? player.rank.toFixed(1) : Math.round(player.rank)}
                </td>
                <td>
                  {onSelect ? (
                    <button
                      type="button"
                      className="player-name player-name-button"
                      onClick={() => onSelect(player)}
                    >
                      {player.name}
                    </button>
                  ) : (
                    <div className="player-name">{player.name}</div>
                  )}
                  {rostered && <span className="rostered-badge">Rostered</span>}
                  <div className="player-detail">
                    {player.age ? `Age ${player.age.toFixed(1)}` : 'Age —'}
                    {player.draft_year ? ` · ${player.draft_year} class` : ''}
                  </div>
                </td>
                <td>
                  <span className={`position-tag position-${player.position.toLowerCase()}`}>
                    {player.position}
                  </span>
                </td>
                <td className="utility-cell">{player.team ?? 'FA'}</td>
                <td className="utility-cell">{player.bye ?? '—'}</td>
                <td className="range-cell">
                  <span>{player.best_rank ?? '—'}</span>
                  <i aria-hidden="true" />
                  <span>{player.worst_rank ?? '—'}</span>
                </td>
                {showAdp && (
                  <td className="utility-cell">{player.adp?.toFixed(1) ?? '—'}</td>
                )}
                {showAdp && (
                  <td>
                    {player.adp_delta === null ? (
                      <span className="utility-cell">—</span>
                    ) : (
                      <span
                        className={`adp-edge ${player.adp_delta >= 3 ? 'is-value' : ''} ${player.adp_delta <= -3 ? 'is-reach' : ''}`}
                      >
                        {player.adp_delta > 0 ? '+' : ''}{player.adp_delta.toFixed(1)}
                      </span>
                    )}
                  </td>
                )}
                {showValue && (
                  <td className="market-value">
                    {player.market_value?.toLocaleString() ?? '—'}
                  </td>
                )}
                {onDraft && (
                  <td className="draft-cell">
                    {draftedEntry ? (
                      <span
                        className={`drafted-tag ${draftedEntry.by === 'mine' ? 'is-mine' : ''}`}
                      >
                        {draftedEntry.by === 'mine' ? 'MINE' : 'GONE'} {draftedEntry.label}
                      </span>
                    ) : (
                      <span className="draft-actions">
                        <button
                          type="button"
                          className="draft-button"
                          onClick={() => onDraft(player, 'other')}
                          aria-label={`Mark ${player.name} drafted by another team`}
                          title="Drafted by another team"
                        >
                          <UserX size={14} />
                        </button>
                        <button
                          type="button"
                          className="draft-button is-mine"
                          onClick={() => onDraft(player, 'mine')}
                          aria-label={`Mark ${player.name} drafted by me`}
                          title="Drafted by me"
                        >
                          <UserCheck size={14} />
                        </button>
                      </span>
                    )}
                  </td>
                )}
                {onAction && (
                  <td className="action-cell">
                    <button
                      type="button"
                      className={`row-action ${selected ? 'is-selected' : ''}`}
                      onClick={() => onAction(player)}
                      aria-label={`${selected ? 'Remove' : actionLabel} ${player.name}`}
                      disabled={Boolean(draftedEntry)}
                    >
                      {selected ? <Check size={15} /> : <Plus size={15} />}
                    </button>
                  </td>
                )}
                </tr>
              </Fragment>
            )
          })}
        </tbody>
      </table>
      </div>
      {visiblePlayers.length < players.length && (
        <div className="table-pagination">
          <span>
            Showing {visiblePlayers.length} of {players.length}
          </span>
          <button
            type="button"
            onClick={() =>
              setVisibleCount((current) =>
                Math.min(players.length, current + (initialRows ?? players.length)),
              )
            }
          >
            Show more players
          </button>
        </div>
      )}
    </>
  )
})
