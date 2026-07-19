import type { DraftPick } from './storage'

interface SlotSpec {
  label: string
  eligible: readonly string[]
}

/** Typical lineup: QB / RB / RB / WR / WR / TE / FLEX / K / DST. */
const LINEUP: readonly SlotSpec[] = [
  { label: 'QB', eligible: ['QB'] },
  { label: 'RB1', eligible: ['RB'] },
  { label: 'RB2', eligible: ['RB'] },
  { label: 'WR1', eligible: ['WR'] },
  { label: 'WR2', eligible: ['WR'] },
  { label: 'TE', eligible: ['TE'] },
  { label: 'FLEX', eligible: ['RB', 'WR', 'TE'] },
  { label: 'K', eligible: ['K'] },
  { label: 'DST', eligible: ['DST'] },
]

export const STARTER_COUNT = LINEUP.length

export interface RosterSlot {
  label: string
  player: DraftPick | null
}

export interface RosterView {
  slots: RosterSlot[]
  bench: DraftPick[]
  countsByPosition: Record<string, number>
}

/**
 * Fill starting slots greedily in draft order: a player takes the first empty
 * slot they are eligible for (dedicated slots come before FLEX); everyone else
 * rides the bench.
 */
export function buildRoster(myPicks: readonly DraftPick[]): RosterView {
  const slots: RosterSlot[] = LINEUP.map((spec) => ({ label: spec.label, player: null }))
  const bench: DraftPick[] = []
  const countsByPosition: Record<string, number> = {}

  for (const pick of myPicks) {
    countsByPosition[pick.position] = (countsByPosition[pick.position] ?? 0) + 1
    const slotIndex = LINEUP.findIndex(
      (spec, index) => slots[index].player === null && spec.eligible.includes(pick.position),
    )
    if (slotIndex === -1) {
      bench.push(pick)
    } else {
      slots[slotIndex].player = pick
    }
  }

  return { slots, bench, countsByPosition }
}
