import type { MeasureSpec } from '@/types'

/**
 * How the Top Regions panel encodes a value.
 * - `bar`: length from zero (ratio measures with a true zero, all values ≥ 0).
 * - `diverging`: a bar from the baseline (0 or the declared midpoint) to the
 *   value, left for below and right for above, with the baseline drawn.
 * - `dot`: a position mark on a common scale, for index-type measures whose
 *   zero is arbitrary (D5), with the base value drawn when it is in range.
 */
export type RankingEncoding = 'bar' | 'diverging' | 'dot'

export interface RankingScale {
  encoding: RankingEncoding
  /** Scale ends, pooled over every year of the displayed series (D57, R8.3). */
  min: number
  max: number
  /** The reference value bars grow from (0 or the midpoint); null for dots without a base in range. */
  baseline: number | null
}

/**
 * One scale for the rankings bars across every year of the series, so a
 * bar's length means the same value in each frame of playback (D38, D57,
 * R8.3). `pooled` holds every displayed value of the series (flagged values
 * left out, like the colour classes); `current` covers single-year data and
 * any frame value outside the pooled range (interpolated frames never are).
 */
export function rankingScale(
  pooled: readonly number[],
  current: readonly number[],
  measure: Pick<MeasureSpec, 'kind'>,
  midpoint?: number,
): RankingScale {
  let min = Infinity
  let max = -Infinity
  for (const list of [pooled, current]) {
    for (const v of list) {
      if (!Number.isFinite(v)) continue
      if (v < min) min = v
      if (v > max) max = v
    }
  }
  if (min === Infinity) return { encoding: 'bar', min: 0, max: 1, baseline: 0 }

  if (measure.kind === 'index') {
    // Interval-like: position, not length. The base value is the reference when it is in range.
    const base = midpoint ?? 100
    const spread = max - min || Math.abs(max) * 0.1 || 1
    const withBase = base >= min - spread && base <= max + spread
    const lo = withBase ? Math.min(min, base) : min
    const hi = withBase ? Math.max(max, base) : max
    const pad = (hi - lo || spread) * 0.04
    return { encoding: 'dot', min: lo - pad, max: hi + pad, baseline: withBase ? base : null }
  }

  const baseline = midpoint ?? 0
  if (min < baseline || midpoint !== undefined) {
    const lo = Math.min(min, baseline)
    const hi = Math.max(max, baseline)
    return { encoding: 'diverging', min: lo, max: hi === lo ? lo + 1 : hi, baseline }
  }
  return { encoding: 'bar', min: 0, max: max > 0 ? max : 1, baseline: 0 }
}

/**
 * Where a value's mark sits, as percentages of the track. A value equal to the
 * baseline gets width 0 (no sliver: a zero must not look like a small value).
 * Dots return `left` as the centre and width 0.
 */
export function rankingMark(value: number, scale: RankingScale): { left: number; width: number } {
  const span = scale.max - scale.min
  if (!Number.isFinite(value) || span <= 0) return { left: 0, width: 0 }
  const pos = (v: number) => Math.min(100, Math.max(0, ((v - scale.min) / span) * 100))
  if (scale.encoding === 'dot') return { left: pos(value), width: 0 }
  const base = pos(scale.baseline ?? 0)
  const at = pos(value)
  return { left: Math.min(base, at), width: Math.abs(at - base) }
}
