import { Search, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'

import type { BoardSort, Format, Player } from '../types'
import { usePlayers } from '../usePlayers'
import { PlayerCard } from './PlayerCard'
import { PlayerTable } from './PlayerTable'

const formats: { value: Format; label: string }[] = [
  { value: 'redraft', label: 'Redraft' },
  { value: 'redraft-superflex', label: 'Redraft SF' },
  { value: 'dynasty', label: 'Dynasty' },
  { value: 'dynasty-superflex', label: 'Dynasty SF' },
]
const positions = ['ALL', 'QB', 'RB', 'WR', 'TE']

export function PlayerFinder() {
  const [format, setFormat] = useState<Format>('redraft')
  const [position, setPosition] = useState('ALL')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<BoardSort>('rank')
  const [cardPlayer, setCardPlayer] = useState<Player | null>(null)
  const showValue = format.startsWith('dynasty')
  const { data, error, loading } = usePlayers({
    format,
    position,
    search,
    sort:
      (sort === 'value' && !showValue) || (sort === 'adp' && format !== 'redraft')
        ? 'rank'
        : sort,
    limit: 200,
  })

  return (
    <section className="view-stack" aria-labelledby="finder-title">
      <div className="view-heading">
        <div>
          <span className="eyebrow">Scouting index</span>
          <h1 id="finder-title">Player finder</h1>
          <p>Search the full board and surface players experts disagree on.</p>
        </div>
        <div className="finder-key">
          <SlidersHorizontal size={18} />
          <span>Best → worst rank shows the expert confidence window.</span>
        </div>
      </div>

      <div className="finder-controls">
        <label className="search-field search-field-wide">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">Search players</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by player name"
          />
        </label>
        <label className="select-field">
          <span>Format</span>
          <select value={format} onChange={(event) => setFormat(event.target.value as Format)}>
            {formats.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <label className="select-field">
          <span>Position</span>
          <select value={position} onChange={(event) => setPosition(event.target.value)}>
            {positions.map((item) => (
              <option key={item} value={item}>{item === 'ALL' ? 'All positions' : item}</option>
            ))}
          </select>
        </label>
        <label className="select-field">
          <span>Order by</span>
          <select value={sort} onChange={(event) => setSort(event.target.value as BoardSort)}>
            <option value="rank">Consensus rank</option>
            <option value="uncertainty">Expert disagreement</option>
            {format === 'redraft' && <option value="adp">ADP edge (falls to you)</option>}
            {showValue && <option value="value">Market value</option>}
          </select>
        </label>
      </div>

      {error && <div className="error-banner">{error}</div>}
      <div className={`data-panel finder-panel ${loading ? 'is-loading' : ''}`}>
        <div className="panel-label">
          <span>{sort === 'uncertainty' ? 'High-variance players' : 'Scouting board'}</span>
          <span>{loading ? 'Loading source…' : `${data?.total ?? 0} matches · ${data?.updated_at ?? ''}`}</span>
        </div>
        {loading && !data ? (
          <div className="loading-board" aria-label="Loading players" />
        ) : (
          <PlayerTable
            players={data?.items ?? []}
            initialRows={80}
            resetKey={`${format}:${position}:${sort}:${data?.total ?? 0}:${data?.items[0]?.id ?? ''}`}
            showAdp={format === 'redraft'}
            showValue={showValue}
            onSelect={setCardPlayer}
          />
        )}
      </div>

      {cardPlayer && <PlayerCard player={cardPlayer} onClose={() => setCardPlayer(null)} />}
    </section>
  )
}
