import { Check, Plus } from 'lucide-react'

import type { Player } from '../types'

interface PlayerTableProps {
  players: Player[]
  showValue?: boolean
  selectedIds?: Set<string>
  actionLabel?: string
  onAction?: (player: Player) => void
}


export function PlayerTable({
  players,
  showValue = false,
  selectedIds,
  actionLabel = 'Add player',
  onAction,
}: PlayerTableProps) {
  if (!players.length) {
    return (
      <div className="empty-state">
        <strong>No players match this board.</strong>
        <span>Change the position or search term.</span>
      </div>
    )
  }

  return (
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
            {showValue && <th>Market</th>}
            {onAction && <th aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {players.map((player) => {
            const selected = selectedIds?.has(player.id) ?? false
            return (
              <tr key={player.id}>
                <td className="rank-number">
                  {player.rank < 10 ? player.rank.toFixed(1) : Math.round(player.rank)}
                </td>
                <td>
                  <div className="player-name">{player.name}</div>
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
                {showValue && (
                  <td className="market-value">
                    {player.market_value?.toLocaleString() ?? '—'}
                  </td>
                )}
                {onAction && (
                  <td className="action-cell">
                    <button
                      type="button"
                      className={`row-action ${selected ? 'is-selected' : ''}`}
                      onClick={() => onAction(player)}
                      aria-label={`${selected ? 'Remove' : actionLabel} ${player.name}`}
                    >
                      {selected ? <Check size={15} /> : <Plus size={15} />}
                    </button>
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
