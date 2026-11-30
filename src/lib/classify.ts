/**
 * Choropleth classification (digest R2–R6, R8).
 *
 * - Method: declared midpoint/threshold → manual with that break; roughly
 *   symmetric data without outliers → equal interval; otherwise natural breaks
 *   (ckmeans). Quantile only on request, never at province level (R2.2, R2.3).
 * - k: district 5, province 4, min 2, but never above floor(n/2) units with
 *   data (R3.3 wins: under 4 units → a single class).
 * - Interior breaks rounded to 1/2/5×10^n, never finer than the measure's
 *   sourceDecimals, without emptying a class; ends are the true min/max (R4).
 * - Time series are classified once over the pooled values of every year, so a
 *   colour means the same values in every frame (R5).
 *
 * Assignment rule: a class includes its lower bound; the top class is closed
 * at the maximum. Class i (0-based) covers [breaks[i-1], breaks[i]).
 */

import { scaleSqrt } from 'd3-scale'

export type ClassMethod = 'equal-interval' | 'natural-breaks' | 'quantile' | 'manual'
type ClassLevel = 'district' | 'province'
export type ClassSide = 'below' | 'neutral' | 'above'

/** Serialisable result of a classification. */
export interface Classification {
  method: ClassMethod
  /** Number of classes (breaks.length + 1). */
  k: number
  /** Ascending interior breaks; each is the inclusive lower bound of the next class. */
  breaks: number[]
  /** True data minimum and maximum (legend ends, never rounded outward). */
  min: number
  max: number
  /** Diverging midpoint (R6.2), when declared. */
  midpoint?: number
  /** Side of the midpoint for each class, when `midpoint` is set. */
  sides?: ClassSide[]
  /** Breaks computed once over all years (R5.1). */
  pooled: boolean
  /** The nice step the interior breaks are multiples of (absent when unrounded). */
  step?: number
}

export interface ClassifyOptions {
  level: ClassLevel
  /** 'auto' (default) applies the R2.2 rule. */
  method?: ClassMethod | 'auto'
  /** Requested class count; clamped to the level's range and to floor(n/2). */
  k?: number
  /** Breaks for method 'manual'. */
  breaks?: number[]
  /** Diverging midpoint (0 for change, 100 for an index, the national value). */
  midpoint?: number
  /** With a midpoint and odd k, a neutral class straddles it (R3.4). Default: even k, midpoint is a break. */
  neutralClass?: boolean
  /** A critical value (target, poverty line) that must be a break. */
  threshold?: number
  /** Breaks are never finer than 10^-sourceDecimals (R4.1). */
  sourceDecimals?: number
  /** Number of regions with data (for the floor(n/2) cap). Default: number of values (single year) / max per year (series). */
  units?: number
}

const DEFAULT_K: Record<ClassLevel, number> = { district: 5, province: 4 }
const MAX_K: Record<ClassLevel, number> = { district: 6, province: 5 }

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

function finiteSorted(values: Iterable<number | null | undefined>): number[] {
  const out: number[] = []
  for (const v of Array.from(values)) if (typeof v === 'number' && Number.isFinite(v)) out.push(v)
  return out.sort((a, b) => a - b)
}

function quantileOf(sorted: readonly number[], p: number): number {
  const pos = (sorted.length - 1) * p
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

/** Fisher–Pearson sample skewness g1 (0 for fewer than 3 values or no spread). */
function skewness(values: readonly number[]): number {
  const n = values.length
  if (n < 3) return 0
  const mean = values.reduce((a, b) => a + b, 0) / n
  let m2 = 0
  let m3 = 0
  for (const v of values) {
    const d = v - mean
    m2 += d * d
    m3 += d * d * d
  }
  m2 /= n
  m3 /= n
  return m2 === 0 ? 0 : m3 / m2 ** 1.5
}

/** Any value beyond Q1 − 3·IQR or Q3 + 3·IQR. */
function hasExtremeOutliers(values: readonly number[]): boolean {
  const s = finiteSorted(values)
  if (s.length < 4) return false
  const q1 = quantileOf(s, 0.25)
  const q3 = quantileOf(s, 0.75)
  const iqr = q3 - q1
  return s[0] < q1 - 3 * iqr || s[s.length - 1] > q3 + 3 * iqr
}

// ---------------------------------------------------------------------------
// Raw breaks per method
// ---------------------------------------------------------------------------

function equalIntervalBreaks(min: number, max: number, k: number): number[] {
  const width = (max - min) / k
  return Array.from({ length: k - 1 }, (_, i) => min + width * (i + 1))
}

/** Lower bounds of k quantile classes; ties are never split. */
function quantileBreaks(sorted: readonly number[], k: number): number[] {
  const breaks: number[] = []
  for (let i = 1; i < k; i++) {
    const b = sorted[Math.floor((i * sorted.length) / k)]
    if (b > sorted[0] && (breaks.length === 0 || b > breaks[breaks.length - 1])) breaks.push(b)
  }
  return breaks
}

/**
 * Optimal 1-D k-means (ckmeans / Jenks natural breaks) by dynamic programming
 * over the distinct values with multiplicities: O(k·m²) for m distinct values.
 * Returns interior breaks placed midway between adjacent clusters.
 */
export function naturalBreaks(values: readonly number[], k: number): number[] {
  const sorted = finiteSorted(values)
  const xs: number[] = []
  const ws: number[] = []
  for (const v of sorted) {
    if (xs.length && xs[xs.length - 1] === v) ws[ws.length - 1] += 1
    else {
      xs.push(v)
      ws.push(1)
    }
  }
  const m = xs.length
  k = Math.min(k, m)
  if (k < 2) return []
  // Prefix sums of weight, weighted sum and weighted sum of squares (shifted for stability).
  const shift = xs[Math.floor(m / 2)]
  const W = new Float64Array(m + 1)
  const S = new Float64Array(m + 1)
  const Q = new Float64Array(m + 1)
  for (let i = 0; i < m; i++) {
    const x = xs[i] - shift
    W[i + 1] = W[i] + ws[i]
    S[i + 1] = S[i] + ws[i] * x
    Q[i + 1] = Q[i] + ws[i] * x * x
  }
  // Within-cluster sum of squares of xs[i..j] (inclusive).
  const ssq = (i: number, j: number) => {
    const w = W[j + 1] - W[i]
    const s = S[j + 1] - S[i]
    return Q[j + 1] - Q[i] - (s * s) / w
  }
  // cost[c][j]: best cost of splitting xs[0..j] into c+1 clusters; back[c][j]: start of the last cluster.
  const cost: Float64Array[] = []
  const back: Int32Array[] = []
  cost.push(new Float64Array(m))
  back.push(new Int32Array(m))
  for (let j = 0; j < m; j++) cost[0][j] = ssq(0, j)
  for (let c = 1; c < k; c++) {
    const row = new Float64Array(m).fill(Infinity)
    const b = new Int32Array(m)
    for (let j = c; j < m; j++) {
      for (let i = c; i <= j; i++) {
        const v = cost[c - 1][i - 1] + ssq(i, j)
        if (v < row[j]) {
          row[j] = v
          b[j] = i
        }
      }
    }
    cost.push(row)
    back.push(b)
  }
  const starts: number[] = []
  let j = m - 1
  for (let c = k - 1; c > 0; c--) {
    const i = back[c][j]
    starts.unshift(i)
    j = i - 1
  }
  return starts.map((i) => (xs[i - 1] + xs[i]) / 2)
}

// ---------------------------------------------------------------------------
// Nice rounding (R4.1)
// ---------------------------------------------------------------------------

function stepDecimals(step: number): number {
  return Math.max(0, Math.ceil(-Math.log10(step) - 1e-9))
}

function roundTo(value: number, step: number): number {
  return Number((Math.round(value / step) * step).toFixed(stepDecimals(step)))
}

/** 1/2/5 × 10^n steps from at most `start` down to at least `floor`, descending. */
function niceStepsDescending(start: number, floor: number): number[] {
  const out: number[] = []
  let e = Math.ceil(Math.log10(start))
  const minE = Math.floor(Math.log10(floor)) - 1
  for (; e >= minE; e--) {
    for (const m of [5, 2, 1]) {
      const s = Number((m * 10 ** e).toPrecision(12))
      if (s <= start && s >= floor) out.push(s)
    }
  }
  return out
}

function countsFor(sorted: readonly number[], breaks: readonly number[]): number[] {
  const counts = new Array(breaks.length + 1).fill(0)
  for (const v of sorted) counts[classOfValue(v, breaks)] += 1
  return counts
}

function classOfValue(value: number, breaks: readonly number[]): number {
  let i = 0
  while (i < breaks.length && value >= breaks[i]) i += 1
  return i
}

/**
 * Round interior breaks to the coarsest nice step that keeps them strictly
 * increasing inside (min, max] and leaves every originally non-empty class
 * non-empty. `fixed` breaks (midpoint, threshold) are kept exactly.
 */
function niceBreaks(
  raw: readonly number[],
  sorted: readonly number[],
  minStep: number,
  fixed: ReadonlySet<number> = new Set(),
): { breaks: number[]; step?: number } {
  if (raw.length === 0) return { breaks: [] }
  const min = sorted[0]
  const max = sorted[sorted.length - 1]
  const range = max - min
  if (range <= 0) return { breaks: [...raw] }
  const before = countsFor(sorted, raw)
  const floor = Math.max(minStep, range * 1e-9)
  for (const step of niceStepsDescending(range / 2, floor)) {
    const rounded = raw.map((b) => (fixed.has(b) ? b : roundTo(b, step)))
    let ok = rounded.every((b, i) => (i === 0 || b > rounded[i - 1]) && b > min && b <= max)
    if (ok) {
      const after = countsFor(sorted, rounded)
      ok = before.every((c, i) => c === 0 || after[i] > 0)
    }
    if (ok) return { breaks: rounded, step }
  }
  return { breaks: [...raw] }
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

function resolveK(opts: ClassifyOptions, units: number, distinct: number): number {
  const requested = opts.k ?? DEFAULT_K[opts.level]
  // R3.3 wins over the minimum of 2: fewer than 4 units with data get one class.
  const capped = Math.min(Math.max(2, requested), MAX_K[opts.level], Math.floor(units / 2))
  return Math.max(1, Math.min(capped, distinct))
}

/** The R2.2 auto rule, applied to the values being classed. */
function autoMethod(values: readonly number[], opts: Pick<ClassifyOptions, 'midpoint' | 'threshold'> = {}): ClassMethod {
  if (opts.midpoint !== undefined || opts.threshold !== undefined) return 'manual'
  return Math.abs(skewness(values)) < 1 && !hasExtremeOutliers(values) ? 'equal-interval' : 'natural-breaks'
}

function statisticalBreaks(sorted: readonly number[], method: ClassMethod, k: number): number[] {
  const min = sorted[0]
  const max = sorted[sorted.length - 1]
  if (method === 'quantile') return quantileBreaks(sorted, k)
  if (method === 'natural-breaks') return naturalBreaks(sorted, k)
  return equalIntervalBreaks(min, max, k)
}

/** Diverging breaks: each arm gets its own equal intervals; the midpoint is a break or the neutral class centre. */
function divergingBreaks(min: number, max: number, mid: number, k: number, neutral: boolean): number[] {
  if (!(mid > min && mid < max)) return equalIntervalBreaks(min, max, k)
  const low = mid - min
  const high = max - mid
  if (neutral && k % 2 === 1 && k >= 3) {
    const arm = (k - 1) / 2
    const half = Math.min(low, high) / (2 * arm + 1)
    const lowEdge = mid - half
    const highEdge = mid + half
    const lower = equalIntervalBreaks(min, lowEdge, arm).concat(arm > 0 ? [lowEdge] : [])
    const upper = [highEdge].concat(equalIntervalBreaks(highEdge, max, arm))
    return [...lower, ...upper]
  }
  const even = k % 2 === 0 ? k : Math.max(2, k - 1)
  const arm = even / 2
  return [...equalIntervalBreaks(min, mid, arm), mid, ...equalIntervalBreaks(mid, max, arm)]
}

/** Which side of the midpoint each class lies on. */
function classSides(c: Pick<Classification, 'breaks' | 'min' | 'max' | 'midpoint'>): ClassSide[] | undefined {
  if (c.midpoint === undefined) return undefined
  const bounds = [c.min, ...c.breaks, c.max]
  return bounds.slice(0, -1).map((lo, i) => {
    const hi = bounds[i + 1]
    if (hi <= c.midpoint!) return 'below'
    if (lo >= c.midpoint!) return 'above'
    return 'neutral'
  })
}

function classifySorted(sorted: number[], opts: ClassifyOptions, units: number, pooled: boolean): Classification | null {
  if (sorted.length === 0) return null
  let k = resolveK(opts, units, new Set(sorted).size)
  let result = classifyWithK(sorted, opts, k, pooled)
  // One year's classes must all be populated (R2.3); pooled breaks may leave a year's class empty (R5.2).
  if (!pooled && !(opts.method === 'manual' && opts.breaks)) {
    while (k > 2 && countsFor(sorted, result.breaks).some((n) => n === 0)) {
      k -= 1
      result = classifyWithK(sorted, opts, k, pooled)
    }
  }
  return result
}

function classifyWithK(sorted: number[], opts: ClassifyOptions, k0: number, pooled: boolean): Classification {
  const min = sorted[0]
  const max = sorted[sorted.length - 1]
  const minStep = opts.sourceDecimals !== undefined ? 10 ** -Math.max(0, opts.sourceDecimals) : 0

  let method: ClassMethod = opts.method && opts.method !== 'auto' ? opts.method : autoMethod(sorted, opts)
  // Quantile with 9 provinces leaves ~2 per class (R2.3).
  if (method === 'quantile' && opts.level === 'province') method = autoMethod(sorted)

  let raw: number[]
  const fixed = new Set<number>()
  if (k0 < 2 || max === min) {
    raw = []
  } else if (method === 'manual' && opts.breaks) {
    raw = Array.from(new Set(opts.breaks)).filter((b) => b > min && b <= max).sort((a, b) => a - b)
    raw.forEach((b) => fixed.add(b))
  } else if (opts.midpoint !== undefined) {
    method = 'manual'
    raw = divergingBreaks(min, max, opts.midpoint, k0, Boolean(opts.neutralClass))
    if (raw.includes(opts.midpoint)) fixed.add(opts.midpoint)
  } else {
    const base = method === 'manual' ? autoMethod(sorted) : method
    raw = statisticalBreaks(sorted, base, k0)
    const t = opts.threshold
    if (t !== undefined && t > min && t < max) {
      method = 'manual'
      if (raw.length === 0) raw = [t]
      else {
        let nearest = 0
        raw.forEach((b, i) => {
          if (Math.abs(b - t) < Math.abs(raw[nearest] - t)) nearest = i
        })
        raw[nearest] = t
        raw = Array.from(new Set(raw)).sort((a, b) => a - b)
      }
      fixed.add(t)
    }
  }

  const { breaks, step } = method === 'manual' && opts.breaks ? { breaks: raw, step: undefined } : niceBreaks(raw, sorted, minStep, fixed)
  const result: Classification = { method, k: breaks.length + 1, breaks, min, max, pooled }
  if (step !== undefined) result.step = step
  if (opts.midpoint !== undefined) {
    result.midpoint = opts.midpoint
    result.sides = classSides(result)
  }
  return result
}

/** Classify one year's values. Null when there is no finite value. */
export function classify(values: ReadonlyArray<number | null | undefined>, opts: ClassifyOptions): Classification | null {
  const sorted = finiteSorted(values)
  return classifySorted(sorted, opts, opts.units ?? sorted.length, false)
}

/**
 * Classify a time series once over the pooled values of every year (R5.1):
 * the breaks are identical for every year, and a year may leave classes empty.
 * Accepts year → values, or an already pooled flat array (pass `units`).
 */
export function classifySeries(
  values: Readonly<Record<number, ReadonlyArray<number | null | undefined>>> | ReadonlyArray<number | null | undefined>,
  opts: ClassifyOptions,
): Classification | null {
  if (Array.isArray(values)) {
    const sorted = finiteSorted(values)
    return classifySorted(sorted, opts, opts.units ?? sorted.length, true)
  }
  let units = 0
  const pooled: number[] = []
  for (const yearValues of Object.values(values as Record<number, ReadonlyArray<number | null | undefined>>)) {
    const finite = finiteSorted(yearValues)
    units = Math.max(units, finite.length)
    pooled.push(...finite)
  }
  return classifySorted(pooled.sort((a, b) => a - b), opts, opts.units ?? units, true)
}

/** Store `seriesData` (region → year → value) as year → values, for `classifySeries`. */
export function valuesByYear(seriesData: Record<string, Record<number, number>>, years?: readonly number[]): Record<number, number[]> {
  const keep = years ? new Set(years) : null
  const out: Record<number, number[]> = {}
  for (const byYear of Object.values(seriesData)) {
    for (const [y, v] of Object.entries(byYear)) {
      const year = Number(y)
      if (keep && !keep.has(year)) continue
      if (!Number.isFinite(v)) continue
      ;(out[year] ??= []).push(v)
    }
  }
  return out
}

/**
 * Class index (0 = lowest) of a value, or null for no data. Lower bounds are
 * inclusive; values outside [min, max] (another year, unpooled) clamp to the
 * end classes.
 */
export function classIndexFor(value: number | null | undefined, c: Pick<Classification, 'breaks'>): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null
  return classOfValue(value, c.breaks)
}

/** Number of values in each class (no-data excluded). */
export function classCounts(values: ReadonlyArray<number | null | undefined>, c: Pick<Classification, 'breaks'>): number[] {
  const counts = new Array(c.breaks.length + 1).fill(0)
  for (const v of values) {
    const i = classIndexFor(v, c)
    if (i !== null) counts[i] += 1
  }
  return counts
}

export interface ClassLabel {
  /** Inclusive lower bound. */
  lower: number
  /** Upper bound: exclusive except for the top class, which is closed at max. */
  upper: number
  upperInclusive: boolean
  text: string
}

/**
 * Legend labels consistent with `classIndexFor` (R4.3): "10 – < 20" for every
 * class but the top, which reads "40 – 52" (closed at the data max). Pass
 * `(v) => formatValue(v, measure, 'legend')` as `format`.
 */
export function classLabels(c: Classification, format: (value: number) => string): ClassLabel[] {
  const bounds = [c.min, ...c.breaks, c.max]
  const dash = '–'
  return bounds.slice(0, -1).map((lower, i) => {
    const upper = bounds[i + 1]
    const top = i === bounds.length - 2
    const text = top ? `${format(lower)} ${dash} ${format(upper)}` : `${format(lower)} ${dash} < ${format(upper)}`
    return { lower, upper, upperInclusive: top, text }
  })
}

// ---------------------------------------------------------------------------
// Proportional symbols (R8)
// ---------------------------------------------------------------------------

/** Circle radius with area proportional to value; 0 for zero, negative or no data. */
export function symbolRadius(value: number | null | undefined, maxValue: number, rMax: number): number {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) return 0
  if (!Number.isFinite(maxValue) || maxValue <= 0) return 0
  // A flagged value above the scale's maximum (left out of it) draws at the largest size.
  return scaleSqrt().domain([0, maxValue]).range([0, rMax]).clamp(true)(value)
}

function niceAtMost(v: number): number {
  const e = Math.floor(Math.log10(v))
  for (const m of [5, 2.5, 2, 1]) {
    const n = Number((m * 10 ** e).toPrecision(12))
    if (n <= v) return n
  }
  return Number((10 ** e).toPrecision(12))
}

/**
 * 2–3 nice legend values for nested circles: the largest nice number not above
 * max, then about a quarter and a sixteenth of it (half and quarter radius).
 * Use the max over all years (R8.3).
 */
export function symbolLegendValues(maxValue: number): number[] {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return []
  const top = niceAtMost(maxValue)
  const out = [top]
  for (const f of [4, 16]) {
    const v = niceAtMost(top / f)
    if (v < out[out.length - 1]) out.push(v)
  }
  return out
}
