/**
 * Order plot series largest → smallest so legend, picker and default selection
 * read in magnitude order. "Largest" = the value at the most recent year the data
 * covers, else the series' own latest value when it has gaps.
 */
export function orderSeriesByMagnitude(
  seriesData: Record<string, Record<number, number>>,
  names: string[],
): string[] {
  let latest = -Infinity
  for (const name of names) {
    for (const yearKey of Object.keys(seriesData[name] ?? {})) {
      const year = Number(yearKey)
      if (Number.isFinite(year) && year > latest) latest = year
    }
  }

  const magnitudeOf = (name: string): number => {
    const series = seriesData[name] ?? {}
    const atLatest = series[latest]
    if (Number.isFinite(atLatest)) return atLatest
    const years = Object.keys(series)
      .map(Number)
      .filter(Number.isFinite)
      .sort((a, b) => b - a)
    for (const year of years) {
      const value = series[year]
      if (Number.isFinite(value)) return value
    }
    return -Infinity
  }

  // Ties fall back to name so order is deterministic.
  return [...names].sort((a, b) => {
    const diff = magnitudeOf(b) - magnitudeOf(a)
    return diff !== 0 ? diff : a.localeCompare(b)
  })
}

/** How many of the largest series the Plots tab opens on. */
export const DEFAULT_PLOT_SERIES = 4

/**
 * The Plots tab's opening selection. With a selected or pinned region, exactly
 * those (the reader's choice is never flattened by larger lines they did not
 * ask for); otherwise the largest series by the values drawn (the rate when
 * the view shows a rate, so the most populous districts do not win by size
 * alone).
 */
export function defaultPlotSeries(
  seriesData: Record<string, Record<number, number>>,
  focus: ReadonlyArray<string | null | undefined> = [],
  count: number = DEFAULT_PLOT_SERIES,
): string[] {
  const names = Object.keys(seriesData)
  const chosen: string[] = []
  for (const name of focus) {
    if (!name) continue
    const lowered = name.toLowerCase()
    const key = names.find((n) => n.toLowerCase() === lowered)
    if (key && !chosen.includes(key)) chosen.push(key)
  }
  if (chosen.length > 0) return chosen
  return orderSeriesByMagnitude(seriesData, names).slice(0, count)
}

/** The largest series not yet drawn, for the picker's "Add highest" action; null when every series is drawn. */
export function nextLargestSeries(
  seriesData: Record<string, Record<number, number>>,
  drawn: readonly string[],
): string | null {
  const on = new Set(drawn)
  return orderSeriesByMagnitude(seriesData, Object.keys(seriesData)).find((n) => !on.has(n)) ?? null
}
