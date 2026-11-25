/**
 * One number system for every view.
 *
 * Every figure on screen (header, map tooltip, legend, rankings, inspector,
 * plot axes and tooltips, table, CEB panel) resolves through `formatValue`
 * with a `MeasureSpec` (what the number measures) and a `FormatContext` (where
 * it is shown). Precision is decided per dataset from the measure kind, the
 * source's published decimals and the range of the series on screen, so the
 * same value never renders four different ways.
 *
 * The legacy unit-string helpers below (`normalizeUnitLabel`,
 * `getUnitScaleKind`, `isAdditiveMeasure`, `formatMetricValue`) stay exported:
 * the data layer uses them to canonicalize units, and `measureFromUnit` uses
 * them to derive a MeasureSpec when the manifest does not carry one yet.
 */

import type { DatasetManifestEntry, MeasureKind, MeasureSpec } from '@/types'

/** Lowercase tokens treated as "no real unit" — do not append to numbers. */
const NON_DISPLAY_UNITS = new Set([
  '',
  'value',
  'values',
  'none',
  'null',
  'n/a',
  'na',
  'n.a.',
  'n.a',
  'unknown',
  'unspecified',
  'tbd',
  '-',
  '—',
  '--',
  'unit',
  'units',
  'number',
  'numbers',
])

/** Where the string is shown — affects K/M compression rules. */
export type FormatMetricDensity = 'compact' | 'comfortable'

/** Optional prefs (from app settings); omit for defaults. */
export type FormatMetricOptions = {
  /** When false, no digit grouping (e.g. thousands separator). Default true. */
  useGrouping?: boolean
  /**
   * Max significant digits for the numeric part; `0` or omit = existing auto behavior.
   * Applied before unit suffix; integers stay integer when exact.
   */
  maxSignificantDigits?: number
}

/** Stable locale so map/sidebar numbers match across browsers and CI. */
const VALUE_LOCALE = 'en-US'
const NBSP = '\u00a0'

function applySignificantDigits(value: number, maxSig: number): number {
  if (maxSig <= 0 || !Number.isFinite(value) || value === 0) return value
  return Number.parseFloat(value.toPrecision(maxSig))
}

function formatWithGrouping(
  value: number,
  useGrouping: boolean,
  fractionDigits?: { max: number; min?: number },
): string {
  if (!Number.isFinite(value)) return '—'
  const opts: Intl.NumberFormatOptions = {
    useGrouping,
    ...(fractionDigits
      ? { maximumFractionDigits: fractionDigits.max, minimumFractionDigits: fractionDigits.min ?? 0 }
      : {}),
  }
  return value.toLocaleString(VALUE_LOCALE, opts)
}

/**
 * Returns true when `unit` should be shown beside numeric values (tooltips, sidebar, charts).
 * Placeholders like "value", "None", or empty strings are rejected.
 */
export function isDisplayableUnit(unit: string | null | undefined): boolean {
  if (unit == null) return false
  const t = unit.trim()
  if (t.length === 0) return false
  return !NON_DISPLAY_UNITS.has(t.toLowerCase())
}

/** Rates, shares, ratios, indices, per-capita, temperatures — summing across regions is meaningless. */
const NON_ADDITIVE_RE = /%|percent|\bper\b|\brate\b|\bratio\b|\bindex\b|\baverage\b|\bmean\b|\bpp\b|°/i

/**
 * Whether summing this unit across regions is meaningful. Counts (rooms, persons,
 * vehicles) and currency are additive; percentages, rates, ratios, indices, and
 * per-capita figures are NOT — for those, a "total" is nonsense (e.g. summing
 * district percentages to 340%). Callers should lead with an average instead.
 * Unitless values default to additive.
 */
export function isAdditiveUnit(unit: string | null | undefined): boolean {
  if (!isDisplayableUnit(unit)) return true
  return !NON_ADDITIVE_RE.test(unit!.trim())
}

/**
 * Prefer explicit units, but safely handle sources that omit a scale while
 * leaving an unmistakable rate/index clue in the measure title.
 */
export function isAdditiveMeasure(unit: string | null | undefined, measureLabel?: string): boolean {
  if (!isAdditiveUnit(unit)) return false
  return !/\b(rate|ratio|index|share|percentage|percent|per capita|average|mean)\b|%/i.test(measureLabel ?? '')
}

type UnitScaleKind = 'percent' | 'thousand' | 'million' | 'billion' | 'generic'

/**
 * Single-pass magnitude-suffix detection. We match once per kind instead of
 * running 5+ overlapping regexes for "million"-flavored strings. `\bmn\.?\b`
 * already catches "Mn", "Mn.", "Rs. Mn", "Rs.Mn", "LKR Mn", "5 Mn" etc.
 * because `\b` is a word boundary, so there is no need for the extra
 * start-anchored / prefix variants that lived here before.
 */
const BILLION_RE = /\b(?:bn|billions?)\.?\b/i
const MILLION_RE = /\b(?:mn|millions?)\.?\b/i
const THOUSAND_RE = /(?:['’`]\s*0{3}|\bthousand(?:s)?\.?\b)/i
const SCALE_TOKEN_RE = /(?:\b(?:bn|billions?|mn|millions?|thousand(?:s)?)\.?\b|['’`]\s*0{3})/gi

export function getUnitScaleKind(unit: string): UnitScaleKind {
  const t = unit.trim()
  const lower = t.toLowerCase()

  if (lower === '%' || lower === 'percent' || lower === 'percentage') return 'percent'
  if (BILLION_RE.test(t)) return 'billion'
  if (MILLION_RE.test(t)) return 'million'
  if (THOUSAND_RE.test(t)) return 'thousand'
  return 'generic'
}

/** Upstream `scale` strings that carry no real unit and should display bare. */
const PLACEHOLDER_UNIT_RE =
  /^(?:unit|units|number|numbers|none|null|value|values|n\.?\s*a\.?|tbd|unknown|unspecified|-|—|--)$/i

/** Messy upstream scale strings → our canonical display vocabulary (non-magnitude units). */
const KNOWN_UNIT_MAP: Record<string, string> = {
  'metric tonne': 'tonnes',
  'metric tonnes': 'tonnes',
  tonne: 'tonnes',
  tonnes: 'tonnes',
  ton: 'tonnes',
  kilometres: 'km',
  kilometers: 'km',
  km: 'km',
  'giga watt hours': 'GWh',
  gwh: 'GWh',
  'mega watt': 'MW',
  megawatt: 'MW',
  mw: 'MW',
  kwh: 'kWh',
  teus: 'TEUs',
  'ton kilometres': 'ton-km',
  'ton kilometers': 'ton-km',
  'sq. km.': 'sq km',
  'sq km': 'sq km',
  'sq.km.': 'sq km',
  'index value': 'index',
  'index points': 'index',
  'index point': 'index',
}

/**
 * Canonicalize the inconsistent upstream `scale` strings (e.g. nuuuwan/CBSL:
 * "Million", "Millions", "Mn.", "Rs. million", "' 000", "Thousands", "Unit",
 * "Number", "Percentage") into the small, consistent vocabulary the formatter
 * understands. Placeholders collapse to '' (rendered with no unit); magnitudes
 * fold into "Mn"/"Bn"/"'000" (currency-aware → "Rs. Mn"); recognized measures
 * map to short forms ("Metric Tonne" → "tonnes"). Unknown-but-real units pass
 * through whitespace-normalized so we never invent or drop information.
 */
export function normalizeUnitLabel(raw: string | null | undefined): string {
  if (raw == null) return ''
  const t = raw.trim().replace(/\s+/g, ' ')
  if (t === '' || PLACEHOLDER_UNIT_RE.test(t)) return ''
  const lower = t.toLowerCase()
  if (t === '%' || lower === 'percent' || lower === 'percentage') return '%'
  const currency = /(?:\b(?:us|usd)\b|us\$)/i.test(t) ? 'US$' : /\b(?:rs|lkr)\b/i.test(t) ? 'Rs.' : ''
  if (/\b(?:bn|billion)\b\.?/i.test(t)) return currency ? `${currency} Bn` : 'Bn'
  if (/\b(?:mn|millions?)\b\.?/i.test(t)) return currency ? `${currency} Mn` : 'Mn'
  if (/['’`]\s*0{3}|\bthousands?\b/i.test(t)) return "'000"
  return KNOWN_UNIT_MAP[lower] ?? t
}

function isEffectivelyInteger(value: number): boolean {
  return Math.abs(value - Math.round(value)) < 1e-9
}

function compactFractionDigits(value: number): number {
  const abs = Math.abs(value)
  if (abs >= 100) return 0
  return 1
}

function formatCompactNumber(value: number, useGrouping = true, maxSig = 0): string {
  if (!Number.isFinite(value)) return '—'
  let v = value
  if (maxSig > 0) {
    v = applySignificantDigits(value, maxSig)
  }

  const abs = Math.abs(v)
  const compactScales: Array<{ threshold: number; suffix: string }> = [
    { threshold: 1_000_000_000_000, suffix: 'T' },
    { threshold: 1_000_000_000, suffix: 'B' },
    { threshold: 1_000_000, suffix: 'M' },
    { threshold: 1_000, suffix: 'K' },
  ]

  const scale = compactScales.find((entry) => abs >= entry.threshold)
  if (!scale) return formatPreferredNumeric(v, useGrouping, maxSig)

  const scaled = v / scale.threshold
  const formatted = formatWithGrouping(scaled, useGrouping, { max: compactFractionDigits(scaled) })
  return `${formatted}${scale.suffix}`
}

/** Integers when whole; otherwise a modest number of fraction digits. */
function formatPreferredNumeric(
  value: number,
  useGrouping = true,
  maxSig = 0,
): string {
  if (!Number.isFinite(value)) return '—'
  let v = value
  if (maxSig > 0) {
    v = applySignificantDigits(value, maxSig)
  }
  if (isEffectivelyInteger(v)) {
    return formatWithGrouping(Math.round(v), useGrouping)
  }
  return formatWithGrouping(v, useGrouping, { max: maxSig > 0 ? Math.min(8, maxSig) : 4, min: 0 })
}

function formatPercentValue(value: number, useGrouping = true, maxSig = 0): string {
  if (!Number.isFinite(value)) return '—'
  let v = value
  if (maxSig > 0) {
    v = applySignificantDigits(value, maxSig)
  }
  if (isEffectivelyInteger(v)) {
    return `${formatWithGrouping(Math.round(v), useGrouping)}%`
  }
  return `${formatWithGrouping(v, useGrouping, { max: 2 })}%`
}

/**
 * Generic magnitudes: compact uses K/M; comfortable prefers grouped integers / decimals.
 */
function formatGenericMagnitude(
  value: number,
  density: FormatMetricDensity,
  useGrouping = true,
  maxSig = 0,
): string {
  if (!Number.isFinite(value)) return '—'

  if (density === 'comfortable') {
    return formatPreferredNumeric(value, useGrouping, maxSig)
  }

  let v = value
  if (maxSig > 0) {
    v = applySignificantDigits(value, maxSig)
  }

  return formatCompactNumber(v, useGrouping, maxSig)
}

function unitInputMultiplier(scale: UnitScaleKind): number {
  if (scale === 'billion') return 1_000_000_000
  if (scale === 'million') return 1_000_000
  if (scale === 'thousand') return 1_000
  return 1
}

/** Currency tokens we render as a leading symbol (Rs 5.8B), never a trailing label. */
const CURRENCY_TOKEN_RE = /\b(?:rs|lkr|usd|eur|gbp)\b\.?|US\$|[$£€]/i

/**
 * Split a unit into its currency symbol (if any) and the remaining label.
 * "Rs. Mn" → { Rs, "Mn" }, "Rs./month" → { Rs, "/month" }, "rooms" → { null, "rooms" }.
 */
function detectCurrency(unit: string): { symbol: string | null; rest: string } {
  const match = unit.match(CURRENCY_TOKEN_RE)
  if (!match) return { symbol: null, rest: unit }
  const raw = match[0].replace(/\.$/, '')
  const symbol = raw.toLowerCase() === 'us$'
    ? 'US$'
    : /^[a-z]+$/i.test(raw) ? (raw.toLowerCase() === 'rs' ? 'Rs' : raw.toUpperCase()) : raw
  const rest = unit
    .replace(CURRENCY_TOKEN_RE, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .trim()
  return { symbol, rest }
}

/** Strip magnitude tokens (Mn, '000 …) and tidy parens — used once a scale is folded into K/M/B. */
function stripScaleTokens(label: string): string {
  return label
    .replace(SCALE_TOKEN_RE, '')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[.,]+$/g, '')
    .trim()
}

/** Compose symbol prefix + number + trailing label with consistent spacing. */
function assembleUnit(symbol: string | null, num: string, suffix: string): string {
  let head = num
  if (symbol) {
    const glue = /^[$£€]$/.test(symbol) ? '' : NBSP
    head = `${symbol}${glue}${num}`
  }
  if (!suffix) return head
  // Per-period qualifiers (/month, /capita) attach with no space; real labels get one.
  return suffix.startsWith('/') ? `${head}${suffix}` : `${head}${NBSP}${suffix}`
}

/**
 * @deprecated Legacy unit-string formatter. Views format through
 * `formatValue(value, measure, context)`; this stays for callers outside the UI.
 *
 * @param density - `compact` for map tooltips (comma-grouped millions, no stacked K/M);
 *   `comfortable` for sidebar and charts (integers when whole, else decimals).
 */
export function formatMetricValue(
  value: number,
  unit: string | null,
  density: FormatMetricDensity = 'comfortable',
  options?: FormatMetricOptions,
): string {
  if (!Number.isFinite(value)) return '—'

  const useGrouping = options?.useGrouping !== false
  const maxSig = options?.maxSignificantDigits && options.maxSignificantDigits > 0
    ? Math.min(12, Math.max(1, Math.floor(options.maxSignificantDigits)))
    : 0

  if (!isDisplayableUnit(unit)) {
    return formatGenericMagnitude(value, density, useGrouping, maxSig)
  }

  const u = unit!.trim()
  const scale = getUnitScaleKind(u)

  if (scale === 'percent') {
    return formatPercentValue(value, useGrouping, maxSig)
  }

  const { symbol, rest } = detectCurrency(u)

  // Magnitude-bearing units (Mn., Bn., '000 …): on dense map tooltips, normalize
  // to the base value and fold the scale into K/M/B (5800 "Rs. Mn" → "Rs 5.8B").
  // Everywhere else (tables, sidebar, charts) preserve the authored scale word
  // faithfully (80 "Rs. Mn" → "Rs 80 Mn"). A currency symbol always leads as a
  // prefix in BOTH densities so money reads consistently across the app.
  if (scale === 'thousand' || scale === 'million' || scale === 'billion') {
    if (density === 'compact') {
      const base = value * unitInputMultiplier(scale)
      const num = formatCompactNumber(base, useGrouping, maxSig || 3)
      return assembleUnit(symbol, num, stripScaleTokens(rest))
    }
    const num = formatPreferredNumeric(value, useGrouping, maxSig)
    return assembleUnit(symbol, num, rest)
  }

  const num = formatGenericMagnitude(value, density, useGrouping, maxSig)
  return assembleUnit(symbol, num, rest)
}

/* ────────────────────────────────────────────────────────────────────────────
 * MeasureSpec number system
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Where a number is shown. Each context has one rendering rule:
 *
 * - `headline`: one focal value (inspector, region profile). Full precision,
 *   grouped. Use `formatValueParts` to style the unit apart from the number.
 * - `inline`:   a value inside a sentence or chip. Compact, 3 significant
 *   digits, unit attached ("2.31M persons", "92.1%").
 * - `tooltip`:  hover readout for one value. Full precision with the unit.
 * - `axis`:     chart tick. Compact, decimals from the tick step, no unit (the
 *   axis title carries it).
 * - `legend`:   colour-scale stop. Compact, 2 significant digits, no unit (the
 *   legend caption carries it).
 * - `table`:    a cell in a column of numbers. Full precision, grouped, the
 *   same decimals for every row, no unit (the column header carries it).
 * - `delta`:    a signed change. Percent measures change in percentage points.
 */
export type FormatContext = 'headline' | 'inline' | 'tooltip' | 'axis' | 'legend' | 'table' | 'delta'

export interface FormatOptions {
  /**
   * Every value of the series currently on screen. Precision is resolved once
   * for the whole series so a column, legend or axis shares its decimals.
   */
  domain?: readonly number[]
  /** App-derived value (mean, median, difference) rather than a published one. */
  derived?: boolean
  /** Force the unit on or off. Defaults: on for headline/inline/tooltip, off elsewhere. */
  withUnit?: boolean
  /** Tick spacing for `axis`, so 0.5M / 1M / 1.5M share one decimal. */
  step?: number
  /** Thousands separators. Default true. */
  useGrouping?: boolean
}

const MINUS = '−'
const COMPACT_STEPS: ReadonlyArray<readonly [number, string]> = [
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'K'],
]
const SCALE_WORD: Record<MeasureSpec['scale'], string> = { 1: '', 1e3: "'000", 1e6: 'Mn', 1e9: 'Bn' }

/** Nouns that name whole, countable things: these never show fractional digits. */
const COUNT_UNIT_RE =
  /\b(?:persons?|people|population|individuals?|households?|families|rooms?|beds?|vehicles?|incidents?|cases?|crimes?|accidents?|casualt(?:y|ies)|injur(?:y|ies)|deaths?|births?|students?|pupils?|teachers?|schools?|hospitals?|establishments?|employees?|workers?|tourists?|arrivals?|visitors?|passengers?|members?|voters?|seats?|patients?|doctors?|nurses?|animals?|trees?|buildings?|houses?|dwellings?|firms?|companies|enterprises?|offences?|complaints?|licen[cs]es?|registrations?|applications?|count)\b/i
const QUANTITY_UNIT_RE =
  /\b(?:tonnes?|tons?|kg|kilograms?|km|kilomet(?:re|er)s?|ha|hectares?|acres?|sq\.?\s?km|litres?|liters?|mw|gwh|kwh|mwh|teus?|ton-km|cubic)\b/i
const INDEX_RE = /\bindex\b|\bpoints?\b/i

function fixedDecimalsOf(value: number, cap: number): number {
  if (!Number.isFinite(value)) return 0
  for (let d = 0; d <= cap; d++) {
    const scaled = value * 10 ** d
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6 * Math.max(1, Math.abs(scaled))) return d
  }
  return cap
}

/** Max fraction digits actually present in a series, ignoring float noise. */
export function inferSourceDecimals(values: readonly number[], cap = 3): number {
  let d = 0
  for (const v of values) {
    if (!Number.isFinite(v)) continue
    d = Math.max(d, fixedDecimalsOf(v, cap))
    if (d === cap) break
  }
  return d
}

/**
 * Derive a MeasureSpec from a legacy unit string (and the dataset or metric
 * title, which often carries the only "rate" / "index" clue). Used whenever
 * the manifest does not provide `measure` / `metricMeasures` yet.
 */
export function measureFromUnit(rawUnit: string | null | undefined, label?: string | null): MeasureSpec {
  const unit = (rawUnit ?? '').trim()
  const displayable = isDisplayableUnit(unit)
  const scaleKind = displayable ? getUnitScaleKind(unit) : 'generic'
  const additive = isAdditiveMeasure(displayable ? unit : '', label ?? undefined)

  if (scaleKind === 'percent' || (!displayable && /\b(?:percent(?:age)?|share)\b|%/i.test(label ?? ''))) {
    return { kind: 'percent', unit: '%', scale: 1, additive: false, annualRollup: 'mean' }
  }

  const scale: MeasureSpec['scale'] = scaleKind === 'billion'
    ? 1e9
    : scaleKind === 'million'
      ? 1e6
      : scaleKind === 'thousand'
        ? 1e3
        : 1
  const { symbol, rest } = displayable ? detectCurrency(unit) : { symbol: null, rest: '' }
  const bareUnit = stripScaleTokens(rest)

  if (symbol === 'Rs' || symbol === 'US$') {
    return {
      kind: 'currency',
      unit: bareUnit,
      currency: symbol,
      scale,
      additive: additive && !bareUnit.startsWith('/'),
      annualRollup: 'sum',
    }
  }

  const unitText = symbol ? `${symbol}${bareUnit ? ` ${bareUnit}` : ''}` : bareUnit
  if (!additive) {
    const kind: MeasureKind = INDEX_RE.test(`${unit} ${label ?? ''}`) && !/\bper\b/i.test(unit) ? 'index' : 'rate'
    return { kind, unit: unitText, scale, additive: false, annualRollup: 'mean' }
  }
  if (COUNT_UNIT_RE.test(unitText) || (!unitText && COUNT_UNIT_RE.test(label ?? '') && !QUANTITY_UNIT_RE.test(label ?? ''))) {
    return { kind: 'count', unit: unitText, scale, additive: true, annualRollup: 'sum' }
  }
  return { kind: 'quantity', unit: unitText, scale, additive: true, annualRollup: 'sum' }
}

/**
 * The measure for a dataset + metric: the data layer's resolved spec when the
 * manifest carries one, otherwise derived from the legacy unit string.
 */
export function resolveMeasure(
  entry: Pick<DatasetManifestEntry, 'name' | 'unit' | 'metricUnits' | 'measure' | 'metricMeasures' | 'defaultMetric'> | null | undefined,
  metric?: string | null,
  fallbackUnit?: string | null,
): MeasureSpec {
  if (!entry) return measureFromUnit(fallbackUnit, metric)
  if (metric && entry.metricMeasures?.[metric]) return entry.metricMeasures[metric]
  const metricUnit = metric ? entry.metricUnits?.[metric] : undefined
  if (metricUnit !== undefined) return measureFromUnit(metricUnit, `${metric} ${entry.name}`)
  if (entry.measure) return entry.measure
  const label = metric && metric !== 'Value' ? `${metric} ${entry.name}` : entry.name
  return measureFromUnit(entry.unit ?? fallbackUnit, label)
}

function isCompactContext(context: FormatContext): boolean {
  return context === 'axis' || context === 'legend' || context === 'inline'
}

function attachesUnitByDefault(context: FormatContext): boolean {
  return context === 'headline' || context === 'inline' || context === 'tooltip'
}

/**
 * Fraction digits for full-precision contexts. Counts in base units never show
 * decimals (a mean of persons is rounded explicitly). Everything else uses the
 * source's published decimals, inferred from the series when the manifest does
 * not say, and widens only when the smallest value would otherwise read as 0.
 */
export function resolveDecimals(
  measure: MeasureSpec,
  options: Pick<FormatOptions, 'domain' | 'derived'> & { value?: number } = {},
): number {
  if (measure.kind === 'count' && measure.scale === 1) return 0
  const sample = options.domain && options.domain.length > 0
    ? options.domain
    : options.value !== undefined
      ? [options.value]
      : []
  let decimals = measure.sourceDecimals !== undefined
    ? Math.min(6, Math.max(0, measure.sourceDecimals))
    : sample.length > 0
      ? inferSourceDecimals(sample, 2)
      : measure.kind === 'percent'
        ? 1
        : 0
  let minAbs = Infinity
  for (const v of sample) {
    const a = Math.abs(v)
    if (Number.isFinite(a) && a > 0 && a < minAbs) minAbs = a
  }
  if (Number.isFinite(minAbs) && Math.round(minAbs * 10 ** decimals) === 0) {
    decimals = Math.min(6, Math.ceil(-Math.log10(minAbs) - 1e-9))
  }
  return decimals
}

function groupNumber(value: number, decimals: number, useGrouping: boolean, minDecimals = decimals): string {
  const text = Math.abs(value).toLocaleString(VALUE_LOCALE, {
    useGrouping,
    minimumFractionDigits: Math.min(minDecimals, decimals),
    maximumFractionDigits: decimals,
  })
  // Never render "-0": a negative that rounds away is zero.
  const isZero = Number(text.replace(/,/g, '')) === 0
  return value < 0 && !isZero ? `${MINUS}${text}` : text
}

function compactStepFor(abs: number): readonly [number, string] | null {
  return COMPACT_STEPS.find(([threshold]) => abs >= threshold) ?? null
}

/** Compact notation on base units: 91,950 → "92K", 2,309,810 → "2.3M". */
function formatCompact(base: number, measure: MeasureSpec, context: FormatContext, options: FormatOptions): string {
  const useGrouping = options.useGrouping !== false
  if (base === 0) return '0'
  const abs = Math.abs(base)

  if (context === 'axis') {
    // One suffix for the whole axis (0.5M, 1M, 1.5M), decimals from the step.
    let domainMax = abs
    for (const v of options.domain ?? []) domainMax = Math.max(domainMax, Math.abs(v * measure.scale))
    const step = compactStepFor(domainMax)
    const divisor = step?.[0] ?? 1
    const stepScaled = options.step ? Math.abs(options.step * measure.scale) / divisor : 0
    const decimals = stepScaled > 0 && stepScaled < 1
      ? Math.min(3, Math.ceil(-Math.log10(stepScaled) - 1e-9))
      : 0
    return `${groupNumber(base / divisor, decimals, useGrouping, 0)}${step?.[1] ?? ''}`
  }

  const step = compactStepFor(abs)
  if (!step) {
    // Below a thousand: the measure's own precision.
    const decimals = Math.min(2, resolveDecimals(measure, { domain: options.domain, value: base / measure.scale }))
    return groupNumber(base, decimals, useGrouping, context === 'legend' ? decimals : 0)
  }
  const scaled = base / step[0]
  const s = Math.abs(scaled)
  // Legend: two significant digits (92K, 1.2M). Inline: three (2.31M, 92K).
  const decimals = context === 'legend'
    ? (s >= 10 ? 0 : 1)
    : (s >= 100 ? 0 : s >= 10 ? 1 : 2)
  return `${groupNumber(scaled, decimals, useGrouping, 0)}${step[1]}`
}

/**
 * Display unit for a caption (column header, axis title, legend caption).
 * Compact contexts render base units, so the caption drops the scale word;
 * full-precision contexts keep stored values and name the scale.
 */
export function measureUnitLabel(measure: MeasureSpec, context: FormatContext = 'table'): string {
  const scaleWord = isCompactContext(context) ? '' : SCALE_WORD[measure.scale]
  if (measure.kind === 'percent') return '%'
  if (measure.kind === 'currency') {
    const head = [measure.currency ?? '', scaleWord].filter(Boolean).join(' ')
    if (!measure.unit) return head
    return measure.unit.startsWith('/') ? `${head}${measure.unit}` : `${head} ${measure.unit}`.trim()
  }
  if (!scaleWord) return measure.unit
  return measure.unit ? `${measure.unit} (${scaleWord})` : scaleWord
}

export interface FormattedValueParts {
  /** Leading currency symbol, when the unit is attached. */
  prefix: string
  /** The number itself, including any K/M/B suffix and sign. */
  number: string
  /** Trailing unit ('%', 'persons', 'Mn', 'pp'), when attached. */
  unit: string
  /** Assembled display string. */
  text: string
}

function assembleParts(prefix: string, number: string, unit: string): string {
  const head = prefix ? `${prefix}${NBSP}${number}` : number
  if (!unit) return head
  if (unit === '%' || unit.startsWith('/')) return `${head}${unit}`
  return `${head}${NBSP}${unit}`
}

/**
 * Format a value into parts so a headline can style the unit apart from the
 * number. `value` is in stored units (as published, before `scale`).
 */
export function formatValueParts(
  value: number | null | undefined,
  measure: MeasureSpec,
  context: FormatContext,
  options: FormatOptions = {},
): FormattedValueParts {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { prefix: '', number: '—', unit: '', text: '—' }
  }
  const useGrouping = options.useGrouping !== false
  const withUnit = options.withUnit ?? attachesUnitByDefault(context)

  if (context === 'delta') {
    const isPercent = measure.kind === 'percent'
    const decimals = isPercent
      ? Math.max(1, resolveDecimals(measure, { domain: options.domain, value }))
      : resolveDecimals(measure, { domain: options.domain, value, derived: true })
    const body = groupNumber(value, decimals, useGrouping)
    const zero = /^0(?:\.0+)?$/.test(body)
    const signed = zero ? body : value > 0 ? `+${body}` : body
    const unit = isPercent ? 'pp' : withUnit ? measureUnitLabel(measure, 'table') : ''
    return { prefix: '', number: signed, unit, text: unit ? `${signed}${NBSP}${unit}` : signed }
  }

  let number: string
  let unit = ''
  let prefix = ''
  if (isCompactContext(context)) {
    number = formatCompact(value * measure.scale, measure, context, options)
    if (withUnit) {
      if (measure.kind === 'currency') {
        prefix = measure.currency ?? ''
        unit = measure.unit
      } else {
        unit = measure.kind === 'percent' ? '%' : measure.unit
      }
    }
  } else {
    const decimals = resolveDecimals(measure, { domain: options.domain, value, derived: options.derived })
    number = groupNumber(value, decimals, useGrouping)
    if (withUnit) {
      if (measure.kind === 'currency') {
        prefix = measure.currency ?? ''
        const scaleWord = SCALE_WORD[measure.scale]
        unit = measure.unit.startsWith('/')
          ? `${scaleWord}${measure.unit}`
          : [scaleWord, measure.unit].filter(Boolean).join(' ')
      } else {
        unit = measureUnitLabel(measure, context)
      }
    }
  }
  return { prefix, number, unit, text: assembleParts(prefix, number, unit) }
}

/** The one formatter every view uses. `value` is in stored units. */
export function formatValue(
  value: number | null | undefined,
  measure: MeasureSpec,
  context: FormatContext,
  options: FormatOptions = {},
): string {
  return formatValueParts(value, measure, context, options).text
}

/** A share of a whole (0–1) as a percent: 0.114 → "11.4%". */
export function formatShare(fraction: number | null | undefined, decimals = 1): string {
  if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) return '—'
  const pct = fraction * 100
  const d = Math.abs(pct) > 0 && Math.abs(pct) < 0.1 ? 2 : decimals
  return `${groupNumber(pct, d, true)}%`
}

/** Relative change as a signed percent: 0.026 → "+2.6%". */
export function formatRelativeChange(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '—'
  const pct = ratio * 100
  const body = groupNumber(pct, Math.abs(pct) >= 100 ? 0 : 1, true)
  return `${pct > 0 && !/^0(?:\.0)?$/.test(body) ? '+' : ''}${body}%`
}

/** 1 → "1st", 22 → "22nd", 13 → "13th". */
export function ordinal(n: number): string {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  const suffix = n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'
  return `${n}${suffix}`
}

/** "3rd of 25". */
export function formatRank(rank: number, total: number): string {
  return `${ordinal(rank)} of ${total}`
}

/** A plain count of things the app itself lists (datasets, rows): "1,234". */
export function formatCount(n: number): string {
  return groupNumber(n, 0, true)
}

function niceNumber(x: number): number {
  const exp = Math.floor(Math.log10(x))
  const f = x / 10 ** exp
  const nf = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10
  return nf * 10 ** exp
}

/**
 * Round-number axis ticks covering [min, max]: (0, 2.31M) → 0, 0.5M … 2.5M.
 * Pass `includeZero` for additive measures so heights stay honest.
 */
export function niceTicks(min: number, max: number, count = 5, includeZero = false): { ticks: number[]; step: number } {
  let lo = Number.isFinite(min) ? min : 0
  let hi = Number.isFinite(max) ? max : 1
  if (includeZero) {
    lo = Math.min(0, lo)
    hi = Math.max(0, hi)
  }
  if (lo === hi) {
    const pad = lo === 0 ? 1 : Math.abs(lo) * 0.1
    lo -= pad
    hi += pad
  }
  const step = niceNumber((hi - lo) / Math.max(1, count - 1))
  const start = Math.floor(lo / step) * step
  const end = Math.ceil(hi / step) * step
  const ticks: number[] = []
  for (let v = start; v <= end + step * 1e-6; v += step) {
    ticks.push(Number(v.toPrecision(12)))
  }
  return { ticks, step }
}
