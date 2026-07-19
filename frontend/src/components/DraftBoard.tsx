import { EyeOff, RotateCcw, Search, Settings2, Undo2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useLeague } from '../useLeague'
import { usePlayers } from '../usePlayers'
import type { Format, Player } from '../types'
import { PlayerCard } from './PlayerCard'
import { PlayerTable } from './PlayerTable'
import type { DraftedEntry } from './PlayerTable'
import { buildRoster, STARTER_COUNT } from './draft/roster'
import { clampSettings, deriveClock, pickLabel, slotOnClock } from './draft/snake'
import type { DraftSettings } from './draft/snake'
import {
  loadJson,
  loadPicks,
  loadQueue,
  QUEUE_KEY,
  saveJson,
  savePicks,
  SETTINGS_KEY,
} from './draft/storage'
import type { DraftedBy, DraftPick, QueuedPlayer } from './draft/storage'
import { computeTiers } from './draft/tiers'
import './draft.css'

const formats: { value: Format; label: string }[] = [
  { value: 'redraft', label: 'Redraft' },
  { value: 'redraft-superflex', label: 'Redraft SF' },
  { value: 'dynasty', label: 'Dynasty' },
  { value: 'dynasty-superflex', label: 'Dynasty SF' },
]
const positions = ['ALL', 'QB', 'RB', 'WR', 'TE', 'K', 'DST']
const teamCounts = [8, 9, 10, 11, 12, 13, 14, 15, 16]

export function DraftBoard() {
  const { rosteredIds } = useLeague()
  const [format, setFormat] = useState<Format>('redraft')
  const [position, setPosition] = useState('ALL')
  const [search, setSearch] = useState('')
  const [settings, setSettings] = useState<DraftSettings>(() => clampSettings(loadJson(SETTINGS_KEY)))
  const [picks, setPicks] = useState<DraftPick[]>(loadPicks)
  const [queue, setQueue] = useState<QueuedPlayer[]>(() => {
    const drafted = new Set(loadPicks().map((pick) => pick.id))
    return loadQueue().filter((entry) => !drafted.has(entry.id))
  })
  const [hideDrafted, setHideDrafted] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [cardPlayer, setCardPlayer] = useState<Player | null>(null)
  const { data, error, loading } = usePlayers({
    format,
    position,
    search,
    limit: 150,
  })

  useEffect(() => saveJson(SETTINGS_KEY, settings), [settings])
  useEffect(() => savePicks(picks), [picks])
  useEffect(() => saveJson(QUEUE_KEY, queue), [queue])


  const selectedIds = useMemo(() => new Set(queue.map((player) => player.id)), [queue])
  const showValue = format.startsWith('dynasty')
  const showAdp = format === 'redraft'

  const draftedMap = useMemo(() => {
    const map = new Map<string, DraftedEntry>()
    picks.forEach((pick, index) => {
      map.set(pick.id, {
        by: pick.by,
        overall: index + 1,
        label: pickLabel(index + 1, settings.teams),
      })
    })
    return map
  }, [picks, settings.teams])

  const visiblePlayers = useMemo(() => {
    const items = data?.items ?? []
    return hideDrafted ? items.filter((player) => !draftedMap.has(player.id)) : items
  }, [data, hideDrafted, draftedMap])

  const tiers = useMemo(() => {
    if (position === 'ALL' || !data?.items.length) return undefined
    return computeTiers(data.items)
  }, [position, data])

  const clock = deriveClock(picks.length, settings)
  const roster = useMemo(
    () => buildRoster(picks.filter((pick) => pick.by === 'mine')),
    [picks],
  )
  const benchTarget = Math.max(0, settings.rounds - STARTER_COUNT)

  const markDrafted = useCallback((player: Player, by: DraftedBy) => {
    setPicks((current) =>
      current.some((pick) => pick.id === player.id)
        ? current
        : [
            ...current,
            {
              id: player.id,
              by,
              name: player.name,
              position: player.position,
              team: player.team,
            },
          ],
    )
    setQueue((current) => current.filter((entry) => entry.id !== player.id))
  }, [])

  const toggleQueued = useCallback((player: Player) => {
    setQueue((current) =>
      current.some((entry) => entry.id === player.id)
        ? current.filter((entry) => entry.id !== player.id)
        : [
            ...current,
            {
              id: player.id,
              name: player.name,
              position: player.position,
              team: player.team,
              rank: player.rank,
            },
          ],
    )
  }, [])

  const undoLastPick = () => setPicks((current) => current.slice(0, -1))
  const resetDraft = () => {
    if (window.confirm('Reset the draft? All recorded picks will be cleared.')) {
      setPicks([])
    }
  }

  const updateSettings = (patch: Partial<DraftSettings>) => {
    setSettings((current) => clampSettings({ ...current, ...patch }))
  }

  const lastPick = picks.length ? picks[picks.length - 1] : null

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

      <div className={`draft-clock ${clock.onClock ? 'is-on-clock' : ''}`} aria-live="polite">
        <div className="clock-cell">
          <span className="clock-label">On the clock</span>
          <strong className="clock-value">
            {clock.draftOver ? 'DRAFT OVER' : `PICK ${clock.label}`}
          </strong>
          <span className="clock-detail">
            {clock.draftOver
              ? `${clock.totalPicks} picks made`
              : `overall ${clock.nextOverall} of ${clock.totalPicks} · slot ${slotOnClock(clock.nextOverall, settings.teams)}`}
          </span>
        </div>
        <div className="clock-cell">
          <span className="clock-label">Your turn</span>
          <strong className={`clock-value ${clock.onClock ? 'is-you' : ''}`}>
            {clock.onClock
              ? "YOU'RE UP"
              : clock.picksUntilMine === null
                ? 'NO PICKS LEFT'
                : `IN ${clock.picksUntilMine} ${clock.picksUntilMine === 1 ? 'PICK' : 'PICKS'}`}
          </strong>
          <span className="clock-detail">
            {clock.myNextLabel ? `your next pick ${clock.myNextLabel}` : 'sit back and heckle'}
          </span>
        </div>
        <div className="clock-cell">
          <span className="clock-label">Last pick</span>
          <strong className="clock-value">
            {lastPick ? lastPick.name.toUpperCase() : '—'}
          </strong>
          <span className="clock-detail">
            {lastPick
              ? `${pickLabel(picks.length, settings.teams)} · ${lastPick.by === 'mine' ? 'you' : 'another team'}`
              : 'no picks recorded'}
          </span>
        </div>
        <div className="clock-actions">
          <button type="button" onClick={undoLastPick} disabled={!picks.length}>
            <Undo2 size={14} /> Undo pick
          </button>
          <button type="button" onClick={resetDraft} disabled={!picks.length}>
            <RotateCcw size={14} /> Reset draft
          </button>
          <button
            type="button"
            className={settingsOpen ? 'active' : ''}
            onClick={() => setSettingsOpen((open) => !open)}
            aria-expanded={settingsOpen}
          >
            <Settings2 size={14} /> Settings
          </button>
        </div>
      </div>

      {settingsOpen && (
        <div className="draft-settings" aria-label="Draft settings">
          <label className="settings-field">
            <span>Teams</span>
            <select
              className="select-field"
              value={settings.teams}
              onChange={(event) => updateSettings({ teams: Number(event.target.value) })}
            >
              {teamCounts.map((count) => (
                <option key={count} value={count}>
                  {count} teams
                </option>
              ))}
            </select>
          </label>
          <label className="settings-field">
            <span>Your pick slot</span>
            <select
              className="select-field"
              value={settings.slot}
              onChange={(event) => updateSettings({ slot: Number(event.target.value) })}
            >
              {Array.from({ length: settings.teams }, (_, index) => index + 1).map((slot) => (
                <option key={slot} value={slot}>
                  Slot {slot}
                </option>
              ))}
            </select>
          </label>
          <label className="settings-field">
            <span>Rounds</span>
            <input
              type="number"
              min={1}
              max={30}
              value={settings.rounds}
              onChange={(event) => updateSettings({ rounds: Number(event.target.value) })}
            />
          </label>
          <p className="settings-note">
            Snake order · saved to this browser · {settings.teams * settings.rounds} total picks
          </p>
        </div>
      )}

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
        <button
          type="button"
          className={`hide-drafted-toggle ${hideDrafted ? 'active' : ''}`}
          onClick={() => setHideDrafted((value) => !value)}
          aria-pressed={hideDrafted}
        >
          <EyeOff size={14} /> Hide drafted
        </button>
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
            <span>{loading ? 'Loading source…' : `${visiblePlayers.length} available`}</span>
          </div>
          {loading && !data ? (
            <div className="loading-board" aria-label="Loading players" />
          ) : (
            <PlayerTable
              players={visiblePlayers}
              initialRows={50}
              resetKey={`${format}:${position}:${data?.total ?? 0}:${data?.items[0]?.id ?? ''}`}
              showValue={showValue}
              showAdp={showAdp}
              selectedIds={selectedIds}
              onSelect={setCardPlayer}
              onAction={toggleQueued}
              drafted={draftedMap}
              onDraft={markDrafted}
              rosteredIds={rosteredIds}
              tiers={tiers}
            />
          )}
        </div>

        <aside className="draft-rail" aria-label="Draft sidekick">
          <div className="roster-panel" aria-label="My roster">
            <div className="roster-header">
              <span>My roster</span>
              <strong>{roster.slots.filter((slot) => slot.player).length}/{STARTER_COUNT} starters</strong>
            </div>
            <ul className="roster-slots">
              {roster.slots.map((slot) => (
                <li key={slot.label} className={slot.player ? 'is-filled' : ''}>
                  <span className="roster-slot-label">{slot.label}</span>
                  {slot.player ? (
                    <span className="roster-slot-player">
                      <strong>{slot.player.name}</strong>
                      <small>{slot.player.position} · {slot.player.team ?? 'FA'}</small>
                    </span>
                  ) : (
                    <span className="roster-slot-empty">open</span>
                  )}
                </li>
              ))}
            </ul>
            <div className="roster-bench">
              <span className="roster-bench-label">
                Bench {roster.bench.length}/{benchTarget}
              </span>
              {roster.bench.length > 0 && (
                <ul>
                  {roster.bench.map((pick) => (
                    <li key={pick.id}>
                      {pick.name} <small>{pick.position}</small>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {Object.keys(roster.countsByPosition).length > 0 && (
              <div className="roster-counts">
                {Object.entries(roster.countsByPosition).map(([pos, count]) => (
                  <span key={pos}>
                    {pos} {count}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="queue-panel" aria-label="Draft queue">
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
            <div className="queue-note">Queue is saved in this browser and clears itself as players get drafted.</div>
          </div>
        </aside>
      </div>

      {cardPlayer && <PlayerCard player={cardPlayer} onClose={() => setCardPlayer(null)} />}
    </section>
  )
}
