/**
 * Plain-language text equivalents of what a view shows (D89), for screen
 * readers and anyone who reads rather than looks. Each states the measure,
 * the year or window, the extremes and the coverage, at the level of what a
 * reader would take from the chart. Numbers come in pre-formatted
 * (`formatValue`), so the text matches the view digit for digit.
 */

export interface RankedValue {
  name: string
  value: number
}

export interface RankingSummaryInput {
  /** "Crime by District per 100,000 residents". */
  measure: string
  year: number
  /** Regions with a value; any order. */
  values: readonly RankedValue[]
  /** How many regions exist at the level (25 districts, 9 provinces). */
  expected: number
  /** Plural noun: "districts", "provinces", "series". */
  noun: string
  format: (value: number) => string
}

function median(sorted: readonly number[]): number {
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** "Crime per 100,000 residents, 2012: highest Colombo 471, lowest Nuwara Eliya 117, median 216; 25 of 25 districts." */
export function summarizeRanking({ measure, year, values, expected, noun, format }: RankingSummaryInput): string {
  const finite = values.filter((v) => Number.isFinite(v.value))
  const coverage = `${finite.length} of ${expected} ${noun}`
  if (finite.length === 0) return `${measure}, ${year}: no values; ${coverage}.`
  const sorted = [...finite].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
  const top = sorted[0]
  const bottom = sorted[sorted.length - 1]
  if (finite.length === 1) return `${measure}, ${year}: ${top.name} ${format(top.value)}; ${coverage}.`
  const tiedTop = sorted.filter((v) => v.value === top.value)
  const highest = tiedTop.length > 1
    ? `highest ${tiedTop.slice(0, 3).map((v) => v.name).join(', ')}${tiedTop.length > 3 ? ` and ${tiedTop.length - 3} more` : ''} ${format(top.value)}`
    : `highest ${top.name} ${format(top.value)}`
  const mid = median(sorted.map((v) => v.value))
  return `${measure}, ${year}: ${highest}, lowest ${bottom.name} ${format(bottom.value)}, median ${format(mid)}; ${coverage}.`
}

export interface SeriesSummary {
  name: string
  first: { year: number; value: number } | null
  last: { year: number; value: number } | null
}

export interface PlotSummaryInput {
  /** "Population by District (Census), persons per km²". */
  measure: string
  window: [number, number]
  series: readonly SeriesSummary[]
  /** Series selected for the plot (some may be left out past the colour cap). */
  selectedCount: number
  format: (value: number) => string
  /** How many series to describe before "and k more". */
  limit?: number
}

function direction(first: number, last: number): string {
  if (last > first) return 'rose'
  if (last < first) return 'fell'
  return 'held'
}

/**
 * "Population by District (Census), persons per km², 1871–2024, 4 series:
 * Colombo rose from 640 (1871) to 3,510 (2024); Kandy rose from …; and 2 more."
 */
export function summarizePlot({ measure, window, series, selectedCount, format, limit = 4 }: PlotSummaryInput): string {
  const head = `${measure}, ${window[0]}–${window[1]}`
  const drawn = series.filter((s) => s.first && s.last)
  if (drawn.length === 0) return `${head}: no values in this window.`
  const count = drawn.length === selectedCount ? `${drawn.length} series` : `${drawn.length} of ${selectedCount} selected series drawn`
  const parts = drawn.slice(0, limit).map((s) => {
    const first = s.first!
    const last = s.last!
    if (first.year === last.year) return `${s.name} ${format(last.value)} (${last.year})`
    return `${s.name} ${direction(first.value, last.value)} from ${format(first.value)} (${first.year}) to ${format(last.value)} (${last.year})`
  })
  const more = drawn.length > limit ? `; and ${drawn.length - limit} more` : ''
  return `${head}, ${count}: ${parts.join('; ')}${more}.`
}
