/**
 * Line drawing over real time (D17, D81): a line joins only observed,
 * consecutive points of the shared year axis and breaks wherever a value is
 * missing or withheld. A point with no observed neighbour cannot be drawn as
 * a line, so it needs its own marker or it would vanish.
 */
export interface LineSegments {
  /** Runs of consecutive observed years, each drawn as one polyline. */
  segments: number[][]
  /** Observed years with no observed neighbour on the axis. */
  isolated: number[]
}

/** Split one series into drawable runs over the shared, sorted year axis. */
export function lineSegments(axisYears: readonly number[], values: Readonly<Record<number, number | null | undefined>>): LineSegments {
  const segments: number[][] = []
  let run: number[] = []
  for (const year of axisYears) {
    const v = values[year]
    if (typeof v === 'number' && Number.isFinite(v)) {
      run.push(year)
    } else if (run.length > 0) {
      segments.push(run)
      run = []
    }
  }
  if (run.length > 0) segments.push(run)
  return {
    segments: segments.filter((s) => s.length > 1),
    isolated: segments.filter((s) => s.length === 1).map((s) => s[0]),
  }
}

/**
 * Whether every observation needs its own marker: few points, or uneven
 * spacing (censuses), where a bare line would hide when the data was taken.
 */
export function needsObservationMarkers(axisYears: readonly number[], limit = 40): boolean {
  if (axisYears.length <= limit) return true
  const sorted = [...axisYears].sort((a, b) => a - b)
  const gaps = new Set<number>()
  for (let i = 1; i < sorted.length; i++) gaps.add(sorted[i] - sorted[i - 1])
  return gaps.size > 1
}

/**
 * The y-axis range of a line chart and whether it needs a note (D40). Bars
 * and additive non-negative measures start at zero; other lines may fit the
 * data, but the chart must say the axis does not start at zero.
 */
export function axisStartsAtZero(ticks: readonly number[]): boolean {
  if (ticks.length === 0) return true
  const lo = ticks[0]
  const hi = ticks[ticks.length - 1]
  return lo <= 0 && hi >= 0
}
