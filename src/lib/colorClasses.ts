/**
 * How region values map onto the shading ramp.
 *
 * Linear shading is honest for evenly spread data, but one outlier (Western
 * Province's GDP is 7× the median province) pushes every other region into the
 * darkest step. Quantile classes give each step a similar number of regions,
 * so differences among the rest stay visible. Auto picks quantiles when the
 * distribution is highly skewed.
 */
export type ColorScaleMode = 'auto' | 'linear' | 'quantile'

/** max / median above this reads as "one or two regions dwarf the rest". */
export const SKEW_RATIO = 4

export interface ColorClass {
  /** Smallest and largest value actually in the class. */
  min: number
  max: number
  count: number
}

export interface ColorClassing {
  mode: 'linear' | 'quantile'
  /** Ascending lower bounds of classes 1..n-1 (quantile mode only). */
  breaks: number[]
  /** One entry per class, in ascending order (quantile mode only). */
  classes: ColorClass[]
  /** True when Auto chose quantiles because the data is skewed. */
  skewed: boolean
}

function sortedFinite(values: readonly number[]): number[] {
  return values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
}

function medianOf(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function isSkewed(values: readonly number[]): boolean {
  const sorted = sortedFinite(values)
  if (sorted.length < 4) return false
  const median = medianOf(sorted)
  return median > 0 && sorted[sorted.length - 1] / median > SKEW_RATIO
}

/** Lower bounds for `classes` quantile classes (fewer when values repeat). */
export function quantileBreaks(values: readonly number[], classes: number): number[] {
  const sorted = sortedFinite(values)
  if (sorted.length < 2 || classes < 2) return []
  const breaks: number[] = []
  for (let k = 1; k < classes; k++) {
    const b = sorted[Math.floor((k * sorted.length) / classes)]
    if (b > sorted[0] && (breaks.length === 0 || b > breaks[breaks.length - 1])) breaks.push(b)
  }
  return breaks
}

/** Class index (0 = lowest) of a value, given ascending lower bounds. */
export function classOf(value: number, breaks: readonly number[]): number {
  let index = 0
  while (index < breaks.length && value >= breaks[index]) index += 1
  return index
}

export function resolveClassing(values: readonly number[], mode: ColorScaleMode, classes = 6): ColorClassing {
  const skewed = isSkewed(values)
  const useQuantile = mode === 'quantile' || (mode === 'auto' && skewed)
  if (!useQuantile) return { mode: 'linear', breaks: [], classes: [], skewed }
  const breaks = quantileBreaks(values, classes)
  if (breaks.length === 0) return { mode: 'linear', breaks: [], classes: [], skewed }
  const buckets: ColorClass[] = Array.from({ length: breaks.length + 1 }, () => ({ min: Infinity, max: -Infinity, count: 0 }))
  for (const v of sortedFinite(values)) {
    const c = buckets[classOf(v, breaks)]
    c.min = Math.min(c.min, v)
    c.max = Math.max(c.max, v)
    c.count += 1
  }
  return { mode: 'quantile', breaks, classes: buckets, skewed }
}

/** Ramp colour for a class, spreading n classes across the whole ramp. */
export function classColor(classIndex: number, classCount: number, ramp: readonly string[]): string {
  if (classCount <= 1) return ramp[ramp.length - 1]
  const position = Math.round((classIndex * (ramp.length - 1)) / (classCount - 1))
  return ramp[Math.max(0, Math.min(ramp.length - 1, position))]
}
