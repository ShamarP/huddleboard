import { Activity } from 'lucide-react'
import { useMemo, useState } from 'react'

import type {
  DefenseHistoryResponse,
  PlayerHistoryResponse,
  WeeklyDefenseStats,
  WeeklyPlayerStats,
} from '../../types'
import {
  FootballBarChart,
  FootballLineChart,
  type FootballChartDatum,
  type FootballChartSeries,
} from './FootballCharts'

interface PlayerAnalyticsProps {
  history: PlayerHistoryResponse
  season: number | null
  onWeekSelect: (week: WeeklyPlayerStats) => void
}

interface DefenseAnalyticsProps {
  history: DefenseHistoryResponse
  season: number
  onWeekSelect: (week: WeeklyDefenseStats) => void
}

interface PlayerSeasonAggregate {
  season: number
  games: number
  ppr: number
  standard: number
  passingYards: number
  rushingYards: number
  receivingYards: number
  touchdowns: number
  fieldGoals: number
  fieldGoalAttempts: number
  shortFieldGoals: number
  mediumFieldGoals: number
  longFieldGoals: number
}

interface DefenseSeasonAggregate {
  season: number
  games: number
  pointsAllowed: number
  yardsAllowed: number
  sacks: number
  takeaways: number
  touchdowns: number
}

type AnalyticsLens = 'weekly' | 'seasons'

const palette = {
  orange: '#f25c2a',
  teal: '#2fa695',
  tealDark: '#176a61',
  blue: '#3f7e9b',
  gold: '#c5902f',
  ink: '#0b1f2a',
}

const fantasySeries: FootballChartSeries[] = [
  { key: 'ppr', label: 'PPR points', color: palette.orange },
  { key: 'average', label: 'Season average', color: palette.tealDark },
]
const playerYardSeries: FootballChartSeries[] = [
  { key: 'passing', label: 'Passing', color: palette.blue },
  { key: 'rushing', label: 'Rushing', color: palette.orange },
  { key: 'receiving', label: 'Receiving', color: palette.teal },
]
const scoringSeries: FootballChartSeries[] = [
  { key: 'touchdowns', label: 'Touchdowns', color: palette.orange },
  { key: 'fieldGoals', label: 'Field goals', color: palette.tealDark },
]
const kickingSeries: FootballChartSeries[] = [
  { key: 'made', label: 'FG made', color: palette.tealDark },
  { key: 'attempts', label: 'FG attempts', color: palette.gold },
  { key: 'pat', label: 'PAT made', color: palette.blue },
]
const kickingDistanceSeries: FootballChartSeries[] = [
  { key: 'short', label: '0–39 yards', color: palette.tealDark },
  { key: 'medium', label: '40–49 yards', color: palette.gold },
  { key: 'long', label: '50+ yards', color: palette.orange },
]
const defensePressureSeries: FootballChartSeries[] = [
  { key: 'sacks', label: 'Sacks', color: palette.blue },
  { key: 'takeaways', label: 'Takeaways', color: palette.orange },
  { key: 'touchdowns', label: 'Def/ST TD', color: palette.tealDark },
]
const defenseYardSeries: FootballChartSeries[] = [
  { key: 'passing', label: 'Passing allowed', color: palette.blue },
  { key: 'rushing', label: 'Rushing allowed', color: palette.orange },
]

function stat(stats: Record<string, unknown>, field: string): number {
  const value = stats[field]
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function round(value: number): number {
  return Math.round(value * 10) / 10
}

function AnalyticsHeader({ lens, onLensChange, context }: {
  lens: AnalyticsLens
  onLensChange: (lens: AnalyticsLens) => void
  context: string
}) {
  return (
    <header className="analytics-header">
      <div>
        <span><Activity size={14} /> Visual analysis</span>
        <h3>Read the game at a glance</h3>
        <p>{context}</p>
      </div>
      <div className="analytics-lens" aria-label="Chart time range">
        <button type="button" className={lens === 'weekly' ? 'active' : ''} onClick={() => onLensChange('weekly')}>
          Weekly form
        </button>
        <button type="button" className={lens === 'seasons' ? 'active' : ''} onClick={() => onLensChange('seasons')}>
          Season arc
        </button>
      </div>
    </header>
  )
}

function playerSeasonAggregates(history: PlayerHistoryResponse): PlayerSeasonAggregate[] {
  const bySeason = new Map<number, PlayerSeasonAggregate>()
  for (const week of history.weeks) {
    const current = bySeason.get(week.season) ?? {
      season: week.season,
      games: 0,
      ppr: 0,
      standard: 0,
      passingYards: 0,
      rushingYards: 0,
      receivingYards: 0,
      touchdowns: 0,
      fieldGoals: 0,
      fieldGoalAttempts: 0,
      shortFieldGoals: 0,
      mediumFieldGoals: 0,
      longFieldGoals: 0,
    }
    current.games += 1
    current.ppr += stat(week.stats, 'fantasy_points_ppr')
    current.standard += stat(week.stats, 'fantasy_points')
    current.passingYards += stat(week.stats, 'passing_yards')
    current.rushingYards += stat(week.stats, 'rushing_yards')
    current.receivingYards += stat(week.stats, 'receiving_yards')
    current.touchdowns += stat(week.stats, 'passing_tds') + stat(week.stats, 'rushing_tds') + stat(week.stats, 'receiving_tds') + stat(week.stats, 'special_teams_tds')
    current.fieldGoals += stat(week.stats, 'fg_made')
    current.fieldGoalAttempts += stat(week.stats, 'fg_att')
    current.shortFieldGoals += stat(week.stats, 'fg_made_0_19') + stat(week.stats, 'fg_made_20_29') + stat(week.stats, 'fg_made_30_39')
    current.mediumFieldGoals += stat(week.stats, 'fg_made_40_49')
    current.longFieldGoals += stat(week.stats, 'fg_made_50_59') + stat(week.stats, 'fg_made_60_')
    bySeason.set(week.season, current)
  }
  return [...bySeason.values()].sort((left, right) => left.season - right.season)
}

function defenseSeasonAggregates(history: DefenseHistoryResponse): DefenseSeasonAggregate[] {
  const bySeason = new Map<number, DefenseSeasonAggregate>()
  for (const week of history.weeks) {
    const current = bySeason.get(week.season) ?? {
      season: week.season,
      games: 0,
      pointsAllowed: 0,
      yardsAllowed: 0,
      sacks: 0,
      takeaways: 0,
      touchdowns: 0,
    }
    current.games += 1
    current.pointsAllowed += week.opponent_score
    current.yardsAllowed += week.total_yards_allowed
    current.sacks += week.sacks
    current.takeaways += week.takeaways
    current.touchdowns += week.defensive_tds + week.special_teams_tds
    bySeason.set(week.season, current)
  }
  return [...bySeason.values()].sort((left, right) => left.season - right.season)
}

export function PlayerAnalytics({ history, season, onWeekSelect }: PlayerAnalyticsProps) {
  const [lens, setLens] = useState<AnalyticsLens>('weekly')
  const effectiveSeason = season ?? history.seasons[0]
  const weeks = useMemo(
    () => history.weeks
      .filter((week) => week.season === effectiveSeason)
      .sort((left, right) => left.week - right.week),
    [effectiveSeason, history.weeks],
  )
  const weekByGame = useMemo(
    () => new Map(weeks.map((week) => [week.game_id, week])),
    [weeks],
  )
  const pprAverage = weeks.length > 0
    ? weeks.reduce((total, week) => total + stat(week.stats, 'fantasy_points_ppr'), 0) / weeks.length
    : 0
  const fantasyData: FootballChartDatum[] = weeks.map((week) => ({
    key: week.game_id,
    label: `W${week.week}`,
    context: `vs ${week.opponent_team ?? '—'}`,
    values: {
      ppr: round(stat(week.stats, 'fantasy_points_ppr')),
      average: round(pprAverage),
    },
  }))
  const kickingTotals = weeks.reduce(
    (totals, week) => {
      totals.made += stat(week.stats, 'fg_made')
      totals.attempts += stat(week.stats, 'fg_att')
      return totals
    },
    { made: 0, attempts: 0 },
  )
  const kickingAverage = kickingTotals.attempts > 0
    ? kickingTotals.made / kickingTotals.attempts * 100
    : 0
  const kickingAccuracyData: FootballChartDatum[] = weeks.map((week) => {
    const attempts = stat(week.stats, 'fg_att')
    return {
      key: week.game_id,
      label: `W${week.week}`,
      context: `vs ${week.opponent_team ?? '—'}`,
      values: {
        accuracy: attempts > 0 ? round(stat(week.stats, 'fg_made') / attempts * 100) : 0,
        average: round(kickingAverage),
      },
    }
  })
  const yardageData: FootballChartDatum[] = weeks.map((week) => ({
    key: week.game_id,
    label: `W${week.week}`,
    context: `vs ${week.opponent_team ?? '—'}`,
    values: {
      passing: stat(week.stats, 'passing_yards'),
      rushing: stat(week.stats, 'rushing_yards'),
      receiving: stat(week.stats, 'receiving_yards'),
    },
  }))
  const scoringData: FootballChartDatum[] = weeks.map((week) => ({
    key: week.game_id,
    label: `W${week.week}`,
    context: `vs ${week.opponent_team ?? '—'}`,
    values: {
      touchdowns: stat(week.stats, 'passing_tds') + stat(week.stats, 'rushing_tds') + stat(week.stats, 'receiving_tds') + stat(week.stats, 'special_teams_tds'),
      fieldGoals: stat(week.stats, 'fg_made'),
    },
  }))
  const kickingData: FootballChartDatum[] = weeks.map((week) => ({
    key: week.game_id,
    label: `W${week.week}`,
    context: `vs ${week.opponent_team ?? '—'}`,
    values: {
      made: stat(week.stats, 'fg_made'),
      attempts: stat(week.stats, 'fg_att'),
      pat: stat(week.stats, 'pat_made'),
    },
  }))
  const kickingDistanceData: FootballChartDatum[] = weeks.map((week) => ({
    key: week.game_id,
    label: `W${week.week}`,
    context: `vs ${week.opponent_team ?? '—'}`,
    values: {
      short: stat(week.stats, 'fg_made_0_19') + stat(week.stats, 'fg_made_20_29') + stat(week.stats, 'fg_made_30_39'),
      medium: stat(week.stats, 'fg_made_40_49'),
      long: stat(week.stats, 'fg_made_50_59') + stat(week.stats, 'fg_made_60_'),
    },
  }))
  const seasons = useMemo(() => playerSeasonAggregates(history), [history])
  const seasonFantasyData: FootballChartDatum[] = seasons.map((item) => ({
    key: String(item.season),
    label: String(item.season),
    context: `${item.games} games`,
    values: {
      ppr: round(item.ppr / item.games),
      standard: round(item.standard / item.games),
    },
  }))
  const seasonYardageData: FootballChartDatum[] = seasons.map((item) => ({
    key: String(item.season),
    label: String(item.season),
    context: `${item.games} games`,
    values: {
      passing: item.passingYards,
      rushing: item.rushingYards,
      receiving: item.receivingYards,
    },
  }))
  const seasonScoringData: FootballChartDatum[] = seasons.map((item) => ({
    key: String(item.season),
    label: String(item.season),
    context: `${item.games} games`,
    values: { touchdowns: item.touchdowns, fieldGoals: item.fieldGoals },
  }))
  const seasonKickingData: FootballChartDatum[] = seasons.map((item) => ({
    key: String(item.season),
    label: String(item.season),
    context: `${item.games} games`,
    values: {
      made: item.fieldGoals,
      attempts: item.fieldGoalAttempts,
      accuracy: item.fieldGoalAttempts > 0 ? round(item.fieldGoals / item.fieldGoalAttempts * 100) : 0,
    },
  }))
  const seasonKickingDistanceData: FootballChartDatum[] = seasons.map((item) => ({
    key: String(item.season),
    label: String(item.season),
    context: `${item.games} games`,
    values: {
      short: item.shortFieldGoals,
      medium: item.mediumFieldGoals,
      long: item.longFieldGoals,
    },
  }))
  const selectWeek = (gameId: string) => {
    const week = weekByGame.get(gameId)
    if (week) onWeekSelect(week)
  }

  return (
    <section className="analytics-deck" aria-label={`${history.name} charts`}>
      <AnalyticsHeader
        lens={lens}
        onLensChange={setLens}
        context={lens === 'weekly'
          ? `${effectiveSeason} weekly form. Select any mark to open that stat line.`
          : `${history.seasons.at(-1)}—${history.seasons[0]} regular-season trajectory.`}
      />
      <div className="analytics-chart-grid">
        {lens === 'weekly' ? (
          <>
            <FootballLineChart
              data={history.position === 'K' ? kickingAccuracyData : fantasyData}
              series={history.position === 'K'
                ? [
                  { key: 'accuracy', label: 'FG accuracy', color: palette.orange, suffix: '%' },
                  { key: 'average', label: 'Season average', color: palette.tealDark, suffix: '%' },
                ]
                : fantasySeries}
              eyebrow={history.position === 'K' ? `${effectiveSeason} kicking accuracy` : `${effectiveSeason} fantasy output`}
              title={history.position === 'K' ? 'Weekly field-goal accuracy' : 'Points pulse'}
              note={history.position === 'K' ? 'Make percentage against the season average.' : 'PPR scoring against this player’s season average.'}
              yLabel={history.position === 'K' ? 'Percent' : 'Points'}
              onSelect={selectWeek}
            />
            <FootballBarChart
              data={history.position === 'K' ? kickingDistanceData : yardageData}
              series={history.position === 'K' ? kickingDistanceSeries : playerYardSeries}
              eyebrow={history.position === 'K' ? 'Range report' : 'Weekly production mix'}
              title={history.position === 'K' ? 'Field goals by distance' : 'Yardage mix'}
              note={history.position === 'K' ? 'Made field goals grouped by kick distance.' : 'Passing, rushing, and receiving contribution each week.'}
              yLabel={history.position === 'K' ? 'Makes' : 'Yards'}
              stacked
              onSelect={selectWeek}
            />
            <FootballBarChart
              data={history.position === 'K' ? kickingData : scoringData}
              series={history.position === 'K' ? kickingSeries : scoringSeries}
              eyebrow={history.position === 'K' ? 'Kicking operation' : 'Scoring events'}
              title={history.position === 'K' ? 'Makes and attempts' : 'Trips to the end zone'}
              note={history.position === 'K' ? 'Field-goal volume and successful extra points.' : 'Touchdowns and made field goals by week.'}
              yLabel="Count"
              onSelect={selectWeek}
            />
          </>
        ) : (
          <>
            <FootballLineChart
              data={history.position === 'K' ? seasonKickingData : seasonFantasyData}
              series={history.position === 'K'
                ? [{ key: 'accuracy', label: 'FG accuracy', color: palette.orange, suffix: '%' }]
                : [
                  { key: 'ppr', label: 'PPR per game', color: palette.orange },
                  { key: 'standard', label: 'Standard per game', color: palette.tealDark },
                ]}
              eyebrow={history.position === 'K' ? 'Career accuracy' : 'Career scoring efficiency'}
              title={history.position === 'K' ? 'Field-goal accuracy' : 'Fantasy points per game'}
              note={history.position === 'K' ? 'Made field goals as a percentage of attempts.' : 'Per-game scoring keeps seasons with different workloads comparable.'}
              yLabel={history.position === 'K' ? 'Percent' : 'Points'}
            />
            <FootballBarChart
              data={history.position === 'K' ? seasonKickingDistanceData : seasonYardageData}
              series={history.position === 'K' ? kickingDistanceSeries : playerYardSeries}
              eyebrow={history.position === 'K' ? 'Career range report' : 'Season production'}
              title={history.position === 'K' ? 'Makes by distance' : 'Yards through the years'}
              note={history.position === 'K' ? 'Season totals split into short, medium, and long field goals.' : 'Total passing, rushing, and receiving yards by season.'}
              yLabel={history.position === 'K' ? 'Makes' : 'Yards'}
              stacked
            />
            <FootballBarChart
              data={history.position === 'K' ? seasonKickingData : seasonScoringData}
              series={history.position === 'K' ? kickingSeries.slice(0, 2) : scoringSeries}
              eyebrow={history.position === 'K' ? 'Career kicking volume' : 'Season scoring'}
              title={history.position === 'K' ? 'Field-goal record' : 'Scoring production'}
              note={history.position === 'K' ? 'Made field goals compared with attempts.' : 'Touchdowns and field goals across each season.'}
              yLabel="Count"
            />
          </>
        )}
      </div>
    </section>
  )
}

export function DefenseAnalytics({ history, season, onWeekSelect }: DefenseAnalyticsProps) {
  const [lens, setLens] = useState<AnalyticsLens>('weekly')
  const weeks = useMemo(
    () => history.weeks
      .filter((week) => week.season === season)
      .sort((left, right) => left.week - right.week),
    [history.weeks, season],
  )
  const weekByGame = useMemo(
    () => new Map(weeks.map((week) => [week.game_id, week])),
    [weeks],
  )
  const pointsAverage = weeks.length > 0
    ? weeks.reduce((total, week) => total + week.opponent_score, 0) / weeks.length
    : 0
  const pointsData: FootballChartDatum[] = weeks.map((week) => ({
    key: week.game_id,
    label: `W${week.week}`,
    context: `vs ${week.opponent_team}`,
    values: { points: week.opponent_score, average: round(pointsAverage) },
  }))
  const yardsData: FootballChartDatum[] = weeks.map((week) => ({
    key: week.game_id,
    label: `W${week.week}`,
    context: `vs ${week.opponent_team}`,
    values: { passing: week.passing_yards_allowed, rushing: week.rushing_yards_allowed },
  }))
  const pressureData: FootballChartDatum[] = weeks.map((week) => ({
    key: week.game_id,
    label: `W${week.week}`,
    context: `vs ${week.opponent_team}`,
    values: {
      sacks: week.sacks,
      takeaways: week.takeaways,
      touchdowns: week.defensive_tds + week.special_teams_tds,
    },
  }))
  const seasons = useMemo(() => defenseSeasonAggregates(history), [history])
  const seasonPointsData: FootballChartDatum[] = seasons.map((item) => ({
    key: String(item.season),
    label: String(item.season),
    context: `${item.games} games`,
    values: { points: round(item.pointsAllowed / item.games) },
  }))
  const seasonYardsData: FootballChartDatum[] = seasons.map((item) => ({
    key: String(item.season),
    label: String(item.season),
    context: `${item.games} games`,
    values: { yards: round(item.yardsAllowed / item.games) },
  }))
  const seasonPressureData: FootballChartDatum[] = seasons.map((item) => ({
    key: String(item.season),
    label: String(item.season),
    context: `${item.games} games`,
    values: { sacks: item.sacks, takeaways: item.takeaways, touchdowns: item.touchdowns },
  }))
  const selectWeek = (gameId: string) => {
    const week = weekByGame.get(gameId)
    if (week) onWeekSelect(week)
  }

  return (
    <section className="analytics-deck" aria-label={`${history.team} defense charts`}>
      <AnalyticsHeader
        lens={lens}
        onLensChange={setLens}
        context={lens === 'weekly'
          ? `${season} matchup signals. Lower points and yards are better.`
          : `${history.seasons.at(-1)}—${history.seasons[0]} defensive trajectory.`}
      />
      <div className="analytics-chart-grid">
        {lens === 'weekly' ? (
          <>
            <FootballLineChart
              data={pointsData}
              series={[
                { key: 'points', label: 'Points allowed', color: palette.orange },
                { key: 'average', label: 'Season average', color: palette.tealDark },
              ]}
              eyebrow={`${season} scoring resistance`}
              title="Points allowed pulse"
              note="Opponent score each week against the season baseline. Lower is better."
              yLabel="Points"
              onSelect={selectWeek}
            />
            <FootballBarChart
              data={yardsData}
              series={defenseYardSeries}
              eyebrow="Opponent production"
              title="Yards conceded"
              note="Passing and rushing yards allowed in each matchup."
              yLabel="Yards"
              stacked
              onSelect={selectWeek}
            />
            <FootballBarChart
              data={pressureData}
              series={defensePressureSeries}
              eyebrow="Disruption report"
              title="Pressure and takeaways"
              note="Impact plays that can swing fantasy-defense scoring."
              yLabel="Plays"
              onSelect={selectWeek}
            />
          </>
        ) : (
          <>
            <FootballLineChart
              data={seasonPointsData}
              series={[{ key: 'points', label: 'Points allowed per game', color: palette.orange }]}
              eyebrow="Scoring resistance"
              title="Points allowed by season"
              note="Average opponent score per game. Lower is better."
              yLabel="Points"
            />
            <FootballLineChart
              data={seasonYardsData}
              series={[{ key: 'yards', label: 'Yards allowed per game', color: palette.blue }]}
              eyebrow="Territory control"
              title="Yards allowed by season"
              note="Average total offense conceded per game. Lower is better."
              yLabel="Yards"
            />
            <FootballBarChart
              data={seasonPressureData}
              series={defensePressureSeries}
              eyebrow="Big-play production"
              title="Defensive impact plays"
              note="Season totals for sacks, takeaways, and return touchdowns."
              yLabel="Plays"
            />
          </>
        )}
      </div>
    </section>
  )
}
