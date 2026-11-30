import { bisectCenter } from 'd3-array'
import { scaleBand, scaleLinear, type ScaleBand, type ScaleLinear } from 'd3-scale'
import { area, line } from 'd3-shape'

/**
 * The d3 maths every chart shares: scales, paths and the nearest point under
 * the pointer. Pure functions, so they run on the server and in unit tests;
 * `chartKit.tsx` re-exports them beside the React pieces.
 */

/** A value axis from its nice ticks (`niceTicks`): the first tick at `bottom`, the last at `top`. */
export function tickScale(ticks: readonly number[], bottom: number, top: number): ScaleLinear<number, number> {
  return scaleLinear().domain([ticks[0], ticks[ticks.length - 1]]).range([bottom, top])
}

/** Calendar years to pixels; a single year gets a one-year domain so it sits at `r0`. */
export function yearScale(years: readonly number[], r0: number, r1: number): ScaleLinear<number, number> {
  const first = years[0] ?? 0
  const last = years[years.length - 1] ?? first
  return scaleLinear().domain([first, last === first ? first + 1 : last]).range([r0, r1])
}

/** Evenly spaced slots (columns, rows, bars) over [r0, r1]; `padding` is the share of each slot left empty. */
export function slotScale<K extends string | number>(keys: readonly K[], r0: number, r1: number, padding = 0): ScaleBand<K> {
  return scaleBand<K>().domain(keys).range([r0, r1]).paddingInner(padding).paddingOuter(padding / 2)
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * SVG path of a series over `years`, straight between observations and broken
 * wherever a value is missing (D17): a gap is never bridged or drawn as zero.
 */
export function seriesPath(
  years: readonly number[],
  valueAt: (year: number) => number | null | undefined,
  x: (year: number) => number,
  y: (value: number) => number,
): string {
  const gen = line<number>()
    .defined((yr) => isNum(valueAt(yr)))
    .x((yr) => x(yr))
    .y((yr) => y(valueAt(yr) as number))
  return gen(years) ?? ''
}

/** A band between two edges over `keys`, broken wherever `defined` is false. */
export function bandPath<K>(
  keys: readonly K[],
  defined: (key: K) => boolean,
  x: (key: K) => number,
  y0: (key: K) => number,
  y1: (key: K) => number,
): string {
  const gen = area<K>().defined(defined).x(x).y0(y0).y1(y1)
  return gen(keys) ?? ''
}

/** Index of the sorted value nearest to `value` (the hovered year under the pointer); -1 when empty. */
export function nearestIndex(sorted: readonly number[], value: number): number {
  if (sorted.length === 0) return -1
  return bisectCenter(sorted, value)
}

/**
 * Ticks from the end backwards, dropping any that would sit closer than
 * `minGap` pixels to the one kept after it, so the last year always shows.
 */
export function spacedTicks(ticks: readonly number[], x: (v: number) => number, minGap: number): number[] {
  const kept: number[] = []
  for (let i = ticks.length - 1; i >= 0; i--) {
    const t = ticks[i]
    if (kept.length === 0 || Math.abs(x(kept[0]) - x(t)) >= minGap) kept.unshift(t)
  }
  return kept
}
