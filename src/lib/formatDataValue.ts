/**
 * One number system for every view: every figure resolves through `formatValue`
 * with a `MeasureSpec` (what it measures) and a `FormatContext` (where it is
 * shown). Precision comes from the measure kind, the source's published decimals
 * and the series on screen, so one value never renders several ways.
 *
 * The data layer infers the MeasureSpec when it builds the catalog
 * (`inferMeasure`, src/lib/measure.ts) and views look it up (`resolveMeasure`);
 * the unit-string parser below is only the fallback `measureFromUnit` uses
 * for entries without one.
 */

import { range } from 'd3-array'
import type { DatasetManifestEntry, MeasureKind, MeasureOverrides, MeasureSpec } from '@/types'

/** Shown for a missing or uncomputable value. */
export const MISSING_VALUE = '–'

/** Lowercase tokens that mean "no real unit"; never appended to numbers. */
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

/** Stable locale so map/sidebar numbers match across browsers and CI. */
const VALUE_LOCALE = 'en-US'
const NBSP = '\u00a0'

/** Whether `unit` should be shown beside values; placeholders like "value", "None" or empty are rejected. */
function isDisplayableUnit(unit: string | null | undefined): boolean {
  if (unit == null) return false
  const t = unit.trim()
  if (t.length === 0) return false
  return !NON_DISPLAY_UNITS.has(t.toLowerCase())
}

/** Rates, shares, ratios, indices, per-capita, temperatures — summing across regions is meaningless. */
const NON_ADDITIVE_RE = /%|percent|\bper\b|\brate\b|\bratio\b|\bindex\b|\baverage\b|\bmean\b|\bpp\b|°/i

/**
 * Whether summing this unit across regions is meaningful. Counts and currency
 * are; percentages, rates, ratios, indices and per-capita figures are not
 * (district percentages would sum to 340%), so callers lead with an average.
 * Unitless values default to additive.
 */
function isAdditiveUnit(unit: string | null | undefined): boolean {
  if (!isDisplayableUnit(unit)) return true
  return !NON_ADDITIVE_RE.test(unit!.trim())
}

/** Prefer explicit units, but handle sources that omit a scale yet carry a rate/index clue in the title. */
export function isAdditiveMeasure(unit: string | null | undefined, measureLabel?: string): boolean {
  if (!isAdditiveUnit(unit)) return false
  return !/\b(rate|ratio|index|share|percentage|percent|per capita|average|mean)\b|%/i.test(measureLabel ?? '')
}

type UnitScaleKind = 'percent' | 'thousand' | 'million' | 'billion' | 'generic'

/** Single-pass magnitude-suffix detection, one match per kind. `\bmn\.?\b` already covers "Mn", "Rs. Mn", "LKR Mn", "5 Mn". */
const BILLION_RE = /\b(?:bn|billions?)\.?\b/i
const MILLION_RE = /\b(?:mn|millions?)\.?\b/i
const THOUSAND_RE = /(?:['’`]\s*0{3}|\bthousand(?:s)?\.?\b)/i
const SCALE_TOKEN_RE = /(?:\b(?:bn|billions?|mn|millions?|thousand(?:s)?)\.?\b|['’`]\s*0{3})/gi

function getUnitScaleKind(unit: string): UnitScaleKind {
  const t = unit.trim()
  const lower = t.toLowerCase()

  if (lower === '%' || lower === 'percent' || lower === 'percentage') return 'percent'
  if (BILLION_RE.test(t)) return 'billion'
  if (MILLION_RE.test(t)) return 'million'
  if (THOUSAND_RE.test(t)) return 'thousand'
  return 'generic'
}

/** Currency tokens rendered as a leading symbol (Rs 5.8B), never a trailing label. */
const CURRENCY_TOKEN_RE = /\b(?:rs|lkr|usd|eur|gbp)\b\.?|US\$|[$£€]/i

/** Split a unit into currency symbol and remaining label: "Rs./month" → { Rs, "/month" }, "rooms" → { null, "rooms" }. */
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

/** Strip magnitude tokens and tidy parens once a scale is folded into K/M/B. */
function stripScaleTokens(label: string): string {
  return label
    .replace(SCALE_TOKEN_RE, '')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[.,]+$/g, '')
    .trim()
}

/* MeasureSpec number system */

/**
 * Where a number is shown; each context has one rendering rule:
 * - `headline`: one focal value. Full precision, grouped; `formatValueParts` styles the unit apart.
 * - `inline`:   inside a sentence or chip. Compact, 3 significant digits, unit attached ("2.31M persons").
 * - `tooltip`:  hover readout. Full precision with the unit.
 * - `axis`:     chart tick. Compact, decimals from the tick step, no unit.
 * - `legend`:   colour-scale stop. Compact, 2 significant digits, no unit.
 * - `table`:    cell in a column. Full precision, grouped, same decimals every row, no unit.
 * - `delta`:    signed change; percent measures change in percentage points.
 */
export type FormatContext = 'headline' | 'inline' | 'tooltip' | 'axis' | 'legend' | 'table' | 'delta'

export interface FormatOptions {
  /** Every value of the series on screen; precision is resolved once so a column, legend or axis shares decimals. */
  domain?: readonly number[]
  /** App-derived value (mean, median, difference) rather than a published one. */
  derived?: boolean
  /** Force the unit on or off (default: on for headline/inline/tooltip). */
  withUnit?: boolean
  /** Tick spacing for `axis`, so 0.5M / 1M / 1.5M share a decimal. */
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

/** Derive a MeasureSpec from a legacy unit string and the title (often the only "rate"/"index" clue), when the manifest has no `measure`/`metricMeasures`. */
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
 * The spec a dataset + metric is formatted with: a lookup of the manifest's
 * `metricMeasures` / `measure`, which every catalog builder sets. `learned` is
 * the dataset's entry in the store's `measureOverrides` (precision read from
 * loaded tables); it only widens `measure`. Hand-built entries without a spec
 * (tests, scripts) fall back to `measureFromUnit` on the legacy unit.
 */
export function resolveMeasure(
  entry: Pick<DatasetManifestEntry, 'name' | 'unit' | 'metricUnits' | 'measure' | 'metricMeasures' | 'defaultMetric'> | null | undefined,
  metric?: string | null,
  learned?: MeasureOverrides[string],
): MeasureSpec {
  if (!entry) return measureFromUnit(undefined, metric)
  if (metric && entry.metricMeasures?.[metric]) return entry.metricMeasures[metric]
  const metricUnit = metric ? entry.metricUnits?.[metric] : undefined
  if (metricUnit !== undefined) return measureFromUnit(metricUnit, `${metric} ${entry.name}`)
  if (entry.measure) return withLearnedPrecision(entry.measure, learned)
  const label = metric && metric !== 'Value' ? `${metric} ${entry.name}` : entry.name
  return measureFromUnit(entry.unit, label)
}

function withLearnedPrecision(measure: MeasureSpec, learned: MeasureOverrides[string] | undefined): MeasureSpec {
  if (!learned) return measure
  if (measure.sourceDecimals !== undefined && measure.sourceDecimals >= learned.sourceDecimals) return measure
  return { ...measure, sourceDecimals: learned.sourceDecimals }
}

function isCompactContext(context: FormatContext): boolean {
  return context === 'axis' || context === 'legend' || context === 'inline'
}

function attachesUnitByDefault(context: FormatContext): boolean {
  return context === 'headline' || context === 'inline' || context === 'tooltip'
}

/**
 * Fraction digits for full-precision contexts. Counts never show decimals (a
 * mean of persons is rounded explicitly). Otherwise the source's published
 * decimals (inferred from the series if the manifest is silent), widened only
 * when the smallest value would read as 0.
 */
function resolveDecimals(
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
    return groupNumber(base, decimals, useGrouping)
  }
  const scaled = base / step[0]
  const s = Math.abs(scaled)
  // Legend: two significant digits (92K, 1.2M). Inline: three (2.31M, 92K).
  const decimals = context === 'legend'
    ? (s >= 10 ? 0 : 1)
    : (s >= 100 ? 0 : s >= 10 ? 1 : 2)
  // 999,700 rounds to 1,000K: once rounding reaches the next unit, use it (1M).
  const next = Math.round(s) >= 1000 ? compactStepFor(abs * 1000) : null
  if (next && next[0] > step[0]) return `${groupNumber(base / next[0], context === 'legend' ? 1 : 2, useGrouping, 0)}${next[1]}`
  return `${groupNumber(scaled, decimals, useGrouping, 0)}${step[1]}`
}

/** Unit for a caption (column header, axis title, legend). Compact contexts render base units, so the scale word is dropped; full-precision ones name it. */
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

/** Format into parts so a headline can style the unit apart. `value` is in stored units (before `scale`). */
export function formatValueParts(
  value: number | null | undefined,
  measure: MeasureSpec,
  context: FormatContext,
  options: FormatOptions = {},
): FormattedValueParts {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { prefix: '', number: MISSING_VALUE, unit: '', text: MISSING_VALUE }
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
  if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) return MISSING_VALUE
  const pct = fraction * 100
  const d = Math.abs(pct) > 0 && Math.abs(pct) < 0.1 ? 2 : decimals
  return `${groupNumber(pct, d, true)}%`
}

/** Relative change as a signed percent: 0.02197 → "+2.20%". Two decimals below 100%, as DCS publishes its own Change %, so computed and published changes render alike. */
export function formatRelativeChange(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return MISSING_VALUE
  const pct = ratio * 100
  const body = groupNumber(pct, Math.abs(pct) >= 100 ? 0 : 2, true)
  return `${pct > 0 && !/^0(?:\.0+)?$/.test(body) ? '+' : ''}${body}%`
}

/** "#3 of 25": position in a ranking, where #1 is the highest value. */
export function formatRank(rank: number, total: number): string {
  return `#${rank} of ${total}`
}

/** A plain count of things the app itself lists (datasets, rows): "1,234". */
export function formatCount(n: number): string {
  return groupNumber(n, 0, true)
}

/** A 1-2-5 step at or just under the raw one. It rounds down sooner than d3's `tickStep` (1.5, 3, 7 against 1.41, 3.16, 7.07), which keeps axes at six or seven ticks, not four. */
function niceStep(raw: number): number {
  const exp = Math.floor(Math.log10(raw))
  const f = raw / 10 ** exp
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * 10 ** exp
}

/**
 * Round-number axis ticks covering [min, max]: (0, 2.31M) → 0, 0.5M … 2.5M.
 * Pass `includeZero` for additive measures so heights stay honest. `count`
 * is the number of ticks wanted; the ends extend to the step.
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
  const step = niceStep((hi - lo) / Math.max(1, count - 1))
  const start = Math.floor(lo / step) * step
  const end = Math.ceil(hi / step) * step
  return { ticks: range(start, end + step / 2, step).map((v) => Number(v.toPrecision(12))), step }
}
