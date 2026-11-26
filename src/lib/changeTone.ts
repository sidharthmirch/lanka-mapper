/**
 * Colour for a change, on a diverging scale: decreases run from grey to red,
 * increases from grey to green, and no change is grey. Text keeps its sign
 * (+/−), so the colour repeats what the number says rather than replacing it
 * (red and green alone fail for red-green colour vision).
 *
 * The scale is set per column from the 90th percentile of absolute changes,
 * so one outlier does not wash every other row out to grey.
 */
const SATURATE_AT_QUANTILE = 0.9

/** The change a value is coloured by: relative change, or percentage points for a percent measure. Null without a previous value. */
export function changeToneOf(value: number, previous: number | null | undefined, kind: string): number | null {
  if (previous === null || previous === undefined || !Number.isFinite(previous)) return null
  const delta = value - previous
  if (kind === 'percent') return delta
  if (previous !== 0) return value / previous - 1
  return delta === 0 ? 0 : Math.sign(delta) * Infinity
}

/** The magnitude that gets full colour, from a column's changes. 0 when there are none. */
export function changeScaleMax(changes: readonly number[]): number {
  const mags = changes.filter(Number.isFinite).map(Math.abs).sort((a, b) => a - b)
  if (mags.length === 0) return 0
  return mags[Math.min(mags.length - 1, Math.floor(SATURATE_AT_QUANTILE * (mags.length - 1)))]
}

/** CSS colour (theme tokens mixed in OKLab) for a change against its column's scale. */
export function changeColor(change: number, scaleMax: number): string {
  if (!Number.isFinite(change) || change === 0 || !(scaleMax > 0)) return 'var(--ink-3)'
  const t = Math.min(1, Math.abs(change) / scaleMax)
  const pct = Math.round(t * 100)
  return `color-mix(in oklab, var(${change > 0 ? '--up' : '--down'}) ${pct}%, var(--ink-3))`
}
