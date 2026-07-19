import { Database, Search, Shield, TrendingUp } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import {
  getDataStatus,
  getDefenseHistory,
  getDefenseSummaries,
  getPlayerHistory,
  searchHistoricalPlayers,
} from '../api'
import { DefenseAnalytics, PlayerAnalytics } from './charts/StatsCharts'
import type {
  DataStatusResponse,
  DefenseHistoryResponse,
  WeeklyDefenseStats,
  DefenseSummary,
  HistoricalPlayer,
  PlayerHistoryResponse,
  WeeklyPlayerStats,
} from '../types'

const positions = ['ALL', 'QB', 'RB', 'FB', 'WR', 'TE', 'K']

function statNumber(stats: Record<string, unknown>, field: string): number {
  const value = stats[field]
  return typeof value === 'number' ? value : 0
}

function displayStat(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? value.toLocaleString() : value.toFixed(2)
  }
  if (Array.isArray(value)) return value.join(', ') || '—'
  return value === null || value === undefined || value === '' ? '—' : String(value)
}

export function StatsExplorer() {
  const [mode, setMode] = useState<'players' | 'defenses'>('players')
  const [search, setSearch] = useState('')
  const [settledSearch, setSettledSearch] = useState('')
  const [position, setPosition] = useState('ALL')
  const [playerSeason, setPlayerSeason] = useState<number | null>(null)
  const [players, setPlayers] = useState<HistoricalPlayer[]>([])
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null)
  const [history, setHistory] = useState<PlayerHistoryResponse | null>(null)
  const [selectedWeek, setSelectedWeek] = useState<WeeklyPlayerStats | null>(null)
  const [defenseSeason, setDefenseSeason] = useState<number | null>(null)
  const [defenses, setDefenses] = useState<DefenseSummary[]>([])
  const [selectedTeam, setSelectedTeam] = useState<string | null>(null)
  const [defenseHistory, setDefenseHistory] = useState<DefenseHistoryResponse | null>(null)
  const [selectedDefenseWeek, setSelectedDefenseWeek] = useState<WeeklyDefenseStats | null>(null)
  const [status, setStatus] = useState<DataStatusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    getDataStatus(controller.signal)
      .then((response) => {
        const currentDataset = response.datasets.find(
          (dataset) =>
            dataset.dataset === 'current_player_stats' &&
            dataset.min_season === dataset.max_season &&
            dataset.max_season !== null &&
            dataset.max_season > response.history_end_season,
        )
        setStatus(response)
        setPlayerSeason((current) =>
          current ?? currentDataset?.max_season ?? response.history_end_season,
        )
        setDefenseSeason((current) => current ?? response.history_end_season)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => setSettledSearch(search), search.trim() ? 180 : 0)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (mode !== 'players') return
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    searchHistoricalPlayers(settledSearch, position, controller.signal)
      .then((response) => {
        setPlayers(response.items)
        setSelectedPlayerId((current) =>
          current && response.items.some((player) => player.player_id === current)
            ? current
            : response.items[0]?.player_id ?? null,
        )
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'Historical players could not be loaded.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [mode, settledSearch, position])

  useEffect(() => {
    if (mode !== 'players' || !selectedPlayerId) return
    const controller = new AbortController()
    setHistory(null)
    setSelectedWeek(null)
    setLoading(true)
    setError(null)
    getPlayerHistory(selectedPlayerId, null, controller.signal)
      .then(setHistory)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'Weekly history could not be loaded.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [mode, selectedPlayerId])
  useEffect(() => {
    if (!history) return
    setSelectedWeek(
      history.weeks.find((week) => playerSeason === null || week.season === playerSeason) ?? null,
    )
  }, [history, playerSeason])


  useEffect(() => {
    if (mode !== 'defenses' || defenseSeason === null) return
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    getDefenseSummaries(defenseSeason, controller.signal)
      .then((response) => {
        setDefenses(response.items)
        setSelectedTeam((current) =>
          current && response.items.some((team) => team.team === current)
            ? current
            : response.items[0]?.team ?? null,
        )
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'Defense history could not be loaded.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [mode, defenseSeason])

  useEffect(() => {
    if (mode !== 'defenses' || !selectedTeam) return
    const controller = new AbortController()
    setDefenseHistory(null)
    setSelectedDefenseWeek(null)
    getDefenseHistory(selectedTeam, null, controller.signal)
      .then(setDefenseHistory)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'Defense weeks could not be loaded.')
        }
      })
    return () => controller.abort()
  }, [mode, selectedTeam])
  const playerWeeks = useMemo(
    () => history?.weeks.filter(
      (week) => playerSeason === null || week.season === playerSeason,
    ) ?? [],
    [history, playerSeason],
  )
  const playerTotals = useMemo(
    () => playerWeeks.reduce(
      (totals, week) => {
        totals.touchdowns +=
          statNumber(week.stats, 'passing_tds') +
          statNumber(week.stats, 'rushing_tds') +
          statNumber(week.stats, 'receiving_tds') +
          statNumber(week.stats, 'special_teams_tds')
        totals.passingYards += statNumber(week.stats, 'passing_yards')
        totals.rushingYards += statNumber(week.stats, 'rushing_yards')
        totals.receivingYards += statNumber(week.stats, 'receiving_yards')
        totals.fieldGoals += statNumber(week.stats, 'fg_made')
        return totals
      },
      {
        touchdowns: 0,
        passingYards: 0,
        rushingYards: 0,
        receivingYards: 0,
        fieldGoals: 0,
      },
    ),
    [playerWeeks],
  )
  const defenseWeeks = useMemo(
    () => defenseHistory?.weeks.filter((week) => week.season === defenseSeason) ?? [],
    [defenseHistory, defenseSeason],
  )
  useEffect(() => {
    setSelectedDefenseWeek(defenseWeeks[0] ?? null)
  }, [defenseWeeks])

  const selectedDefense = useMemo(
    () => defenses.find((defense) => defense.team === selectedTeam) ?? null,
    [defenses, selectedTeam],
  )
  const playerStatsDataset = status?.datasets.find(
    (dataset) => dataset.dataset === 'weekly_player_stats',
  )
  const historySeasons = status
    ? Array.from(
        { length: status.history_end_season - status.history_start_season + 1 },
        (_, index) => status.history_end_season - index,
      )
    : []
  const currentPlayerDataset = status?.datasets.find(
    (dataset) =>
      dataset.dataset === 'current_player_stats' &&
      dataset.min_season === dataset.max_season &&
      dataset.max_season !== null &&
      dataset.max_season > status.history_end_season,
  )
  const currentPlayerSeason = currentPlayerDataset?.max_season
  const playerSeasons =
    currentPlayerSeason === null || currentPlayerSeason === undefined
      ? historySeasons
      : [currentPlayerSeason, ...historySeasons]

  return (
    <section className="view-stack" aria-labelledby="stats-title">
      <div className="view-heading">
        <div>
          <span className="eyebrow">
            {status
              ? `${status.history_start_season}—${Math.max(...playerSeasons)} archive`
              : 'Season archive'}
          </span>
          <h1 id="stats-title">Stats room</h1>
          <p>Every weekly nflverse stat line, stored locally and ready to inspect.</p>
        </div>
        <div className="format-switch stats-mode-switch" aria-label="Stats type">
          <button type="button" className={mode === 'players' ? 'active' : ''} onClick={() => setMode('players')}>
            Offensive players
          </button>
          <button type="button" className={mode === 'defenses' ? 'active' : ''} onClick={() => setMode('defenses')}>
            Team defenses
          </button>
        </div>
      </div>

      <div className="local-data-strip">
        <Database size={17} />
        <span>
          <strong>{playerStatsDataset?.row_count.toLocaleString() ?? '—'}</strong>
          weekly player records saved locally
        </span>
        <i />
        <span>{status?.database_path ?? 'Loading data status…'}</span>
        <span>{status ? `${(status.database_size_bytes / 1_048_576).toFixed(1)} MB` : '—'}</span>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {mode === 'players' ? (
        <>
          <div className="stats-controls">
            <label className="search-field search-field-wide">
              <Search size={18} aria-hidden="true" />
              <span className="sr-only">Search historical players</span>
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search ten seasons of players" />
            </label>
            <label className="select-field">
              <span>Position</span>
              <select value={position} onChange={(event) => setPosition(event.target.value)}>
                {positions.map((item) => <option key={item} value={item}>{item === 'ALL' ? 'All offense' : item}</option>)}
              </select>
            </label>
            <label className="select-field">
              <span>Season</span>
              <select
                value={playerSeason ?? 'ALL'}
                onChange={(event) => setPlayerSeason(event.target.value === 'ALL' ? null : Number(event.target.value))}
              >
                <option value="ALL">Full decade</option>
                {playerSeasons.map((season) => <option key={season} value={season}>{season}</option>)}
              </select>
            </label>
          </div>

          <div className="stats-layout">
            <aside className="history-player-list" aria-label="Historical players">
              <div className="panel-label"><span>Players</span><span>{players.length} shown</span></div>
              <div>
                {players.map((player) => (
                  <button
                    type="button"
                    key={player.player_id}
                    className={selectedPlayerId === player.player_id ? 'active' : ''}
                    onClick={() => setSelectedPlayerId(player.player_id)}
                  >
                    <span className={`position-tag position-${player.position.toLowerCase()}`}>{player.position}</span>
                    <span>
                      <strong>{player.name}</strong>
                      <small>{player.team ?? 'FA'} · {player.first_season}—{player.last_season}</small>
                    </span>
                    <b>{player.total_touchdowns} TD</b>
                  </button>
                ))}
                {!loading && players.length === 0 && <div className="stats-list-empty">No historical players match.</div>}
              </div>
            </aside>

            <div className="history-detail">
              {history ? (
                <>
                  <div className="history-profile">
                    <div className="history-headshot">
                      {history.headshot_url ? <img src={history.headshot_url} alt="" /> : <span>{history.position}</span>}
                    </div>
                    <div>
                      <span className="eyebrow">{history.position} // {playerSeason ?? 'Full decade'}</span>
                      <h2>{history.name}</h2>
                      <p>{playerWeeks.length} weekly appearances · {history.fields.length} recorded stat fields</p>
                    </div>
                  </div>

                  <div className="stat-scoreboard">
                    <div><span>Touchdowns</span><strong>{playerTotals.touchdowns.toLocaleString()}</strong></div>
                    <div><span>Pass yards</span><strong>{playerTotals.passingYards.toLocaleString()}</strong></div>
                    <div><span>Rush yards</span><strong>{playerTotals.rushingYards.toLocaleString()}</strong></div>
                    <div><span>Rec yards</span><strong>{playerTotals.receivingYards.toLocaleString()}</strong></div>
                    <div><span>Field goals</span><strong>{playerTotals.fieldGoals.toLocaleString()}</strong></div>
                  </div>

                  <PlayerAnalytics history={history} season={playerSeason} onWeekSelect={setSelectedWeek} />

                  <div className="history-table-wrap">
                    <table className="history-table">
                      <thead><tr><th>Week</th><th>Opp</th><th>Pass YD</th><th>Pass TD</th><th>Rush YD</th><th>Rush TD</th><th>REC</th><th>Rec YD</th><th>Rec TD</th><th>FG</th><th>PPR</th></tr></thead>
                      <tbody>
                        {playerWeeks.map((week) => (
                          <tr key={week.game_id} className={selectedWeek?.game_id === week.game_id ? 'active' : ''}>
                            <td><button type="button" onClick={() => setSelectedWeek(week)}>{week.season} · W{week.week}</button></td>
                            <td>{week.opponent_team ?? '—'}</td>
                            <td>{statNumber(week.stats, 'passing_yards').toLocaleString()}</td>
                            <td>{statNumber(week.stats, 'passing_tds')}</td>
                            <td>{statNumber(week.stats, 'rushing_yards').toLocaleString()}</td>
                            <td>{statNumber(week.stats, 'rushing_tds')}</td>
                            <td>{statNumber(week.stats, 'receptions')}</td>
                            <td>{statNumber(week.stats, 'receiving_yards').toLocaleString()}</td>
                            <td>{statNumber(week.stats, 'receiving_tds')}</td>
                            <td>{statNumber(week.stats, 'fg_made')}/{statNumber(week.stats, 'fg_att')}</td>
                            <td>{statNumber(week.stats, 'fantasy_points_ppr').toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {selectedWeek && (
                    <details className="raw-stat-drawer">
                      <summary>
                        <TrendingUp size={15} /> All {history.fields.length} fields · {selectedWeek.season} week {selectedWeek.week}
                      </summary>
                      <div className="raw-stat-grid">
                        {history.fields.map((field) => (
                          <div key={field}>
                            <span>{field.replaceAll('_', ' ')}</span>
                            <strong>{displayStat(selectedWeek.stats[field])}</strong>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </>
              ) : (
                <div className="stats-detail-empty">{loading ? 'Loading local history…' : 'Select a player.'}</div>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="stats-controls defense-controls">
            <div><Shield size={18} /><span>Defense totals use final opponent score plus nflverse team statistics.</span></div>
            <label className="select-field">
              <span>Season</span>
              <select
                value={defenseSeason ?? ''}
                disabled={defenseSeason === null}
                onChange={(event) => setDefenseSeason(Number(event.target.value))}
              >
                {defenseSeason === null && <option value="">Loading seasons…</option>}
                {historySeasons.map((season) => <option key={season} value={season}>{season}</option>)}
              </select>
            </label>
          </div>
          <div className="defense-grid">
            <aside className="defense-rankings">
              <div className="panel-label"><span>{defenseSeason} defenses</span><span>Pts allowed</span></div>
              {defenses.map((defense) => (
                <button type="button" key={defense.team} className={selectedTeam === defense.team ? 'active' : ''} onClick={() => setSelectedTeam(defense.team)}>
                  <strong>{defense.team}</strong>
                  <span>{defense.sacks.toFixed(0)} sacks · {defense.takeaways} takeaways</span>
                  <b>{defense.average_points_allowed.toFixed(1)}</b>
                </button>
              ))}
            </aside>
            <div className="history-detail defense-detail">
              {defenseSeason !== null && defenseHistory && selectedDefense ? (
                <>
                  <div className="history-profile defense-profile">
                    <div className="defense-shield"><Shield size={28} /></div>
                    <div><span className="eyebrow">Team defense // {defenseSeason}</span><h2>{defenseHistory.team}</h2><p>{selectedDefense.games} games · {selectedDefense.average_yards_allowed.toFixed(1)} yards allowed per game</p></div>
                  </div>
                  <div className="stat-scoreboard defense-scoreboard">
                    <div><span>Sacks</span><strong>{selectedDefense.sacks.toFixed(0)}</strong></div>
                    <div><span>Takeaways</span><strong>{selectedDefense.takeaways}</strong></div>
                    <div><span>Def/ST TD</span><strong>{selectedDefense.touchdowns}</strong></div>
                    <div><span>Pts allowed</span><strong>{selectedDefense.average_points_allowed.toFixed(1)}</strong></div>
                  </div>

                  <DefenseAnalytics history={defenseHistory} season={defenseSeason} onWeekSelect={setSelectedDefenseWeek} />
                  <div className="history-table-wrap">
                    <table className="history-table defense-history-table">
                      <thead><tr><th>Week</th><th>Opp</th><th>Score</th><th>Pass YD</th><th>Rush YD</th><th>Sacks</th><th>INT</th><th>FF</th><th>REC</th><th>TD</th></tr></thead>
                      <tbody>
                        {defenseWeeks.map((week) => (
                          <tr key={week.game_id} className={selectedDefenseWeek?.game_id === week.game_id ? 'active' : ''}>
                            <td><button type="button" onClick={() => setSelectedDefenseWeek(week)}>{week.season} · W{week.week}</button></td>
                            <td>{week.opponent_team}</td>
                            <td>{week.opponent_score}</td>
                            <td>{week.passing_yards_allowed.toFixed(0)}</td>
                            <td>{week.rushing_yards_allowed.toFixed(0)}</td>
                            <td>{week.sacks.toFixed(0)}</td>
                            <td>{week.interceptions}</td>
                            <td>{week.forced_fumbles}</td>
                            <td>{week.fumble_recoveries}</td>
                            <td>{week.defensive_tds + week.special_teams_tds}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : <div className="stats-detail-empty">Loading defense history…</div>}
            </div>
          </div>
        </>
      )}
    </section>
  )
}
