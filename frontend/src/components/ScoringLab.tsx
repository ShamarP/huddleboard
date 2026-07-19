import { Crosshair, SlidersHorizontal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { getDataStatus } from '../api'
import { useLeague } from '../useLeague'

import './scoring.css'

interface ScoringSettings {
  pass_yd: number
  pass_td: number
  pass_int: number
  rush_yd: number
  rush_td: number
  rec: number
  rec_yd: number
  rec_td: number
  te_rec_bonus: number
  fumble_lost: number
  two_pt: number
  fg_made: number
  pat_made: number
}

interface LeaderboardEntry {
  player_id: string
  name: string
  position: string
  team: string | null
  games: number
  points: number
  ppg: number
}

interface DefenseSplitEntry {
  defense: string
  games: number
  points_allowed_total: number
  points_allowed_per_game: number
}

const PPR_SETTINGS: ScoringSettings = {
  pass_yd: 0.04,
  pass_td: 4,
  pass_int: -2,
  rush_yd: 0.1,
  rush_td: 6,
  rec: 1,
  rec_yd: 0.1,
  rec_td: 6,
  te_rec_bonus: 0,
  fumble_lost: -2,
  two_pt: 2,
  fg_made: 3,
  pat_made: 1,
}

const FALLBACK_PRESETS: Record<string, ScoringSettings> = {
  standard: { ...PPR_SETTINGS, rec: 0 },
  half_ppr: { ...PPR_SETTINGS, rec: 0.5 },
  ppr: { ...PPR_SETTINGS },
  te_premium: { ...PPR_SETTINGS, te_rec_bonus: 0.5 },
}

const PRESET_LABELS: Record<string, string> = {
  standard: 'Standard',
  half_ppr: 'Half PPR',
  ppr: 'PPR',
  te_premium: 'TE premium',
}

const SETTING_FIELDS: Array<{ key: keyof ScoringSettings; label: string }> = [
  { key: 'pass_yd', label: 'Pass yd' },
  { key: 'pass_td', label: 'Pass TD' },
  { key: 'pass_int', label: 'INT' },
  { key: 'rush_yd', label: 'Rush yd' },
  { key: 'rush_td', label: 'Rush TD' },
  { key: 'rec', label: 'Reception' },
  { key: 'rec_yd', label: 'Rec yd' },
  { key: 'rec_td', label: 'Rec TD' },
  { key: 'te_rec_bonus', label: 'TE rec bonus' },
  { key: 'fumble_lost', label: 'Fumble lost' },
  { key: 'two_pt', label: '2-pt conv' },
  { key: 'fg_made', label: 'FG made' },
  { key: 'pat_made', label: 'PAT made' },
]

const boardPositions = ['ALL', 'QB', 'RB', 'WR', 'TE', 'K']
const lensPositions = ['QB', 'RB', 'WR', 'TE'] as const

const SLEEPER_KEY_BY_SETTING: Partial<Record<keyof ScoringSettings, string>> = {
  pass_yd: 'pass_yd',
  pass_td: 'pass_td',
  pass_int: 'pass_int',
  rush_yd: 'rush_yd',
  rush_td: 'rush_td',
  rec: 'rec',
  rec_yd: 'rec_yd',
  rec_td: 'rec_td',
  te_rec_bonus: 'bonus_rec_te',
  fumble_lost: 'fum_lost',
  fg_made: 'fgm',
  pat_made: 'xpm',
}

function settingsFromSleeper(scoring: Record<string, number>): ScoringSettings {
  const imported = { ...PPR_SETTINGS }
  for (const [setting, sleeperKey] of Object.entries(SLEEPER_KEY_BY_SETTING)) {
    const value = scoring[sleeperKey]
    if (typeof value === 'number') {
      imported[setting as keyof ScoringSettings] = value
    }
  }
  const twoPointValue = scoring['pass_2pt'] ?? scoring['rush_2pt'] ?? scoring['rec_2pt']
  if (typeof twoPointValue === 'number') imported.two_pt = twoPointValue
  return imported
}

async function postJson<T>(url: string, body: unknown, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok) throw new Error(`Request failed (${response.status})`)
  return response.json() as Promise<T>
}

export function ScoringLab() {
  const { summary: league } = useLeague()
  const scoringChoiceMade = useRef(false)
  const [presets, setPresets] = useState<Record<string, ScoringSettings>>(FALLBACK_PRESETS)
  const [activePreset, setActivePreset] = useState<string | null>('ppr')
  const [settings, setSettings] = useState<ScoringSettings>(PPR_SETTINGS)
  const [debouncedSettings, setDebouncedSettings] = useState<ScoringSettings>(PPR_SETTINGS)
  const [season, setSeason] = useState<number | null>(null)
  const [seasons, setSeasons] = useState<number[]>([])
  const [position, setPosition] = useState('ALL')
  const [lensPosition, setLensPosition] = useState<(typeof lensPositions)[number]>('RB')
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([])
  const [splits, setSplits] = useState<DefenseSplitEntry[]>([])
  const [boardLoading, setBoardLoading] = useState(true)
  const [lensLoading, setLensLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    getDataStatus(controller.signal)
      .then((status) => {
        const currentDataset = status.datasets.find(
          (dataset) =>
            dataset.dataset === 'current_player_stats' &&
            dataset.min_season === dataset.max_season &&
            dataset.max_season !== null &&
            dataset.max_season > status.history_end_season,
        )
        const end = currentDataset?.max_season ?? status.history_end_season
        const span = end - status.history_start_season + 1
        setSeasons(Array.from({ length: span }, (_, index) => end - index))
        setSeason((current) => current ?? end)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/scoring/presets', { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: Record<string, ScoringSettings> | null) => {
        if (payload) setPresets(payload)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!league || scoringChoiceMade.current) return
    scoringChoiceMade.current = true
    setActivePreset('league')
    setSettings(settingsFromSleeper(league.scoring))
  }, [league])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSettings(settings), 400)
    return () => window.clearTimeout(timer)
  }, [settings])

  useEffect(() => {
    if (season === null) return
    const controller = new AbortController()
    setBoardLoading(true)
    setError(null)
    postJson<{ season: number; items: LeaderboardEntry[] }>(
      '/api/scoring/leaderboard',
      { settings: debouncedSettings, season, position, min_games: 1, limit: 100 },
      controller.signal,
    )
      .then((payload) => setLeaders(payload.items))
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'Leaderboard could not be loaded.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setBoardLoading(false)
      })
    return () => controller.abort()
  }, [debouncedSettings, season, position])

  useEffect(() => {
    if (season === null) return
    const controller = new AbortController()
    setLensLoading(true)
    postJson<{ season: number; position: string; items: DefenseSplitEntry[] }>(
      '/api/scoring/defense-splits',
      { settings: debouncedSettings, season, position: lensPosition },
      controller.signal,
    )
      .then((payload) => setSplits(payload.items))
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : 'Matchup lens could not be loaded.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLensLoading(false)
      })
    return () => controller.abort()
  }, [debouncedSettings, season, lensPosition])

  const applyPreset = (name: string) => {
    scoringChoiceMade.current = true
    const preset = presets[name]
    if (!preset) return
    setActivePreset(name)
    setSettings({ ...preset })
  }

  const applyLeagueSettings = () => {
    scoringChoiceMade.current = true
    if (!league) return
    setActivePreset('league')
    setSettings(settingsFromSleeper(league.scoring))
  }

  const updateSetting = (key: keyof ScoringSettings, raw: string) => {
    scoringChoiceMade.current = true
    const value = Number(raw)
    if (Number.isNaN(value)) return
    setActivePreset(null)
    setSettings((current) => ({ ...current, [key]: value }))
  }

  const maxAllowed = splits.reduce(
    (max, item) => Math.max(max, item.points_allowed_per_game),
    0,
  )

  return (
    <section className="view-stack" aria-labelledby="scoring-title">
      <div className="view-heading">
        <div>
          <span className="eyebrow">Custom scoring engine</span>
          <h1 id="scoring-title">Scoring lab</h1>
          <p>Reprice every stat line under your league's rules, then find the soft matchups.</p>
        </div>
        <div className="segmented-control" aria-label="Scoring preset">
          {Object.keys(PRESET_LABELS).map((name) => (
            <button
              type="button"
              key={name}
              className={activePreset === name ? 'active' : ''}
              onClick={() => applyPreset(name)}
            >
              {PRESET_LABELS[name]}
            </button>
          ))}
          {league && (
            <button
              type="button"
              className={activePreset === 'league' ? 'active' : ''}
              onClick={applyLeagueSettings}
            >
              League rules
            </button>
          )}
        </div>
      </div>

      <div className="data-panel scoring-settings">
        <div className="panel-label">
          <span>
            <SlidersHorizontal size={13} aria-hidden="true" /> Scoring rules
            {activePreset === null && ' · custom'}
            {activePreset === 'league' && ` · ${league?.name ?? 'Sleeper'}`}
          </span>
          <span>points per stat</span>
        </div>
        <div className="scoring-settings-grid">
          {SETTING_FIELDS.map((field) => (
            <label key={field.key} className="scoring-field">
              <span>{field.label}</span>
              <input
                type="number"
                step="0.05"
                value={settings[field.key]}
                onChange={(event) => updateSetting(field.key, event.target.value)}
              />
            </label>
          ))}
          <label className="select-field">
            <span>Season</span>
            <select
              value={season ?? ''}
              disabled={season === null}
              onChange={(event) => setSeason(Number(event.target.value))}
            >
              {season === null && <option value="">Loading seasons…</option>}
              {seasons.map((year) => (
                <option key={year} value={year}>{year}</option>
              ))}
            </select>
          </label>
          <label className="select-field">
            <span>Position</span>
            <select value={position} onChange={(event) => setPosition(event.target.value)}>
              {boardPositions.map((item) => (
                <option key={item} value={item}>{item === 'ALL' ? 'All offense' : item}</option>
              ))}
            </select>
          </label>
        </div>
        {activePreset === 'league' && (
          <p className="scoring-import-note">
            Compatible Sleeper fields imported. Distance bonuses and other platform-specific
            bonuses are not included in this scoring model.
          </p>
        )}
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="scoring-layout">
        <div className="data-panel">
          <div className="panel-label">
            <span>Custom PPG leaderboard</span>
            <span>{season ?? '—'} · {boardLoading ? 'scoring…' : `${leaders.length} players`}</span>
          </div>
          {leaders.length > 0 ? (
            <div className="table-scroll scoring-table-scroll">
              <table className="player-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Player</th>
                    <th>Pos</th>
                    <th>Team</th>
                    <th>GP</th>
                    <th>Points</th>
                    <th>PPG</th>
                  </tr>
                </thead>
                <tbody>
                  {leaders.map((entry, index) => (
                    <tr key={entry.player_id}>
                      <td className="scoring-rank">{index + 1}</td>
                      <td>{entry.name}</td>
                      <td>
                        <span className={`position-tag position-${entry.position.toLowerCase()}`}>
                          {entry.position}
                        </span>
                      </td>
                      <td>{entry.team ?? 'FA'}</td>
                      <td>{entry.games}</td>
                      <td>{entry.points.toFixed(1)}</td>
                      <td className="scoring-ppg">{entry.ppg.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state">
              <strong>{boardLoading ? 'Scoring the season…' : 'No stat lines to score.'}</strong>
              <span>{boardLoading ? 'Applying your rules to every weekly line.' : 'Try another season or position.'}</span>
            </div>
          )}
        </div>

        <div className="data-panel">
          <div className="panel-label">
            <span>
              <Crosshair size={13} aria-hidden="true" /> Matchup lens
            </span>
            <span>softest defenses first</span>
          </div>
          <div className="scoring-lens-controls">
            <div className="segmented-control" aria-label="Lens position">
              {lensPositions.map((item) => (
                <button
                  type="button"
                  key={item}
                  className={lensPosition === item ? 'active' : ''}
                  onClick={() => setLensPosition(item)}
                >
                  {item}
                </button>
              ))}
            </div>
            <span className="scoring-lens-note">custom pts allowed to {lensPosition}s per game</span>
          </div>
          {splits.length > 0 ? (
            <ol className="scoring-lens-list">
              {splits.map((item, index) => (
                <li key={item.defense}>
                  <span className="scoring-rank">{index + 1}</span>
                  <span className="scoring-lens-team">{item.defense}</span>
                  <span className="scoring-lens-bar-track">
                    <span
                      className="scoring-lens-bar"
                      style={{ width: `${maxAllowed > 0 ? (item.points_allowed_per_game / maxAllowed) * 100 : 0}%` }}
                    />
                  </span>
                  <span className="scoring-lens-value">{item.points_allowed_per_game.toFixed(1)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="empty-state">
              <strong>{lensLoading ? 'Measuring defenses…' : 'No matchup data.'}</strong>
              <span>{lensLoading ? 'Summing points allowed by every defense.' : 'Try another season.'}</span>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
