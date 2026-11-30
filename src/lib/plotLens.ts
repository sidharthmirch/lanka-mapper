/**
 * Plot lenses: which chart forms the Plots tab may draw for the series it
 * holds in memory, which one it opens on, and the pure transforms each form
 * needs, so the rendering layer only draws.
 *
 * Input is exactly what the Plots tab already has: the store's `seriesData`
 * (series name → year → value; regions for district/province datasets,
 * sub-series or categories for national ones), the dataset level, the plot
 * year window and the resolved MeasureSpec. Evidence, thresholds and the
 * lenses that were rejected are in docs/design/plot-lenses.md
 * (`npm run report:lenses` reproduces the survey).
 *
 * Rules applied here (docs/design/dsci320-principles.md):
 * - lines only for ordered time with at least two points (D17);
 * - bars only for ratio measures with a true zero, otherwise dots (D5, D39);
 * - stacks only for additive, non-negative measures whose series are verified
 *   parts of one whole, and never the default (D19, D34; AGENTS.md: non-additive
 *   measures never stack or total);
 * - indexing to a base year instead of a dual axis (D41);
 * - small multiples on a shared scale by default, said so (D43);
 * - omitted series are counted and named (D60); missing values stay missing (D82).
 *
 * Numbers are returned raw; the UI formats every one through `formatValue`
 * (or `formatShare` for shares) — nothing here formats.
 */
import { stack, stackOffsetExpand, stackOffsetNone } from 'd3-shape'
import type { DatasetManifestEntry, MeasureSpec } from '@/types'
import { DISTRICTS, PROVINCES, resolveDistrict, resolveProvince } from './regions'

export type PlotLensId =
  | 'line'
  | 'ranked'
  | 'slope'
  | 'strip'
  | 'small-multiples'
  | 'heatmap'
  | 'stacked'
  | 'share'
  | 'indexed'

/** Order the lens switch lists them in. */
export const PLOT_LENSES: readonly PlotLensId[] = [
  'line', 'ranked', 'slope', 'strip', 'small-multiples', 'heatmap', 'stacked', 'share', 'indexed',
]

export const PLOT_LENS_LABELS: Record<PlotLensId, string> = {
  line: 'Lines',
  ranked: 'Ranked',
  slope: 'Slope',
  strip: 'Spread',
  'small-multiples': 'Panels',
  heatmap: 'Grid',
  stacked: 'Stacked',
  share: 'Shares',
  indexed: 'Indexed',
}

/** Lines the line chart colours at once (TimeSeriesChart draws at most five hues). */
export const LINE_CAP = 5
/** "Few time points": at or below this many, a cross-section view beats a line for many series. */
export const FEW_TIME_POINTS = 6
/** Series needed before a distribution or a grid says anything (D84: n behind every aggregate). */
export const MIN_SERIES_FOR_SPREAD = 6
export const MIN_SERIES_FOR_PANELS = 4
export const MIN_YEARS_FOR_GRID = 5
export const MAX_STRIP_YEARS = 25
/** Panels drawn at once; the rest are named as omitted (D60). */
export const MAX_PANELS = 25
/** Rows a ranked view draws before naming the rest (D60). */
export const MAX_RANKED_ROWS = 30
/** Tolerance for "this series is the sum of the others" and "these shares sum to 100". */
const TOTAL_TOLERANCE = 0.015
const HUNDRED_TOLERANCE = 2

export type SeriesData = Readonly<Record<string, Readonly<Record<number, number>>>>
export type SeriesKind = 'regions' | 'months' | 'categories'
type Level = DatasetManifestEntry['level']

/** A reviewed per-dataset override (src/data/plot-decisions.json via plotDecisions.ts). */
export interface PlotDecision {
  /** Whether the series are mutually exclusive parts of one whole. */
  partsOfWhole: boolean
  reason: string
}

export interface PlotProfileInput {
  seriesData: SeriesData
  level: Level | null
  /** The plot window; years outside it are ignored. */
  yearRange?: readonly [number, number] | null
  decision?: PlotDecision | null
}

/** Shape facts about the series in the window. Measure-free: lens rules add the measure. */
export interface PlotDataProfile {
  /** Years with at least one observation in the window, ascending. */
  years: number[]
  timePoints: number
  seriesNames: string[]
  seriesCount: number
  seriesKind: SeriesKind
  /** 25 or 9 for regional datasets, else null. */
  expectedRegions: number | null
  /** Every canonical region of the level is a series. */
  coversAllRegions: boolean
  /** Observed share of the series × year grid, 0–1. */
  coverage: number
  /** A series equal to the sum of all the others in every year they are all observed. */
  totalSeries: string | null
  /** The series that make up the whole (all series, minus `totalSeries`). */
  parts: string[]
  partsOfWhole: boolean
  /** One line saying why the series are, or are not, treated as parts of a whole. */
  partsEvidence: string
  /** Years in which every part is observed (a stack is drawn only there). */
  completeYears: number[]
  hasNegative: boolean
  /** log10(max / min) over positive values: 3 means three orders of magnitude. */
  spanDecades: number
  /** The parts sum to 100 (±2) in every complete year: values are shares. */
  sumsToHundred: boolean
  /** Some year has two or more series with positive values (an index base exists). */
  hasIndexBase: boolean
}

export interface LensOption {
  id: PlotLensId
  label: string
  available: boolean
  /** Why it is offered or withheld, one line, for the switch's tooltip. */
  reason: string
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

/** Calendar month index (0–11) for a series name like "January" or "Jan", else -1. */
export function monthIndex(name: string): number {
  const t = name.trim().toLowerCase().replace(/\.$/, '')
  if (t.length < 3) return -1
  return MONTHS.findIndex((m) => m === t || (t.length === 3 && m.startsWith(t)))
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function windowYears(seriesData: SeriesData, yearRange?: readonly [number, number] | null): number[] {
  const set = new Set<number>()
  for (const values of Object.values(seriesData)) {
    for (const [k, v] of Object.entries(values)) {
      const y = Number(k)
      if (!Number.isFinite(y) || !isNum(v)) continue
      if (yearRange && (y < Math.min(yearRange[0], yearRange[1]) || y > Math.max(yearRange[0], yearRange[1]))) continue
      set.add(y)
    }
  }
  return Array.from(set).sort((a, b) => a - b)
}

function seriesKindOf(names: string[], level: Level | null): SeriesKind {
  if (level === 'district' || level === 'province') return 'regions'
  if (names.length >= 2 && names.every((n) => monthIndex(n) >= 0)) return 'months'
  return 'categories'
}

/**
 * The series that is the sum of all the others (within 1.5 %) in at least two
 * years where all are observed, and never fails that check: "Total Fish
 * Production" = marine + inland. Null when there is none or under 3 series.
 */
export function findTotalSeries(seriesData: SeriesData, names: readonly string[], years: readonly number[]): string | null {
  if (names.length < 3) return null
  let best: { name: string; size: number } | null = null
  for (const t of names) {
    let ok = 0
    let failed = false
    let size = 0
    for (const y of years) {
      const tv = seriesData[t]?.[y]
      if (!isNum(tv)) continue
      let sum = 0
      let all = true
      for (const n of names) {
        if (n === t) continue
        const v = seriesData[n]?.[y]
        if (!isNum(v)) { all = false; break }
        sum += v
      }
      if (!all) continue
      if (Math.abs(sum - tv) <= Math.abs(tv) * TOTAL_TOLERANCE && tv !== 0) {
        ok++
        size = Math.max(size, Math.abs(tv))
      } else {
        failed = true
        break
      }
    }
    if (!failed && ok >= 2 && (!best || size > best.size)) best = { name: t, size }
  }
  return best?.name ?? null
}

export function profilePlotData({ seriesData, level, yearRange = null, decision = null }: PlotProfileInput): PlotDataProfile {
  const years = windowYears(seriesData, yearRange)
  const inWindow = new Set(years)
  const seriesNames = Object.keys(seriesData).filter((n) =>
    Object.entries(seriesData[n]).some(([y, v]) => inWindow.has(Number(y)) && isNum(v)),
  )
  const seriesKind = seriesKindOf(seriesNames, level)

  let filled = 0
  let hasNegative = false
  let lo = Infinity
  let hi = -Infinity
  for (const n of seriesNames) {
    for (const y of years) {
      const v = seriesData[n][y]
      if (!isNum(v)) continue
      filled++
      if (v < 0) hasNegative = true
      if (v > 0) {
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
    }
  }
  const cells = seriesNames.length * years.length
  const coverage = cells ? filled / cells : 0
  const spanDecades = hi > 0 && lo > 0 ? Math.log10(hi / lo) : 0

  const expectedRegions = level === 'district' ? DISTRICTS.length : level === 'province' ? PROVINCES.length : null
  const resolve = level === 'district' ? resolveDistrict : level === 'province' ? resolveProvince : null
  const canonical = resolve ? new Set(seriesNames.map((n) => resolve(n)).filter(Boolean)) : new Set()
  const coversAllRegions = expectedRegions !== null && canonical.size === expectedRegions

  const totalSeries = seriesKind === 'categories' ? findTotalSeries(seriesData, seriesNames, years) : null
  const parts = totalSeries ? seriesNames.filter((n) => n !== totalSeries) : seriesNames
  const completeYears = parts.length ? years.filter((y) => parts.every((n) => isNum(seriesData[n][y]))) : []

  let partsOfWhole = false
  let partsEvidence: string
  if (decision) {
    partsOfWhole = decision.partsOfWhole
    partsEvidence = `Reviewed: ${decision.reason}`
  } else if (seriesKind === 'regions') {
    partsOfWhole = coversAllRegions
    partsEvidence = coversAllRegions
      ? `All ${expectedRegions} ${level === 'district' ? 'districts' : 'provinces'} are present; together they cover the island.`
      : `Only ${canonical.size} of ${expectedRegions} ${level === 'district' ? 'districts' : 'provinces'} are present, so they do not add up to the island.`
  } else if (seriesKind === 'months') {
    partsOfWhole = new Set(seriesNames.map(monthIndex)).size === 12
    partsEvidence = partsOfWhole ? 'Twelve months make up each year.' : 'Some months are missing, so they do not add up to the year.'
  } else if (totalSeries) {
    partsOfWhole = parts.length >= 2
    partsEvidence = `"${totalSeries}" equals the sum of the other series in every year all are recorded.`
  } else {
    partsEvidence = 'No series is the sum of the others, so these may overlap or measure different things.'
  }

  const sumsToHundred = completeYears.length > 0 && parts.length >= 2 && completeYears.every((y) => {
    const s = parts.reduce((acc, n) => acc + seriesData[n][y], 0)
    return Math.abs(s - 100) <= HUNDRED_TOLERANCE
  })
  const hasIndexBase = years.some((y) => seriesNames.filter((n) => (seriesData[n][y] ?? 0) > 0).length >= 2)

  return {
    years,
    timePoints: years.length,
    seriesNames,
    seriesCount: seriesNames.length,
    seriesKind,
    expectedRegions,
    coversAllRegions,
    coverage,
    totalSeries,
    parts,
    partsOfWhole,
    partsEvidence,
    completeYears,
    hasNegative,
    spanDecades,
    sumsToHundred,
    hasIndexBase,
  }
}

// --- lens rules --------------------------------------------------------------

const ADDITIVE_KINDS = new Set<MeasureSpec['kind']>(['count', 'currency', 'quantity'])

/** Bars need a ratio measure with a true zero (D5); index points get dots. */
export function rankedMark(measure: Pick<MeasureSpec, 'kind'>): 'bar' | 'dot' {
  return measure.kind === 'index' ? 'dot' : 'bar'
}

function stackRule(p: PlotDataProfile, m: MeasureSpec, what: 'totals' | 'shares'): [boolean, string] {
  if (!m.additive || !ADDITIVE_KINDS.has(m.kind)) {
    return [false, `${m.kind === 'percent' ? 'Percentages' : m.kind === 'rate' ? 'Rates' : m.kind === 'index' ? 'Index points' : 'These values'} do not add up, so they are never stacked.`]
  }
  if (p.seriesCount < 2) return [false, 'Only one series.']
  if (p.hasNegative) return [false, 'Some values are negative, so a stack would hide them.']
  if (p.sumsToHundred) return [false, 'The values sum to 100 every year: they look like shares, not amounts; check the unit.']
  if (!p.partsOfWhole) return [false, p.partsEvidence]
  if (p.parts.length < 2) return [false, 'Fewer than two parts to stack.']
  if (p.completeYears.length < 2) return [false, 'Fewer than two years have every part recorded.']
  return [true, what === 'totals'
    ? `Shows how the total is made up. ${p.partsEvidence}`
    : 'Shows each part as a share of the whole each year; the total itself is hidden.']
}

function rules(p: PlotDataProfile, m: MeasureSpec): Record<PlotLensId, [boolean, string]> {
  const n = p.seriesCount
  const tp = p.timePoints
  const stacked = stackRule(p, m, 'totals')
  const share = stackRule(p, m, 'shares')
  return {
    line: tp >= 2
      ? [true, `Trend over ${tp} years for up to ${LINE_CAP} series at a time.`]
      : [false, 'A line needs at least two years.'],
    ranked: n >= 2
      ? [true, `All series sorted at one year${rankedMark(m) === 'dot' ? ', as dots (index points have no true zero)' : ''}.`]
      : [false, 'Only one series: nothing to rank.'],
    slope: tp >= 2 && n >= 2
      ? [true, 'Change between two years for every series.']
      : [false, tp < 2 ? 'Needs two years.' : 'Only one series.'],
    strip: p.seriesKind !== 'regions'
      ? [false, 'The series are different things, not a set of comparable regions, so their spread means nothing.']
      : n < MIN_SERIES_FOR_SPREAD
        ? [false, `A spread needs at least ${MIN_SERIES_FOR_SPREAD} regions.`]
        : tp > MAX_STRIP_YEARS
          ? [false, `Over ${MAX_STRIP_YEARS} years the columns crowd; use Grid or Lines.`]
          : [true, `Every region as a dot in each year, with the median, to see spread and where one region sits.`],
    'small-multiples': n < MIN_SERIES_FOR_PANELS
      ? [false, `Fewer than ${MIN_SERIES_FOR_PANELS} series: one chart shows them all.`]
      : tp < 3
        ? [false, 'Needs three or more years for a shape to read.']
        : [true, `One small chart per series${n > MAX_PANELS ? ` (largest ${MAX_PANELS}, rest named)` : ''}, on a shared scale.`],
    heatmap: n < MIN_SERIES_FOR_SPREAD
      ? [false, `Fewer than ${MIN_SERIES_FOR_SPREAD} series: lines read better.`]
      : tp < MIN_YEARS_FOR_GRID
        ? [false, `Needs ${MIN_YEARS_FOR_GRID} or more years.`]
        : [true, `Every ${p.seriesKind === 'months' ? 'month' : 'series'} × year in one grid, gaps shown.`],
    stacked,
    share,
    indexed: n < 2
      ? [false, 'Only one series.']
      : tp < 3
        ? [false, 'Needs three or more years.']
        : m.kind === 'percent'
          ? [false, 'Percentages already compare directly; indexing them would mix up % and percentage points.']
          : p.hasNegative
            ? [false, 'Negative values cannot be indexed to a base.']
            : !p.hasIndexBase
              ? [false, 'No year has two or more positive values to index from.']
              : [true, `Each series as 100 at a base year, to compare growth when sizes differ${p.spanDecades >= 2 ? ` (values here span ${Math.floor(p.spanDecades)} orders of magnitude)` : ''}.`],
  }
}

/** Every lens with whether it is offered and why. */
export function lensOptions(profile: PlotDataProfile, measure: MeasureSpec): LensOption[] {
  const r = rules(profile, measure)
  return PLOT_LENSES.map((id) => ({ id, label: PLOT_LENS_LABELS[id], available: r[id][0], reason: r[id][1] }))
}

export function availableLenses(profile: PlotDataProfile, measure: MeasureSpec): PlotLensId[] {
  return lensOptions(profile, measure).filter((o) => o.available).map((o) => o.id)
}

export interface DefaultLens {
  lens: PlotLensId
  reason: string
}

/**
 * The lens the Plots tab opens on. Stacks, shares, indexing, panels and grids
 * are never the default: they answer narrower questions (D19, D70).
 */
export function defaultLensDecision(profile: PlotDataProfile, measure: MeasureSpec): DefaultLens {
  const ok = new Set(availableLenses(profile, measure))
  const { timePoints: tp, seriesCount: n, seriesKind } = profile
  if (tp <= 1 && ok.has('ranked')) return { lens: 'ranked', reason: 'One year: the series are compared side by side, sorted.' }
  if (tp === 2 && n >= 3 && ok.has('slope')) return { lens: 'slope', reason: 'Two years: each series is a slope from the first to the second.' }
  if (seriesKind === 'months' && ok.has('heatmap')) return { lens: 'heatmap', reason: 'Months by year: the grid shows the season and the trend at once.' }
  if (n > LINE_CAP && tp <= FEW_TIME_POINTS) {
    if (ok.has('strip')) return { lens: 'strip', reason: `${n} regions over only ${tp} years: every region is shown, not just ${LINE_CAP} lines.` }
    if (ok.has('ranked')) return { lens: 'ranked', reason: `${n} series over only ${tp} years: sorted at one year, not ${LINE_CAP} of ${n} lines.` }
  }
  return { lens: 'line', reason: tp >= 2 ? 'A trend over time.' : 'No time axis.' }
}

export function defaultLens(profile: PlotDataProfile, measure: MeasureSpec): PlotLensId {
  return defaultLensDecision(profile, measure).lens
}

/** Parse a `lens` URL param; unknown values are dropped. */
export function parsePlotLens(raw: string | null | undefined): PlotLensId | null {
  return raw && (PLOT_LENSES as readonly string[]).includes(raw) ? (raw as PlotLensId) : null
}

/**
 * The lens actually drawn: the requested one when this data offers it, else the
 * default. `fellBack` lets the UI say "Stacked isn't available here: …".
 */
export function resolvePlotLens(
  requested: PlotLensId | null,
  profile: PlotDataProfile,
  measure: MeasureSpec,
): { lens: PlotLensId; fellBack: boolean; reason: string } {
  const options = lensOptions(profile, measure)
  const asked = requested ? options.find((o) => o.id === requested) : undefined
  if (asked?.available) return { lens: asked.id, fellBack: false, reason: asked.reason }
  const d = defaultLensDecision(profile, measure)
  return { lens: d.lens, fellBack: Boolean(requested), reason: asked ? asked.reason : d.reason }
}

// --- transforms --------------------------------------------------------------

export interface Omitted {
  count: number
  names: string[]
}

const omitted = (names: string[]): Omitted => ({ count: names.length, names })

/** Ranked view: series observed at `year`, largest first; beyond `limit` they are named as omitted. */
export function rankedAt(seriesData: SeriesData, year: number, limit = MAX_RANKED_ROWS) {
  const all = Object.entries(seriesData)
    .map(([name, values]) => ({ name, value: values[year] }))
    .filter((r): r is { name: string; value: number } => isNum(r.value))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .map((r, i) => ({ ...r, rank: i + 1 }))
  const missing = Object.keys(seriesData).filter((n) => !isNum(seriesData[n][year])).sort()
  return { year, rows: all.slice(0, limit), omitted: omitted(all.slice(limit).map((r) => r.name)), missing, total: all.length }
}

export type SlopeDirection = 'up' | 'down' | 'flat'

/** Slope view: every series observed in both years; the rest are named. Sorted by the later value. */
export function slopePairs(seriesData: SeriesData, from: number, to: number) {
  const rows: Array<{ name: string; start: number; end: number; change: number; direction: SlopeDirection }> = []
  const missing: string[] = []
  for (const [name, values] of Object.entries(seriesData)) {
    const start = values[from]
    const end = values[to]
    if (!isNum(start) || !isNum(end)) { missing.push(name); continue }
    const change = end - start
    rows.push({ name, start, end, change, direction: change > 0 ? 'up' : change < 0 ? 'down' : 'flat' })
  }
  rows.sort((a, b) => b.end - a.end || a.name.localeCompare(b.name))
  return { from, to, rows, omitted: omitted(missing.sort()) }
}

/** Default slope endpoints: the first and last years in the window where at least two series are observed. */
export function slopeEndpoints(seriesData: SeriesData, years: readonly number[]): [number, number] | null {
  const usable = years.filter((y) => Object.values(seriesData).filter((v) => isNum(v[y])).length >= 2)
  return usable.length >= 2 ? [usable[0], usable[usable.length - 1]] : null
}

function median(sorted: readonly number[]): number | null {
  if (!sorted.length) return null
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** Spread view: one column per year with every observed region and the median; n per column (D84). */
export function stripColumns(seriesData: SeriesData, years: readonly number[]) {
  return years.map((year) => {
    const points = Object.entries(seriesData)
      .map(([name, v]) => ({ name, value: v[year] }))
      .filter((p): p is { name: string; value: number } => isNum(p.value))
      .sort((a, b) => a.value - b.value || a.name.localeCompare(b.name))
    return { year, points, n: points.length, median: median(points.map((p) => p.value)) }
  })
}

export type MatrixOrder = 'value' | 'name' | 'calendar'

/**
 * Grid view: rows × years, null where no value (drawn as no-data, never zero).
 * Row order (D11): `value` = largest at the latest year a row has; `name` =
 * alphabetical; `calendar` = month order.
 */
export function seriesYearMatrix(seriesData: SeriesData, years: readonly number[], order: MatrixOrder = 'value') {
  const names = Object.keys(seriesData)
  const latest = (n: string) => {
    for (let i = years.length - 1; i >= 0; i--) if (isNum(seriesData[n][years[i]])) return seriesData[n][years[i]]
    return -Infinity
  }
  const sorted = [...names].sort((a, b) =>
    order === 'calendar' ? monthIndex(a) - monthIndex(b)
      : order === 'name' ? a.localeCompare(b)
        : latest(b) - latest(a) || a.localeCompare(b),
  )
  const rows = sorted.map((name) => ({ name, cells: years.map((y) => (isNum(seriesData[name][y]) ? seriesData[name][y] : null)) }))
  const values = rows.flatMap((r) => r.cells.filter(isNum))
  const missingCells = rows.reduce((acc, r) => acc + r.cells.filter((c) => c === null).length, 0)
  return { years: [...years], rows, values, missingCells }
}

export type PanelScale = 'shared' | 'independent'

/**
 * Panels view: one panel per series, largest first, capped at MAX_PANELS with
 * the rest named. `shared` gives every panel one domain (compare size);
 * `independent` gives each its own (compare shape) — the UI labels which (D43).
 */
export function smallMultiplePanels(seriesData: SeriesData, names: readonly string[], years: readonly number[], scale: PanelScale = 'shared') {
  const latest = (n: string) => {
    for (let i = years.length - 1; i >= 0; i--) if (isNum(seriesData[n]?.[years[i]])) return seriesData[n][years[i]]
    return -Infinity
  }
  const ordered = [...names].filter((n) => n in seriesData).sort((a, b) => latest(b) - latest(a) || a.localeCompare(b))
  const shown = ordered.slice(0, MAX_PANELS)
  const extent = (ns: readonly string[]): [number, number] | null => {
    let lo = Infinity
    let hi = -Infinity
    for (const n of ns) for (const y of years) {
      const v = seriesData[n][y]
      if (!isNum(v)) continue
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
    return lo <= hi ? [lo, hi] : null
  }
  const shared = extent(shown)
  return {
    scale,
    panels: shown.map((name) => ({
      name,
      points: years.map((year) => ({ year, value: isNum(seriesData[name][year]) ? seriesData[name][year] : null })),
      domain: scale === 'shared' ? shared : extent([name]),
    })),
    omitted: omitted(ordered.slice(MAX_PANELS)),
  }
}

/** Measure for indexed values, so the UI formats them through formatValue like any index. */
export const INDEXED_MEASURE: MeasureSpec = { kind: 'index', unit: 'index', scale: 1, additive: false, sourceDecimals: 0 }

/**
 * Indexed view (D41): each series ÷ its value at the base year × 100. The base
 * is the first year where every given series is positive; series that never
 * share such a year with the rest are named as omitted.
 */
export function indexToBase(seriesData: SeriesData, names: readonly string[], years: readonly number[], preferred: number | null = null) {
  let kept = names.filter((n) => n in seriesData)
  let baseYear: number | null = null
  // A chosen base year wins for every series positive in it; the others are named as left out.
  if (preferred !== null && years.includes(preferred)) {
    const positive = kept.filter((n) => (seriesData[n][preferred] ?? 0) > 0)
    if (positive.length > 0) {
      kept = positive
      baseYear = preferred
    }
  }
  // Drop the series with the least overlap until a common positive base exists (needs ≥ 2 series).
  while (baseYear === null && kept.length >= 2) {
    baseYear = years.find((y) => kept.every((n) => (seriesData[n][y] ?? 0) > 0)) ?? null
    if (baseYear !== null) break
    const reach = (n: string) => years.filter((y) => (seriesData[n][y] ?? 0) > 0).length
    kept = [...kept].sort((a, b) => reach(b) - reach(a)).slice(0, -1)
  }
  if (baseYear === null) return null
  const values: Record<string, Record<number, number>> = {}
  for (const n of kept) {
    values[n] = {}
    const base = seriesData[n][baseYear]
    for (const y of years) {
      const v = seriesData[n][y]
      if (isNum(v)) values[n][y] = (v / base) * 100
    }
  }
  return { baseYear, values, omitted: omitted(names.filter((n) => !kept.includes(n))) }
}

export const OTHER_BAND = 'Other'

export interface StackBand {
  /** Series name, or OTHER_BAND for the parts not picked. */
  key: string
  members: string[]
  points: Array<{ year: number; value: number; y0: number; y1: number }>
}

/**
 * Stacked / Shares view. Picked parts (at most LINE_CAP, coloured) sit at the
 * bottom in the given order so the first has an aligned baseline (D34); every
 * other part is one grey "Other" band, so hue stays within its limit (D4) while
 * the top of the stack is still the whole. Only complete years are stacked;
 * the rest are returned as `skipped` and drawn as a gap (D82). In `share` mode
 * values are fractions of the year's total (format with formatShare).
 */
export function stackLayout(
  seriesData: SeriesData,
  years: readonly number[],
  parts: readonly string[],
  picked: readonly string[],
  mode: 'absolute' | 'share' = 'absolute',
) {
  const front = picked.filter((n) => parts.includes(n)).slice(0, LINE_CAP)
  const rest = parts.filter((n) => !front.includes(n))
  const groups: Array<{ key: string; members: string[] }> = [
    ...front.map((n) => ({ key: n, members: [n] })),
    ...(rest.length ? [{ key: OTHER_BAND, members: rest }] : []),
  ]
  const complete = years.filter((y) => parts.every((n) => isNum(seriesData[n]?.[y])))
  const skipped = years.filter((y) => !complete.includes(y))
  const totals: Record<number, number> = {}
  for (const y of complete) totals[y] = parts.reduce((acc, n) => acc + seriesData[n][y], 0)
  // d3 stacks the groups in the given order (no reordering); share mode divides each year by its total.
  const rows = complete.map((y) => Object.fromEntries(groups.map((g) => [g.key, g.members.reduce((acc, n) => acc + seriesData[n][y], 0)])))
  const layers = stack<Record<string, number>>()
    .keys(groups.map((g) => g.key))
    .offset(mode === 'share' ? stackOffsetExpand : stackOffsetNone)(rows)
  const bands: StackBand[] = groups.map((g, j) => ({
    key: g.key,
    members: g.members,
    points: complete.map((year, i) => {
      const [y0, y1] = layers[j][i]
      const raw = rows[i][g.key]
      return { year, value: mode === 'share' ? (totals[year] ? raw / totals[year] : 0) : raw, y0, y1 }
    }),
  }))
  return { mode, years: complete, skipped, bands, totals }
}

/**
 * Direct-label layout (D37, D50): move label positions (pixels, any order) the
 * least needed so neighbours sit at least `gap` apart inside [lo, hi]. Returns
 * positions in input order. When there is not room for all, they are packed
 * evenly from `lo`.
 */
export function dodgeLabels(positions: readonly number[], gap: number, lo = -Infinity, hi = Infinity): number[] {
  const order = positions.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p || a.i - b.i)
  const out = order.map((o) => Math.min(hi, Math.max(lo, o.p)))
  for (let k = 1; k < out.length; k++) if (out[k] - out[k - 1] < gap) out[k] = out[k - 1] + gap
  const last = out.length - 1
  if (last >= 0 && out[last] > hi) {
    out[last] = hi
    for (let k = last - 1; k >= 0; k--) if (out[k + 1] - out[k] < gap) out[k] = out[k + 1] - gap
    if (out[0] < lo) for (let k = 0; k <= last; k++) out[k] = lo + k * gap
  }
  const result = new Array<number>(positions.length)
  order.forEach((o, k) => { result[o.i] = out[k] })
  return result
}

/**
 * Short names for direct labels: drop a leading phrase every series shares
 * ("Total Vehicle Population - MOTOR CARS" → "MOTOR CARS"), cut at a " - ",
 * "-" or ": " separator so a word is never split. Names that would become
 * empty, or a single series, keep their full name.
 */
export function shortSeriesLabels(names: readonly string[]): Map<string, string> {
  const out = new Map(names.map((n) => [n, n]))
  if (names.length < 2) return out
  let prefix = names[0]
  for (const n of names) while (!n.startsWith(prefix)) prefix = prefix.slice(0, -1)
  const cut = Math.max(prefix.lastIndexOf(' - '), prefix.lastIndexOf(': '), prefix.lastIndexOf('-'))
  if (cut <= 0) return out
  const sep = prefix.slice(cut).match(/^( - |: |-)/)?.[0] ?? ''
  const strip = cut + sep.length
  for (const n of names) {
    const rest = n.slice(strip).trim()
    if (rest) out.set(n, rest)
  }
  return out
}
