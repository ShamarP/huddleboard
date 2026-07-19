export interface RankedItem {
  id: string
  rank: number
}

const BASE_GAP = 2.0
const GAP_MULTIPLIER = 2
const GAP_WINDOW = 10
const MIN_SAMPLE = 4
const MIN_TIER_SIZE = 3

function median(values: number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * Assign a tier number to every player based on ECR gaps.
 *
 * Heuristic: walking the list in rank order, a new tier starts when the gap to
 * the previous player is at least max(2.0, 2x the median of the trailing
 * within-tier gaps). Guards that keep the noisy overall-ECR spacing of a
 * positional list from shredding into micro-tiers:
 * - the first few gaps only warm up the trailing window (no breaks), so the
 *   threshold reflects the list's typical spacing before it can fire;
 * - a tier must reach MIN_TIER_SIZE players before it can be closed;
 * - tier-break gaps are excluded from the window so a single cliff does not
 *   inflate the threshold for the next one.
 *
 * Tuned against live redraft RB data (145 players -> ~27 tiers of 3-10).
 * Intended for a single-position list; the caller gates on the position filter.
 */
export function computeTiers(players: readonly RankedItem[]): Map<string, number> {
  const tiers = new Map<string, number>()
  if (!players.length) return tiers

  const ordered = [...players].sort((a, b) => a.rank - b.rank)
  const trailingGaps: number[] = []
  let tier = 1
  let tierSize = 1
  tiers.set(ordered[0].id, tier)

  for (let i = 1; i < ordered.length; i += 1) {
    const gap = ordered[i].rank - ordered[i - 1].rank
    const warmedUp = trailingGaps.length >= MIN_SAMPLE
    const threshold = Math.max(BASE_GAP, GAP_MULTIPLIER * median(trailingGaps))
    if (warmedUp && tierSize >= MIN_TIER_SIZE && gap >= threshold) {
      tier += 1
      tierSize = 1
    } else {
      trailingGaps.push(gap)
      if (trailingGaps.length > GAP_WINDOW) trailingGaps.shift()
      tierSize += 1
    }
    tiers.set(ordered[i].id, tier)
  }

  return tiers
}
