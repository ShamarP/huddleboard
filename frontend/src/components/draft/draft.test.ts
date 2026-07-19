import { describe, expect, it } from 'vitest'

import { buildRoster } from './roster'
import { clampSettings, deriveClock, pickLabel, slotOnClock } from './snake'
import type { DraftPick } from './storage'
import { computeTiers } from './tiers'

function pick(id: string, position: string): DraftPick {
  return {
    id,
    by: 'mine',
    name: id,
    position,
    team: null,
  }
}

describe('snake draft clock', () => {
  it('handles the turn at the end of consecutive snake rounds', () => {
    const settings = { teams: 12, slot: 12, rounds: 16 }

    expect(deriveClock(0, settings).picksUntilMine).toBe(11)
    expect(deriveClock(11, settings)).toMatchObject({
      nextOverall: 12,
      onClock: true,
      myNextLabel: '1.12',
    })
    expect(deriveClock(12, settings)).toMatchObject({
      nextOverall: 13,
      onClock: true,
      myNextLabel: '2.01',
    })
    expect(slotOnClock(13, 12)).toBe(12)
    expect(pickLabel(31, 12)).toBe('3.07')
  })

  it('normalizes corrupted persisted settings', () => {
    expect(clampSettings({ teams: 99, slot: -4, rounds: Number.NaN })).toEqual({
      teams: 16,
      slot: 1,
      rounds: 16,
    })
  })
})

describe('draft roster', () => {
  it('fills dedicated starters before flex and sends overflow to the bench', () => {
    const roster = buildRoster([
      pick('qb', 'QB'),
      pick('rb1', 'RB'),
      pick('rb2', 'RB'),
      pick('rb3', 'RB'),
      pick('wr1', 'WR'),
      pick('wr2', 'WR'),
      pick('wr3', 'WR'),
      pick('te', 'TE'),
      pick('k', 'K'),
      pick('dst', 'DST'),
    ])

    expect(roster.slots.map((slot) => slot.player?.id ?? null)).toEqual([
      'qb',
      'rb1',
      'rb2',
      'wr1',
      'wr2',
      'te',
      'rb3',
      'k',
      'dst',
    ])
    expect(roster.bench.map((player) => player.id)).toEqual(['wr3'])
  })
})

describe('consensus tiers', () => {
  it('starts a new tier only after a warmed-up rank gap', () => {
    const tiers = computeTiers([
      { id: 'a', rank: 1 },
      { id: 'b', rank: 1.5 },
      { id: 'c', rank: 2 },
      { id: 'd', rank: 2.5 },
      { id: 'e', rank: 3 },
      { id: 'f', rank: 10 },
    ])

    expect([...tiers.values()]).toEqual([1, 1, 1, 1, 1, 2])
  })
})
