/**
 * Plain-language text equivalents of what a view shows (D89), for screen
 * readers and anyone who reads rather than looks. Each states the measure,
 * the year or window, the extremes and the coverage, at the level of what a
 * reader would take from the chart. Numbers come in pre-formatted
 * (`formatValue`), so the text matches the view digit for digit.
 */

interface RankedValue {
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

interface SeriesSummary {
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

export interface SlopeSummaryInput {
  measure: string
  from: number
  to: number
  rows: ReadonlyArray<{ name: string; change: number }>
  /** Series with no value in one of the two years. */
  missing: number
  /** Signed change, e.g. `formatValue(v, measure, 'delta')`. */
  formatChange: (change: number) => string
}

/** "Road casualties, 2011 to 2012, 25 series: 14 rose, 10 fell, 1 held; largest rise Colombo +120, largest fall Galle −40." */
export function summarizeSlope({ measure, from, to, rows, missing, formatChange }: SlopeSummaryInput): string {
  const head = `${measure}, ${from} to ${to}`
  if (rows.length === 0) return `${head}: no series has a value in both years.`
  const rose = rows.filter((r) => r.change > 0)
  const fell = rows.filter((r) => r.change < 0)
  const held = rows.length - rose.length - fell.length
  const counts = [`${rose.length} rose`, `${fell.length} fell`, ...(held ? [`${held} held`] : [])].join(', ')
  const up = [...rose].sort((a, b) => b.change - a.change)[0]
  const down = [...fell].sort((a, b) => a.change - b.change)[0]
  const extremes = [up && `largest rise ${up.name} ${formatChange(up.change)}`, down && `largest fall ${down.name} ${formatChange(down.change)}`].filter(Boolean).join(', ')
  const gaps = missing ? `; ${missing} without both years` : ''
  return `${head}, ${rows.length} series: ${counts}${extremes ? `; ${extremes}` : ''}${gaps}.`
}

export interface SpreadSummaryInput {
  measure: string
  noun: string
  columns: ReadonlyArray<{ year: number; points: ReadonlyArray<{ name: string; value: number }>; median: number | null }>
  format: (value: number) => string
}

/** "Poverty head count, 2012–2019, districts: median 6.7 (2012) to 3.2 (2019); 2019 ranges from Colombo 0.9 to Kilinochchi 18.2, 25 districts." */
export function summarizeSpread({ measure, noun, columns, format }: SpreadSummaryInput): string {
  const cols = columns.filter((c) => c.points.length > 0 && c.median !== null)
  if (cols.length === 0) return `${measure}: no values in this window.`
  const first = cols[0]
  const last = cols[cols.length - 1]
  const head = first.year === last.year ? `${measure}, ${last.year}, ${noun}` : `${measure}, ${first.year}–${last.year}, ${noun}`
  const medians = first === last
    ? `median ${format(last.median!)}`
    : `median ${format(first.median!)} (${first.year}) to ${format(last.median!)} (${last.year})`
  const lo = last.points[0]
  const hi = last.points[last.points.length - 1]
  return `${head}: ${medians}; ${last.year} ranges from ${lo.name} ${format(lo.value)} to ${hi.name} ${format(hi.value)}, ${last.points.length} ${noun}.`
}

export interface StackSummaryInput {
  measure: string
  years: readonly number[]
  totals: Readonly<Record<number, number>>
  /** The largest part in the last year and its share (0–1). */
  largest: { name: string; share: number } | null
  format: (value: number) => string
  formatShare: (fraction: number) => string
  skipped: number
}

/** "Vehicles, 2007–2022: the total rose from 3.1 million (2007) to 8.3 million (2022); largest part Motor cycles, 56.1% in 2022." */
export function summarizeStack({ measure, years, totals, largest, format, formatShare, skipped }: StackSummaryInput): string {
  if (years.length === 0) return `${measure}: no year has every part recorded.`
  const a = years[0]
  const b = years[years.length - 1]
  const trend = a === b
    ? `the total is ${format(totals[b])} (${b})`
    : `the total ${direction(totals[a], totals[b])} from ${format(totals[a])} (${a}) to ${format(totals[b])} (${b})`
  const part = largest ? `; largest part ${largest.name}, ${formatShare(largest.share)} in ${b}` : ''
  const gaps = skipped ? `; ${skipped} year${skipped === 1 ? '' : 's'} left out because a part is missing` : ''
  return `${measure}, ${a}–${b}: ${trend}${part}${gaps}.`
}
