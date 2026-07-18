import { Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import { usePlayers } from '../usePlayers'
import type { Format, Player } from '../types'
import { PlayerTable } from './PlayerTable'

const formats: { value: Format; label: string }[] = [
  { value: 'redraft', label: 'Redraft' },
  { value: 'redraft-superflex', label: 'Redraft SF' },
  { value: 'dynasty', label: 'Dynasty' },
  { value: 'dynasty-superflex', label: 'Dynasty SF' },
]
const positions = ['ALL', 'QB', 'RB', 'WR', 'TE']

export function DraftBoard() {
  const [format, setFormat] = useState<Format>('redraft')
  const [position, setPosition] = useState('ALL')
  const [search, setSearch] = useState('')
  const [queue, setQueue] = useState<Player[]>([])
  const { data, error, loading } = usePlayers({
    format,
    position,
    search,
    limit: 150,
  })
  const selectedIds = useMemo(() => new Set(queue.map((player) => player.id)), [queue])
  const showValue = format.startsWith('dynasty')

  return (
    <section className="view-stack" aria-labelledby="draft-title">
      <div className="view-heading">
        <div>
          <span className="eyebrow">Consensus board</span>
          <h1 id="draft-title">Draft board</h1>
          <p>See expert range, roster context, and market value before the clock starts.</p>
        </div>
        <div className="heading-stat" aria-live="polite">
          <strong>{data?.total ?? '—'}</strong>
          <span>ranked players</span>
        </div>
      </div>

      <div className="play-strip" aria-label="Board status">
        <span>BOARD // {format.replace('-', ' ').toUpperCase()}</span>
        <span className="play-strip-yard">20</span>
        <span className="play-strip-yard">40</span>
        <span className="play-strip-center">50</span>
        <span className="play-strip-yard">40</span>
        <span className="play-strip-yard">20</span>
        <span>UPDATED // {data?.updated_at ?? 'CONNECTING'}</span>
      </div>

      <div className="control-deck">
        <div className="segmented-control" aria-label="League format">
          {formats.map((option) => (
            <button
              type="button"
              key={option.value}
              className={format === option.value ? 'active' : ''}
              onClick={() => setFormat(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="position-filter" aria-label="Position filter">
          {positions.map((item) => (
            <button
              type="button"
              key={item}
              className={position === item ? 'active' : ''}
              onClick={() => setPosition(item)}
            >
              {item === 'ALL' ? 'All positions' : item}
            </button>
          ))}
        </div>
        <label className="search-field">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">Search players</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Find a player"
          />
        </label>
      </div>

      {error && <div className="error-banner">{error}</div>}
      <div className="board-grid">
        <div className={`data-panel ${loading ? 'is-loading' : ''}`}>
          <div className="panel-label">
            <span>Player pool</span>
            <span>{loading ? 'Loading source…' : `${data?.items.length ?? 0} shown`}</span>
          </div>
          {loading && !data ? (
            <div className="loading-board" aria-label="Loading players" />
          ) : (
            <PlayerTable
              players={data?.items ?? []}
              showValue={showValue}
              selectedIds={selectedIds}
              onAction={(player) =>
                setQueue((current) =>
                  current.some((queued) => queued.id === player.id)
                    ? current.filter((queued) => queued.id !== player.id)
                    : [...current, player],
                )
              }
            />
          )}
        </div>

        <aside className="queue-panel" aria-label="Draft queue">
          <div className="queue-header">
            <span>Your queue</span>
            <strong>{queue.length.toString().padStart(2, '0')}</strong>
          </div>
          {queue.length === 0 ? (
            <div className="queue-empty">
              <span>+</span>
              <p>Add players from the board to build your watch list.</p>
            </div>
          ) : (
            <ol className="queue-list">
              {queue.map((player, index) => (
                <li key={player.id}>
                  <span className="queue-order">{String(index + 1).padStart(2, '0')}</span>
                  <span>
                    <strong>{player.name}</strong>
                    <small>{player.position} · {player.team ?? 'FA'} · ECR {player.rank.toFixed(1)}</small>
                  </span>
                  <button
                    type="button"
                    onClick={() => setQueue((current) => current.filter((item) => item.id !== player.id))}
                    aria-label={`Remove ${player.name} from queue`}
                  >
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ol>
          )}
          <div className="queue-note">Queue stays in this browser session.</div>
        </aside>
      </div>
    </section>
  )
}
