export interface DraftSettings {
  teams: number
  slot: number
  rounds: number
}

export const DEFAULT_SETTINGS: DraftSettings = { teams: 12, slot: 1, rounds: 16 }

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === 'number' ? Math.round(value) : Number.NaN
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

/** Normalize possibly-corrupt persisted settings into a valid DraftSettings. */
export function clampSettings(raw: unknown): DraftSettings {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Partial<DraftSettings>
  const teams = clampInt(source.teams, 8, 16, DEFAULT_SETTINGS.teams)
  const slot = clampInt(source.slot, 1, teams, Math.min(DEFAULT_SETTINGS.slot, teams))
  const rounds = clampInt(source.rounds, 1, 30, DEFAULT_SETTINGS.rounds)
  return { teams, slot, rounds }
}

/**
 * Which team slot is on the clock for a 1-based overall pick in a snake draft.
 * Odd rounds run 1..teams, even rounds run teams..1.
 */
export function slotOnClock(overall: number, teams: number): number {
  const round = Math.ceil(overall / teams)
  const indexInRound = (overall - 1) % teams
  return round % 2 === 1 ? indexInRound + 1 : teams - indexInRound
}

/** "round.pick" label for a 1-based overall pick, e.g. 31 in a 12-teamer -> "3.07". */
export function pickLabel(overall: number, teams: number): string {
  const round = Math.ceil(overall / teams)
  const pickInRound = ((overall - 1) % teams) + 1
  return `${round}.${String(pickInRound).padStart(2, '0')}`
}

export interface ClockState {
  /** 1-based overall pick currently on the clock; totalPicks + 1 once the draft is over. */
  nextOverall: number
  round: number
  label: string
  onClock: boolean
  /** 0 while on the clock, null once you have no remaining picks. */
  picksUntilMine: number | null
  myNextOverall: number | null
  myNextLabel: string | null
  draftOver: boolean
  totalPicks: number
}

/** Derive the live clock from how many picks have been made. */
export function deriveClock(draftedCount: number, settings: DraftSettings): ClockState {
  const { teams, slot, rounds } = settings
  const totalPicks = teams * rounds
  const nextOverall = draftedCount + 1

  if (nextOverall > totalPicks) {
    return {
      nextOverall,
      round: rounds,
      label: 'DONE',
      onClock: false,
      picksUntilMine: null,
      myNextOverall: null,
      myNextLabel: null,
      draftOver: true,
      totalPicks,
    }
  }

  let myNextOverall: number | null = null
  // My picks recur once per round, so the next one is at most 2 * teams - 1 picks out.
  const scanEnd = Math.min(totalPicks, nextOverall + 2 * teams)
  for (let pick = nextOverall; pick <= scanEnd; pick += 1) {
    if (slotOnClock(pick, teams) === slot) {
      myNextOverall = pick
      break
    }
  }

  return {
    nextOverall,
    round: Math.ceil(nextOverall / teams),
    label: pickLabel(nextOverall, teams),
    onClock: myNextOverall === nextOverall,
    picksUntilMine: myNextOverall === null ? null : myNextOverall - nextOverall,
    myNextOverall,
    myNextLabel: myNextOverall === null ? null : pickLabel(myNextOverall, teams),
    draftOver: false,
    totalPicks,
  }
}
