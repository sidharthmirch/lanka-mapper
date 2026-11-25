/**
 * Suspect-value detector for upstream series (pure; no I/O).
 *
 * Works on any region series: district, province or national (where the
 * "regions" are the sub-series of one dataset). It proposes candidates only;
 * `npm run audit:data` (scripts/audit-data-quality.mjs) runs it over the
 * catalog and a person reviews each candidate into src/data/data-quality.json,
 * which the data layer applies (src/lib/qualityRegister.ts).
 *
 * Thresholds are conservative on purpose: a false "suspect" label on real
 * data is worse than a miss.
 *
 *   - spike: one observation at least SPIKE_RATIO times above (or below) BOTH
 *     its neighbours (median of the two observations on each side), and the
 *     jump is large against the usual year-to-year change (the dataset's and
 *     the series' own, whichever is larger). A level
 *     shift sits close to one side, so it is never a spike.
 *   - placeholder-zero: a series that has real values and then reports zero
 *     to the end (two or more years, after a step down rather than a decline),
 *     or one/two zeros inside a series that never otherwise reports zero
 *     (road kilometres 2, 0, 2). Real zeros (none recorded in a small
 *     district) recur or sit among small values and are not proposed.
 *   - dead-series: every value of the dataset is zero (or there are none).
 *   - constant-series: every region reports one unchanging non-zero value
 *     across four or more years.
 *   - duplicate-series: two datasets with the same values cell for cell
 *     (entirely, across most shared region-years, or in whole years).
 *   - copied-row: within one dataset, a region repeats another region's
 *     figures exactly (a row of every metric, or a run of three or more years).
 */
import type { MeasureSpec } from '@/types'
import { formatValue, inferSourceDecimals } from './formatDataValue'

/** region (or sub-series) → year → value, as stored. */
export type RegionSeries = Record<string, Record<number, number>>

export type QualityKind =
  | 'spike'
  | 'placeholder-zero'
  | 'dead-series'
  | 'constant-series'
  | 'duplicate-series'
  | 'copied-row'
  | 'swapped-columns'
  | 'level-shift'

/** flag: shown with a mark; withhold: treated as no data; purge: removed from the catalog; note: Sources tab only. */
export type QualityAction = 'flag' | 'withhold' | 'purge' | 'note'

export interface QualityCandidate {
  kind: QualityKind
  datasetId: string
  metric?: string
  /** Region or sub-series; absent for a whole-dataset finding. */
  region?: string
  /** First year affected; absent for the whole series. */
  year?: number
  /** Last year affected when it is a run of years. */
  untilYear?: number
  /** Another dataset this one duplicates. */
  duplicateOf?: string
  /** What the detector suggests; the reviewer decides. */
  suggested: QualityAction
  /** Plain-language reason with the numbers. */
  evidence: string
}

/** A spike must be this many times its neighbours on both sides. */
export const SPIKE_RATIO = 5
/** …and its log jump at least this many times the dataset's median log year-to-year change. */
export const SPIKE_NOISE_MULTIPLE = 3
/** A spike within 15% of a power of ten (≥ 10×) reads as a misplaced decimal: suggest withholding. */
export const DECIMAL_SLIP_TOLERANCE = 0.15
/** Share of shared non-zero region-years that must match for a partial duplicate. */
export const DUPLICATE_SHARE = 0.6
/** …and at least this many matching non-zero cells. */
export const DUPLICATE_MIN_CELLS = 20

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function median(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length / 2
  return s.length % 2 ? s[Math.floor(mid)] : (s[mid - 1] + s[mid]) / 2
}

function sortedPoints(values: Record<number, number>): Array<[number, number]> {
  return Object.entries(values)
    .map(([y, v]) => [Number(y), v] as [number, number])
    .filter(([y, v]) => Number.isFinite(y) && Number.isFinite(v))
    .sort((a, b) => a[0] - b[0])
}

/** Two significant digits, for "about 460". */
function roughly(value: number): number {
  if (value === 0 || !Number.isFinite(value)) return value
  const p = 10 ** (Math.floor(Math.log10(Math.abs(value))) - 1)
  return Math.round(value / p) * p
}

const PLAIN_MEASURE: MeasureSpec = { kind: 'quantity', unit: '', scale: 1, additive: true }

/** Evidence numbers go through formatValue like every other figure. */
function num(value: number, measure: MeasureSpec, about = false, withUnit = false): string {
  const v = about ? roughly(value) : value
  // The value's own decimals (46,622, not 46,622.00), never more than the measure publishes.
  const own = inferSourceDecimals([v], 4)
  return formatValue(v, { ...measure, sourceDecimals: Math.min(own, measure.sourceDecimals ?? own) }, 'table', { withUnit })
}

function yearSpan(a: number, b: number): string {
  return a === b ? String(a) : `${a}–${b}`
}

/** Median |log| change between consecutive positive observations, pooled over every series. */
export function typicalLogChange(series: RegionSeries): number {
  const changes: number[] = []
  for (const values of Object.values(series)) {
    const pts = sortedPoints(values)
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1][1]
      const b = pts[i][1]
      if (a > 0 && b > 0) changes.push(Math.abs(Math.log(b / a)))
    }
  }
  return changes.length ? median(changes) : 0
}

// ---------------------------------------------------------------------------
// spikes
// ---------------------------------------------------------------------------

export interface SpikeHit {
  year: number
  value: number
  /** The neighbours' level the value is compared with. */
  expected: number
  ratio: number
  direction: 'up' | 'down'
  /** Within DECIMAL_SLIP_TOLERANCE of a power of ten ≥ 10. */
  decimalSlip: boolean
}

/**
 * Isolated spikes and dips in one series. `typical` is the dataset's median
 * log change (typicalLogChange); series with negative values (changes,
 * balances) are skipped. The value is compared with the median of the two
 * nearest observations on each side; zeros next to it are floored at half the
 * series' median non-zero magnitude so a jump off zero still has a scale.
 */
export function findSpikes(values: Record<number, number>, typical = 0, ratio = SPIKE_RATIO): SpikeHit[] {
  const pts = sortedPoints(values)
  if (pts.length < 5 || pts.some(([, v]) => v < 0)) return []
  const nonZero = pts.map(([, v]) => v).filter((v) => v > 0)
  if (nonZero.length < 3) return []
  const floor = 0.5 * median(nonZero)
  const hits: SpikeHit[] = []
  for (let i = 2; i < pts.length - 2; i++) {
    const [year, v] = pts[i]
    if (v <= 0) continue
    // The series' own volatility, from the changes that do not touch this point.
    const own: number[] = []
    for (let j = 1; j < pts.length; j++) {
      if (j === i || j === i + 1) continue
      const a = pts[j - 1][1]
      const b = pts[j][1]
      if (a > 0 && b > 0) own.push(Math.abs(Math.log(b / a)))
    }
    const seriesTypical = own.length >= 4 ? median(own) : 0
    const minLog = Math.max(Math.log(ratio), SPIKE_NOISE_MULTIPLE * Math.max(typical, seriesTypical))
    const left = median([pts[i - 1][1], pts[i - 2][1]])
    const right = median([pts[i + 1][1], pts[i + 2][1]])
    const high = Math.max(left, right, floor)
    const low = Math.min(left, right)
    let hit: Omit<SpikeHit, 'decimalSlip'> | null = null
    if (Math.log(v / high) >= minLog) hit = { year, value: v, expected: Math.max(left, right), ratio: v / high, direction: 'up' }
    else if (low > 0 && Math.log(low / v) >= minLog) hit = { year, value: v, expected: low, ratio: low / v, direction: 'down' }
    if (!hit) continue
    const decade = 10 ** Math.round(Math.log10(hit.ratio))
    const decimalSlip = decade >= 10 && Math.abs(hit.ratio / decade - 1) <= DECIMAL_SLIP_TOLERANCE
    hits.push({ ...hit, decimalSlip })
  }
  return hits
}

// ---------------------------------------------------------------------------
// zeros
// ---------------------------------------------------------------------------

export interface ZeroRun {
  from: number
  to: number
  position: 'trailing' | 'embedded'
  /** Last value before the run (and first after, for an embedded run). */
  before: number
  after?: number
}

/**
 * Zeros that look like "not reported" rather than a real zero, in one series
 * whose values never otherwise drop to zero once they start:
 *   - trailing: the last two or more observations are zero, after at least
 *     two non-zero ones, and the series stepped down to zero (its last value
 *     is at least a quarter of its median) instead of declining;
 *   - embedded: one or two zeros between non-zero observations that are at
 *     least half the median, in a stock (`stock`: a year-end level such as
 *     road km) that only grows, or with neighbours of 20 or more (a count
 *     that size is never zero by chance).
 * Leading zero runs are handled at parse time (measure.ts dropLeadingZeroRun).
 */
export function findZeroRuns(values: Record<number, number>, stock = false): ZeroRun[] {
  const pts = sortedPoints(values)
  if (pts.some(([, v]) => v < 0)) return []
  const first = pts.findIndex(([, v]) => v !== 0)
  if (first === -1) return []
  const body = pts.slice(first)
  const zeroIdx = body.map(([, v], i) => (v === 0 ? i : -1)).filter((i) => i >= 0)
  if (zeroIdx.length === 0) return []
  const nonZero = body.filter(([, v]) => v !== 0).map(([, v]) => v)
  const med = median(nonZero)
  // One contiguous run only: zeros scattered through a series are real.
  const runStart = zeroIdx[0]
  const runEnd = zeroIdx[zeroIdx.length - 1]
  if (runEnd - runStart + 1 !== zeroIdx.length) return []

  if (runEnd === body.length - 1) {
    const len = runEnd - runStart + 1
    const before = body[runStart - 1][1]
    if (len >= 2 && runStart >= 2 && before >= 0.25 * med) {
      return [{ from: body[runStart][0], to: body[runEnd][0], position: 'trailing', before }]
    }
    return []
  }
  const len = runEnd - runStart + 1
  if (len > 2) return []
  const before = body[runStart - 1][1]
  const after = body[runEnd + 1][1]
  if (Math.min(before, after) < 0.5 * med) return []
  const growing = stock && nonZero.every((v, i) => i === 0 || v >= nonZero[i - 1])
  if (!growing && Math.min(before, after) < 20) return []
  return [{ from: body[runStart][0], to: body[runEnd][0], position: 'embedded', before, after }]
}

// ---------------------------------------------------------------------------
// one dataset
// ---------------------------------------------------------------------------

export interface DetectInput {
  datasetId: string
  metric?: string
  series: RegionSeries
  measure?: MeasureSpec
}

/**
 * Every candidate in one dataset × metric. Trailing zero runs that start in
 * the same year in at least half the regions with data are reported once for
 * the whole dataset (a series that stopped being published, or was
 * reclassified, rather than a regional typo).
 */
export function detectSeriesIssues(input: DetectInput): QualityCandidate[] {
  const { datasetId, metric, series } = input
  const measure = input.measure ?? PLAIN_MEASURE
  const base = { datasetId, ...(metric ? { metric } : {}) }
  const out: QualityCandidate[] = []
  const regions = Object.keys(series).sort()
  const all = regions.flatMap((r) => Object.values(series[r]).filter(Number.isFinite))

  if (all.every((v) => v === 0)) {
    return [{ ...base, kind: 'dead-series', suggested: 'purge', evidence: all.length ? `Every value is 0 (${all.length} region-years).` : 'No values.' }]
  }
  const withData = regions.filter((r) => Object.keys(series[r]).length > 0)
  const constant = withData.length > 0 && withData.every((r) => {
    const v = Object.values(series[r])
    return v.length >= 4 && v[0] !== 0 && v.every((x) => x === v[0])
  })
  if (constant) {
    out.push({ ...base, kind: 'constant-series', suggested: 'flag', evidence: `Every region reports one unchanging value in every year (${withData.length} regions).` })
  }

  const typical = typicalLogChange(series)
  const stock = measure.annualRollup === 'last'
  for (const region of regions) {
    for (const hit of findSpikes(series[region], typical)) {
      const evidence = `${num(hit.value, measure, false, true)} in ${hit.year} vs about ${num(hit.expected, measure, true)} in neighbouring years`
      out.push({ ...base, kind: 'spike', region, year: hit.year, suggested: hit.decimalSlip ? 'withhold' : 'flag', evidence })
    }
  }

  const trailing = new Map<number, Array<{ region: string; run: ZeroRun }>>()
  for (const region of regions) {
    for (const run of findZeroRuns(series[region], stock)) {
      if (run.position === 'trailing') {
        const list = trailing.get(run.from) ?? []
        list.push({ region, run })
        trailing.set(run.from, list)
        continue
      }
      out.push({
        ...base,
        kind: 'placeholder-zero',
        region,
        year: run.from,
        ...(run.to !== run.from ? { untilYear: run.to } : {}),
        suggested: 'flag',
        evidence: `${num(0, measure, false, true)} in ${yearSpan(run.from, run.to)} between ${num(run.before, measure)} and ${num(run.after ?? 0, measure)}`,
      })
    }
  }
  const nonZeroRegions = regions.filter((r) => Object.values(series[r]).some((v) => v !== 0)).length
  trailing.forEach((list, from) => {
    const to = Math.max(...list.map((l) => l.run.to))
    if (list.length >= 2 && list.length * 2 >= nonZeroRegions) {
      out.push({
        ...base,
        kind: 'placeholder-zero',
        year: from,
        untilYear: to,
        suggested: 'withhold',
        evidence: `${list.length} of ${nonZeroRegions} regions report 0 every year from ${from} after real values until ${from - 1}`,
      })
      return
    }
    for (const { region, run } of list) {
      out.push({
        ...base,
        kind: 'placeholder-zero',
        region,
        year: run.from,
        untilYear: run.to,
        suggested: 'flag',
        evidence: `${num(0, measure, false, true)} every year ${yearSpan(run.from, run.to)} after ${num(run.before, measure)} in ${run.from - 1}`,
      })
    }
  })
  return out
}

// ---------------------------------------------------------------------------
// within-dataset copied rows
// ---------------------------------------------------------------------------

/** Significant digits of a value (12 → 2, 0.40 → 1, 1077 → 4). */
function sigDigits(v: number): number {
  if (v === 0 || !Number.isFinite(v)) return 0
  return String(Number(Math.abs(v).toPrecision(12))).replace('.', '').replace(/^0+/, '').replace(/0+$/, '').length
}

/** Two regions matching on these figures by chance is implausible. */
const COPY_MIN_DIGITS = 8
/** A copied stretch of one column: this many observations and digits in all. */
const RUN_MIN_LENGTH = 4
const RUN_MIN_DIGITS = 12

/**
 * Figures one region repeats from another, exactly:
 *   - a region-year matching another region's same year on every metric
 *     (two or more metrics; a copied table row);
 *   - a run of RUN_MIN_LENGTH or more consecutive observations matching
 *     another region's same years (one metric; a copied stretch of a column).
 * A row must carry COPY_MIN_DIGITS significant digits and two different
 * non-zero values; a run must change every year, with three or more
 * significant digits in each value and RUN_MIN_DIGITS in all, so small or
 * carried-forward numbers (14 banks, 14, 15) never count. Runs only make sense
 * between regions: callers skip them for national datasets, whose sub-series
 * are often the same series under two names. The region reported is the
 * later one alphabetically; the reviewer decides which side is the copy.
 */
export function findCopiedRows(datasetId: string, byMetric: Record<string, RegionSeries>): QualityCandidate[] {
  const metrics = Object.keys(byMetric)
  if (metrics.length === 0) return []
  const regions = Array.from(new Set(metrics.flatMap((m) => Object.keys(byMetric[m])))).sort()
  const telling = (values: number[]) => {
    const nonZero = values.filter((v) => v !== 0)
    return new Set(nonZero).size >= 2 && nonZero.reduce((n, v) => n + sigDigits(v), 0) >= COPY_MIN_DIGITS
  }
  const out: QualityCandidate[] = []
  if (metrics.length >= 2) {
    const years = Array.from(new Set(metrics.flatMap((m) => Object.values(byMetric[m]).flatMap((v) => Object.keys(v).map(Number))))).sort((a, b) => a - b)
    for (const year of years) {
      const seen = new Map<string, string>()
      for (const region of regions) {
        const row = metrics.map((m) => byMetric[m][region]?.[year])
        if (row.some((v) => v === undefined) || !telling(row as number[])) continue
        const key = row.join('|')
        const other = seen.get(key)
        if (other) out.push({ datasetId, kind: 'copied-row', region, year, suggested: 'withhold', evidence: `${region} ${year} repeats ${other}’s ${year} figures exactly` })
        else seen.set(key, region)
      }
    }
    return out
  }
  const series = byMetric[metrics[0]]
  for (let i = 0; i < regions.length; i++) {
    for (let j = i + 1; j < regions.length; j++) {
      const a = series[regions[i]] ?? {}
      const b = series[regions[j]] ?? {}
      const common = Object.keys(a).map(Number).filter((y) => b[y] !== undefined).sort((x, y) => x - y)
      let run: number[] = []
      const flush = () => {
        const values = run.map((y) => a[y])
        const changing = values.every((v, k) => k === 0 || v !== values[k - 1])
        const digits = values.reduce((n, v) => n + sigDigits(v), 0)
        if (run.length >= RUN_MIN_LENGTH && changing && values.every((v) => sigDigits(v) >= 3) && digits >= RUN_MIN_DIGITS) {
          out.push({
            datasetId,
            kind: 'copied-row',
            region: regions[j],
            year: run[0],
            untilYear: run[run.length - 1],
            suggested: 'withhold',
            evidence: `${regions[j]} ${yearSpan(run[0], run[run.length - 1])} repeats ${regions[i]}’s figures for those years exactly`,
          })
        }
        run = []
      }
      for (const y of common) {
        if (a[y] === b[y] && a[y] !== 0) run.push(y)
        else flush()
      }
      flush()
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// duplicates across datasets
// ---------------------------------------------------------------------------

export interface DuplicateInput {
  datasetId: string
  /** Display name, for the evidence. */
  name?: string
  level: string
  series: RegionSeries
}

/**
 * Pairs of datasets at the same level whose values match cell for cell,
 * reported on the dataset listed second (the earlier one is the canonical
 * copy):
 *   - every region-year and value identical: a purge candidate;
 *   - at least DUPLICATE_SHARE of the non-zero region-years they share match
 *     (and DUPLICATE_MIN_CELLS or more): a note;
 *   - otherwise, whole years in which every shared region (five or more)
 *     matches while other years differ: a note naming those years.
 */
export function findDuplicateSeries(datasets: readonly DuplicateInput[]): QualityCandidate[] {
  const cellsOf = (s: RegionSeries) => {
    const cells = new Map<string, number>()
    for (const [region, byYear] of Object.entries(s)) {
      for (const [y, v] of Object.entries(byYear)) if (Number.isFinite(v)) cells.set(`${region.toLowerCase()}|${y}`, v)
    }
    return cells
  }
  const prepared = datasets.map((d) => ({ ...d, cells: cellsOf(d.series) }))
  // Index non-zero cells so only datasets sharing a value are compared.
  const index = new Map<string, number[]>()
  prepared.forEach((d, i) => {
    d.cells.forEach((v, key) => {
      if (v === 0) return
      const k = `${d.level}|${key}|${v}`
      const list = index.get(k) ?? []
      list.push(i)
      index.set(k, list)
    })
  })
  const shared = new Map<string, number>()
  index.forEach((list) => {
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const k = `${list[a]}:${list[b]}`
        shared.set(k, (shared.get(k) ?? 0) + 1)
      }
    }
  })
  const out: QualityCandidate[] = []
  shared.forEach((matches, k) => {
    if (matches < 10) return
    const [ia, ib] = k.split(':').map(Number)
    const a = prepared[ia]
    const b = prepared[ib]
    const label = a.name ?? a.datasetId
    let common = 0
    let commonNonZero = 0
    const byYear = new Map<number, { shared: number; equal: number }>()
    a.cells.forEach((v, key) => {
      if (!b.cells.has(key)) return
      common += 1
      const w = b.cells.get(key)!
      if (v === 0 && w === 0) return
      commonNonZero += 1
      const year = Number(key.slice(key.lastIndexOf('|') + 1))
      const y = byYear.get(year) ?? { shared: 0, equal: 0 }
      y.shared += 1
      if (v === w) y.equal += 1
      byYear.set(year, y)
    })
    const sameKeys = common === a.cells.size && common === b.cells.size
    const allEqual = sameKeys && Array.from(a.cells.entries()).every(([key, v]) => b.cells.get(key) === v)
    if (allEqual) {
      out.push({ datasetId: b.datasetId, duplicateOf: a.datasetId, kind: 'duplicate-series', suggested: 'purge', evidence: `every value matches ${label} (${common} region-years)` })
      return
    }
    if (matches >= DUPLICATE_MIN_CELLS && commonNonZero > 0 && matches / commonNonZero >= DUPLICATE_SHARE) {
      const pct = Math.round((matches / commonNonZero) * 100)
      out.push({ datasetId: b.datasetId, duplicateOf: a.datasetId, kind: 'duplicate-series', suggested: 'note', evidence: `${matches} of ${commonNonZero} shared region-years (${pct}%) match ${label} exactly` })
      return
    }
    const identicalYears = Array.from(byYear.entries())
      .filter(([, y]) => y.shared >= 5 && y.equal === y.shared)
      .map(([year]) => year)
      .sort((x, y) => x - y)
    if (identicalYears.length >= 2 && identicalYears.length < byYear.size) {
      const first = identicalYears[0]
      const last = identicalYears[identicalYears.length - 1]
      const contiguous = last - first + 1 === identicalYears.length
      out.push({
        datasetId: b.datasetId,
        duplicateOf: a.datasetId,
        kind: 'duplicate-series',
        year: first,
        ...(contiguous ? { untilYear: last } : {}),
        suggested: 'note',
        evidence: `every region matches ${label} exactly in ${contiguous ? yearSpan(first, last) : identicalYears.join(', ')}, but not in other years`,
      })
    }
  })
  return out.sort((x, y) => x.datasetId.localeCompare(y.datasetId))
}

/** Stable identity of a finding, shared by the audit, the register and the validator. */
export function candidateKey(c: Pick<QualityCandidate, 'datasetId' | 'metric' | 'region' | 'year' | 'kind'>): string {
  return [c.datasetId, c.metric ?? '', c.region ?? '', c.year ?? '', c.kind].join('|')
}
