/**
 * Backend for comparing several datasets at once (side-by-side maps, an
 * overlay, or a floating table). Pure: no fetching, no store, no UI. The
 * comparison store (src/store/comparison.ts) holds the slots; a loader the UI
 * injects turns a slot into a `ComparisonSeries`; these functions check,
 * align and join those series. See docs/comparison-viewer.md.
 */
import type { DatasetManifestEntry, MeasureSpec } from '@/types'
import { resolveMeasure } from './formatDataValue'
import { DISTRICTS, DISTRICT_TO_PROVINCE, PROVINCES, resolveDistrict, resolveProvince } from './regions'

export type ComparisonLayout = 'side-by-side' | 'overlay' | 'floating-table'
export type ComparisonLevel = 'district' | 'province'

export interface ComparisonSlot {
  id: string
  datasetId: string
  /** Defaults to the dataset's default metric. */
  metric?: string
  /** A fixed year, or follow the comparison's shared (linked) year. Defaults to linked. */
  year?: number | 'linked'
  /** Opaque normalization id owned by src/lib/normalize.ts (e.g. per-capita). */
  normalization?: string
}

export interface ComparisonSeries {
  slot: ComparisonSlot
  entry: DatasetManifestEntry
  /** Measure of the values as stored in `valuesByRegion` (after any normalization). */
  measure: MeasureSpec
  level: ComparisonLevel
  /** Canonical region name → value; null = known missing. */
  valuesByRegion: Record<string, number | null>
  /** The year actually shown (after resolveYear), null when the dataset has no years. */
  year: number | null
}

export interface ComparisonRow {
  region: string
  /** One per column, aligned with `ComparisonTable.columns`. */
  values: (number | null)[]
  /** Competition rank within each column (1 = highest), null where the value is missing. */
  ranks: (number | null)[]
}

export interface ComparisonTable {
  regions: string[]
  level: ComparisonLevel
  columns: ComparisonSeries[]
  rows: ComparisonRow[]
  /** Per column: sum across regions only for additive measures with every region present; else null. */
  totals: (number | null)[]
}

export type CompatibilityIssueCode =
  | 'empty'
  | 'not-geographic'
  | 'level-mismatch'
  | 'level-aggregated'
  | 'no-common-years'

export interface CompatibilityIssue {
  code: CompatibilityIssueCode
  /** `error` blocks the comparison; `warning` is a fallback the UI should disclose. */
  severity: 'error' | 'warning'
  message: string
}

export interface CompatibilityResult {
  ok: boolean
  commonLevel: ComparisonLevel | null
  /** Years every entry has, ascending. Empty ⇒ each slot falls back to its nearest year. */
  commonYears: number[]
  issues: CompatibilityIssue[]
}

export interface CompatibilityOptions {
  /** Metric per entry (same order); the measure of that metric decides whether districts can be summed. */
  metrics?: (string | undefined)[]
}

const issue = (code: CompatibilityIssueCode, severity: CompatibilityIssue['severity'], message: string): CompatibilityIssue => ({ code, severity, message })

/**
 * Can these datasets be shown together, and at which level and years?
 * - National / non-geographic entries cannot be mapped (error).
 * - District + province: resolves to province only when every district entry
 *   is additive (it can be summed via DISTRICT_TO_PROVINCE); otherwise error.
 * - No year shared by all: warning; each slot falls back to its nearest year.
 */
export function checkCompatibility(entries: readonly DatasetManifestEntry[], opts: CompatibilityOptions = {}): CompatibilityResult {
  const issues: CompatibilityIssue[] = []
  if (entries.length === 0) {
    return { ok: false, commonLevel: null, commonYears: [], issues: [issue('empty', 'error', 'No datasets to compare.')] }
  }

  const flat = entries.filter((e) => !e.hasGeo || e.level === 'national')
  flat.forEach((e) => issues.push(issue('not-geographic', 'error', `${e.name} has no district or province breakdown.`)))

  let commonLevel: ComparisonLevel | null = null
  const mapped = entries.map((e, i) => ({ e, i })).filter(({ e }) => e.hasGeo && e.level !== 'national')
  const levels = new Set(mapped.map(({ e }) => e.level as ComparisonLevel))
  if (levels.size === 1) {
    commonLevel = Array.from(levels)[0]
  } else if (levels.size === 2) {
    const blocking = mapped.filter(({ e, i }) => e.level === 'district' && !resolveMeasure(e, opts.metrics?.[i] ?? e.defaultMetric).additive)
    if (blocking.length === 0) {
      commonLevel = 'province'
      issues.push(issue('level-aggregated', 'warning', 'District datasets are summed to provinces to match the provincial ones.'))
    } else {
      blocking.forEach(({ e }) =>
        issues.push(issue('level-mismatch', 'error', `${e.name} is district-level and not additive, so it cannot be summed to provinces.`)),
      )
    }
  }

  const yearSets = entries.map((e) => new Set(e.years))
  const commonYears = Array.from(yearSets[0]).filter((y) => yearSets.every((s) => s.has(y))).sort((a, b) => a - b)
  if (commonYears.length === 0) {
    issues.push(issue('no-common-years', 'warning', 'No year is shared by every dataset; each shows its nearest available year.'))
  }

  return { ok: !issues.some((i) => i.severity === 'error'), commonLevel, commonYears, issues }
}

/**
 * The year a slot shows: its own fixed year, or the linked year, snapped to
 * the nearest available year (tie → the earlier one). With no target, the
 * latest available year. Null when nothing is available.
 */
export function resolveYear(slotYear: number | 'linked' | undefined, linkedYear: number | null | undefined, availableYears: readonly number[]): number | null {
  if (availableYears.length === 0) return null
  const sorted = [...availableYears].sort((a, b) => a - b)
  const target = slotYear === undefined || slotYear === 'linked' ? linkedYear : slotYear
  if (target === null || target === undefined) return sorted[sorted.length - 1]
  let best = sorted[0]
  for (const y of sorted) if (Math.abs(y - target) < Math.abs(best - target)) best = y // strict: ties keep the earlier year
  return best
}

const canonicalRegion = (raw: string, level: ComparisonLevel): string | null => (level === 'district' ? resolveDistrict(raw) : resolveProvince(raw))
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Competition ranking ("1224"), highest value first; nulls stay unranked. */
export function competitionRanks(values: readonly (number | null)[]): (number | null)[] {
  return values.map((v) => (isNum(v) ? 1 + values.filter((o) => isNum(o) && o > v).length : null))
}

/**
 * Join series on canonical region names. Every canonical region of the level
 * gets a row (null where a series lacks it); labels that are not canonical
 * regions are dropped. All series must already share one level.
 */
export function buildComparisonTable(series: readonly ComparisonSeries[]): ComparisonTable {
  const levels = new Set(series.map((s) => s.level))
  if (levels.size > 1) throw new Error('buildComparisonTable: series must share one level (aggregate to province first)')
  const level: ComparisonLevel = series[0]?.level ?? 'district'
  const regions: string[] = [...(level === 'district' ? DISTRICTS : PROVINCES)]

  const lookups = series.map((s) => {
    const byRegion = new Map<string, number | null>()
    Object.entries(s.valuesByRegion).forEach(([raw, value]) => {
      const region = canonicalRegion(raw, level)
      if (region && !byRegion.has(region)) byRegion.set(region, isNum(value) ? value : null)
    })
    return byRegion
  })

  const valueMatrix = regions.map((region) => lookups.map((m) => m.get(region) ?? null))
  const rankColumns = series.map((_, c) => competitionRanks(valueMatrix.map((row) => row[c])))
  const rows = regions.map((region, r) => ({ region, values: valueMatrix[r], ranks: rankColumns.map((col) => col[r]) }))
  const totals = series.map((s, c) => {
    if (!s.measure.additive) return null
    const column = valueMatrix.map((row) => row[c])
    return column.every(isNum) ? column.reduce((a, b) => a + b, 0) : null
  })

  return { regions, level, columns: [...series], rows, totals }
}

export type ProvinceAggregation =
  | { ok: true; valuesByProvince: Record<string, number | null>; incomplete: string[] }
  | { ok: false; valuesByProvince: null; reason: string }

/**
 * Sum district values to provinces via DISTRICT_TO_PROVINCE — only for
 * additive measures (a mean of rates is not the province's rate). A province
 * missing any district is null and listed in `incomplete` rather than
 * understated by a partial sum.
 */
export function aggregateToProvince(valuesByDistrict: Record<string, number | null>, measure: MeasureSpec): ProvinceAggregation {
  if (!measure.additive) {
    return { ok: false, valuesByProvince: null, reason: `${measure.kind} values are not additive; summing districts would not give the province value.` }
  }
  const byDistrict = new Map<string, number | null>()
  Object.entries(valuesByDistrict).forEach(([raw, v]) => {
    const d = resolveDistrict(raw)
    if (d && !byDistrict.has(d)) byDistrict.set(d, isNum(v) ? v : null)
  })
  const valuesByProvince: Record<string, number | null> = {}
  const incomplete: string[] = []
  for (const province of PROVINCES) {
    const parts = DISTRICTS.filter((d) => DISTRICT_TO_PROVINCE[d] === province).map((d) => byDistrict.get(d) ?? null)
    if (parts.every(isNum)) valuesByProvince[province] = parts.reduce((a, b) => a + b, 0)
    else {
      valuesByProvince[province] = null
      incomplete.push(province)
    }
  }
  return { ok: true, valuesByProvince, incomplete }
}

export interface Association {
  /** Regions with a finite value in both series. */
  n: number
  /** Null when either series is constant over the paired regions. */
  pearson: number | null
  spearman: number | null
}

function pearsonOf(x: number[], y: number[]): number | null {
  const n = x.length
  const mx = x.reduce((a, b) => a + b, 0) / n
  const my = y.reduce((a, b) => a + b, 0) / n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my)
    sxx += (x[i] - mx) ** 2
    syy += (y[i] - my) ** 2
  }
  return sxx === 0 || syy === 0 ? null : sxy / Math.sqrt(sxx * syy)
}

/** Average ranks (ties share the mean rank), ascending. */
function averageRanks(values: number[]): number[] {
  const order = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v)
  const ranks = new Array<number>(values.length)
  for (let start = 0; start < order.length; ) {
    let end = start
    while (end + 1 < order.length && order[end + 1].v === order[start].v) end++
    const rank = (start + end) / 2 + 1
    for (let k = start; k <= end; k++) ranks[order[k].i] = rank
    start = end + 1
  }
  return ranks
}

/**
 * Pearson and Spearman correlation across regions present in both series.
 * Descriptive only: with 9 or 25 regions this says nothing about causation or
 * significance, and is ecological (region-level, not about individuals).
 * Null when fewer than 5 regions pair up.
 */
export function pairwiseAssociation(a: Record<string, number | null>, b: Record<string, number | null>): Association | null {
  const x: number[] = []
  const y: number[] = []
  Object.entries(a).forEach(([region, va]) => {
    const vb = b[region]
    if (isNum(va) && isNum(vb)) {
      x.push(va)
      y.push(vb)
    }
  })
  if (x.length < 5) return null
  return { n: x.length, pearson: pearsonOf(x, y), spearman: pearsonOf(averageRanks(x), averageRanks(y)) }
}
