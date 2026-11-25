/**
 * The "displayed value" model: what the map, legend, tooltips, rankings and
 * inspector show for a dataset, given the curated / rule-table map decision
 * (normalize.ts) and the reader's "Show as" choice.
 *
 * Pure: the hook in `src/hooks/useDisplayedValues.ts` memoises these per
 * dataset + option, so a playback frame never recomputes a series or breaks.
 */
import type { MapData, MeasureSpec } from '@/types'
import {
  derivedMeasure,
  mapRowRegion,
  normalizeMapRows,
  normalizeSeries,
  optionAvailable,
  resolveMapDecision,
  type DecisionEntry,
  type DenominatorInfo,
  type MapDecisions,
  type DisplayMode,
  type MapDecisionResult,
  type NormalizationOption,
  type NormalizationOptionId,
  type NormalizedMapRow,
  type NormalizedSeries,
  type RegionLevel,
} from './normalize'
import { classCounts, classify, classifySeries, valuesByYear, type Classification } from './classify'
import { formatValue, inferSourceDecimals } from './formatDataValue'
import { buildMapDataInterpolated } from './mapInterpolation'

// ---------------------------------------------------------------------------
// Value mode ("Show as")
// ---------------------------------------------------------------------------

/** 'auto' follows the decision; 'total' is proportional symbols; an option id picks that rate. */
export type ValueMode = 'auto' | 'total' | NormalizationOptionId

export const NORMALIZATION_OPTION_IDS: readonly NormalizationOptionId[] = [
  'per-capita',
  'per-1000',
  'per-10k',
  'per-100k',
  'pct-population',
  'per-km2',
  'per-100km2',
  'pct-area',
]

/** A URL / persisted value as a ValueMode, or undefined when it is not one. */
export function parseValueMode(raw: string | null | undefined): ValueMode | undefined {
  const v = raw?.trim()
  if (!v) return undefined
  if (v === 'auto' || v === 'total') return v
  return (NORMALIZATION_OPTION_IDS as readonly string[]).includes(v) ? (v as NormalizationOptionId) : undefined
}

/** Options of a decision that have denominators at this level for these years. */
export function availableOptions(
  decision: Pick<MapDecisionResult, 'options'>,
  level: RegionLevel | null,
  years?: readonly number[],
): NormalizationOption[] {
  if (!level) return []
  return decision.options.filter((o) => optionAvailable(o, level, years))
}

export interface ResolvedDisplay {
  display: DisplayMode
  /** The rate on screen; null for a rate choropleth and for symbols. */
  option: NormalizationOption | null
  /** What 'auto' resolves to (the recommendation), for the "Show as" control. */
  recommended: NormalizationOption | null
}

/**
 * Resolve the reader's choice against the decision. A dataset that is already
 * a rate has nothing to choose. 'total' always draws symbols (raw additive
 * totals never fill polygons, R1.1). An option id selects that rate when its
 * denominators exist at this level; otherwise the choice falls back to auto.
 */
export function resolveDisplay(
  decision: Pick<MapDecisionResult, 'display' | 'option' | 'options'>,
  valueMode: ValueMode,
  level: RegionLevel | null,
  years?: readonly number[],
): ResolvedDisplay {
  const recommended = decision.display === 'normalized-choropleth' ? decision.option : null
  if (decision.display === 'choropleth') return { display: 'choropleth', option: null, recommended: null }
  if (valueMode === 'total') return { display: 'symbols', option: null, recommended }
  if (valueMode !== 'auto') {
    const picked = availableOptions(decision, level, years).find((o) => o.id === valueMode)
    if (picked) return { display: 'normalized-choropleth', option: picked, recommended }
  }
  return recommended
    ? { display: 'normalized-choropleth', option: recommended, recommended }
    : { display: 'symbols', option: null, recommended: null }
}

export interface ShowAsChoice {
  /** An option id, or 'total'. */
  id: NormalizationOptionId | 'total'
  /** Sentence-case control label: "Per 10,000 residents", "Total". */
  label: string
}

/** Capitalise the first letter: "per 10,000 residents" → "Per 10,000 residents". */
export function sentenceCase(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text
}

/**
 * The "Show as" menu: every available rate (recommended first) and Total.
 * Empty when there is nothing to choose: already a rate, or a total with no
 * valid denominator (symbols only).
 */
export function showAsChoices(
  decision: Pick<MapDecisionResult, 'display' | 'options'> & { option?: NormalizationOption | null },
  level: RegionLevel | null,
  years?: readonly number[],
): ShowAsChoice[] {
  if (decision.display === 'choropleth') return []
  const rates = availableOptions(decision, level, years)
  if (rates.length === 0) return []
  const rec = decision.option?.id
  const ordered = rec ? [...rates.filter((o) => o.id === rec), ...rates.filter((o) => o.id !== rec)] : rates
  return [...ordered.map((o) => ({ id: o.id, label: sentenceCase(o.label) })), { id: 'total' as const, label: 'Total' }]
}

/** The ValueMode a "Show as" click should store: 'auto' when it picks the recommendation. */
export function valueModeForChoice(choice: ShowAsChoice['id'], recommended: NormalizationOption | null): ValueMode {
  if (recommended && choice === recommended.id) return 'auto'
  if (!recommended && choice === 'total') return 'auto'
  return choice
}

/** Strip internal rule references ("(R1.3)") from a decision reason for display. */
export function plainReason(reason: string): string {
  return reason.replace(/\s*\((?:R\d[^)]*|beyond guide)\)/g, '').replace(/\s+([.,;:])/g, '$1').trim()
}

/** One helper line under "Show as" in plain words. */
export function showAsHelp(resolved: ResolvedDisplay, reason: string): string {
  const why = plainReason(reason)
  if (resolved.display === 'symbols' && !resolved.recommended) return why
  if (resolved.display === 'symbols') {
    return 'Circles sized by each region’s total. Totals are not shaded, because larger regions would always look darker.'
  }
  if (resolved.option && resolved.recommended && resolved.option.id !== resolved.recommended.id) {
    return `Shaded ${resolved.option.label}. The recommended view is ${resolved.recommended.label}.`
  }
  return why
}

// ---------------------------------------------------------------------------
// Titles and captions
// ---------------------------------------------------------------------------

/**
 * What the map shows, for headers: "Accommodation rooms per 10,000 residents",
 * "Tourist arrivals per 1,000 residents", "Land under paddy, % of land area".
 */
export function displayTitle(name: string, option: NormalizationOption | null): string {
  if (!option) return name
  let label = option.label
  if (option.noun) {
    const stem = option.noun.replace(/s$/, '').toLowerCase()
    if (name.toLowerCase().includes(stem)) label = label.slice(option.noun.length).trim()
  }
  return /^per\b/.test(label) ? `${name} ${label}` : `${name}, ${label}`
}

/** The suffix shown beside a dataset title: "per 10,000 residents". */
export function shownAsSuffix(option: NormalizationOption | null): string | null {
  return option ? option.label : null
}

const POPULATION_MEASURE: MeasureSpec = { kind: 'count', unit: 'residents', scale: 1, additive: true }
const AREA_MEASURE: MeasureSpec = { kind: 'quantity', unit: 'km² of land', scale: 1, additive: true, sourceDecimals: 0 }

/** "2.32M residents, 2012 census" / "676 km² of land", for tooltips (R9.1). */
export function denominatorText(info: DenominatorInfo): string {
  if (info.kind === 'land-area') return formatValue(info.value, AREA_MEASURE, 'tooltip')
  const people = formatValue(info.value, POPULATION_MEASURE, 'inline')
  if (info.basis === 'interpolated' && info.bracket) return `${people}, interpolated ${info.bracket[0]}–${info.bracket[1]}`
  if (info.basis === 'census') return `${people}, ${info.year} census`
  if (info.basis === 'estimate') return `${people}, ${info.year} estimate`
  return `${people}, nearest figure (${info.year})`
}

/**
 * One quiet legend caption naming the denominator basis for the regions on
 * screen: "Population: 2012 census", "Population interpolated 2012–2024",
 * "Land area: official".
 */
export function denominatorCaption(option: NormalizationOption | null, infos: readonly (DenominatorInfo | null)[]): string | null {
  if (!option) return null
  const list = infos.filter((d): d is DenominatorInfo => d !== null)
  if (option.denominator === 'land-area') {
    return list.length > 0 && list.every((d) => d.basis === 'geodesic') ? 'Land area: computed from boundaries' : 'Land area: official'
  }
  if (list.length === 0) return null
  const nearest = list.find((d) => d.basis === 'nearest')
  if (nearest) return `Population: nearest figure (${nearest.year})`
  const brackets = list.filter((d) => d.basis === 'interpolated' && d.bracket).map((d) => d.bracket!)
  if (brackets.length > 0) {
    const lo = Math.min(...brackets.map((b) => b[0]))
    const hi = Math.max(...brackets.map((b) => b[1]))
    return `Population interpolated ${lo}–${hi}`
  }
  const year = list[0].year
  const kind = list.some((d) => d.basis === 'estimate') ? 'estimate' : 'census'
  return `Population: ${year} ${kind}`
}

// ---------------------------------------------------------------------------
// Displayed values
// ---------------------------------------------------------------------------

export interface DisplayedRow extends NormalizedMapRow {
  /** The canonical region the value belongs to (the province for provincial data). */
  region: string
}

const IDENTITY_SERIES = new WeakMap<object, NormalizedSeries>()

/** The series as displayed: normalised for a rate, the raw series otherwise. */
export function displayedSeries(
  seriesData: Record<string, Record<number, number>>,
  level: RegionLevel,
  option: NormalizationOption | null,
  measure: MeasureSpec,
): NormalizedSeries {
  if (option) return normalizeSeries(seriesData, level, option.id, measure)
  let cached = IDENTITY_SERIES.get(seriesData)
  if (!cached) {
    cached = { values: seriesData, denominators: {}, noData: [] }
    IDENTITY_SERIES.set(seriesData, cached)
  }
  return cached
}

/** Rows for one year (or a playback frame) as displayed, with the raw value and denominator kept. */
export function displayedRows(
  rawRows: readonly MapData[],
  level: RegionLevel,
  year: number,
  option: NormalizationOption | null,
  measure: MeasureSpec,
): { rows: DisplayedRow[]; missingDenominator: string[] } {
  if (!option) {
    const rows: DisplayedRow[] = []
    for (const row of rawRows) {
      const region = mapRowRegion(row, level) ?? row.name
      rows.push({ ...row, rawValue: row.value, denominator: null, region })
    }
    return { rows, missingDenominator: [] }
  }
  const { rows, noData } = normalizeMapRows(rawRows, level, year, option.id, measure)
  return {
    rows: rows.map((r) => ({ ...r, region: mapRowRegion(r, level) ?? r.name })),
    missingDenominator: noData,
  }
}

/**
 * Rows for an interpolated playback frame, interpolated between the displayed
 * values of y0 and y1 (never a raw value divided by a mid-year denominator).
 */
export function displayedFrameRows(
  series: NormalizedSeries,
  rawRows: readonly MapData[],
  level: RegionLevel,
  frame: { y0: number; y1: number; t: number },
): DisplayedRow[] {
  const raw = new Map(rawRows.map((r) => [r.name.toLowerCase(), r.value]))
  return buildMapDataInterpolated(series.values, frame.y0, frame.y1, frame.t, level).map((r) => {
    const region = mapRowRegion(r, level) ?? r.name
    const dens = series.denominators[r.originalName ?? r.name]
    const denominator = dens?.[frame.t < 0.5 ? frame.y0 : frame.y1] ?? dens?.[frame.y0] ?? null
    return { ...r, rawValue: raw.get(r.name.toLowerCase()) ?? r.value, denominator, region }
  })
}

/** One value per region (province datasets arrive expanded onto districts). */
export function uniqueRegionValues(rows: readonly Pick<DisplayedRow, 'region' | 'value'>[]): number[] {
  const seen = new Map<string, number>()
  for (const r of rows) {
    const key = r.region.toLowerCase()
    if (!seen.has(key) && Number.isFinite(r.value)) seen.set(key, r.value)
  }
  return Array.from(seen.values())
}

/** Every finite value in a series (all regions, all years). */
export function seriesValues(series: Record<string, Record<number, number>>): number[] {
  const out: number[] = []
  for (const byYear of Object.values(series)) {
    for (const v of Object.values(byYear)) if (Number.isFinite(v)) out.push(v)
  }
  return out
}

/** The displayed MeasureSpec: the derived rate for a normalised view (decimals sized from all values). */
export function displayedMeasure(raw: MeasureSpec, option: NormalizationOption | null, sample: readonly number[]): MeasureSpec {
  return option ? derivedMeasure(raw, option, sample) : raw
}

/**
 * One classification per dataset + metric + level + normalisation (R5): over
 * every year of the displayed series when there is one, else over this
 * year's region values. Province data classes on the 9 province values.
 */
export function classifyDisplayed(input: {
  series: Record<string, Record<number, number>> | null
  currentValues: readonly number[]
  level: RegionLevel
  measure: MeasureSpec
  midpoint?: number
}): Classification | null {
  const { series, currentValues, level, measure, midpoint } = input
  const hasSeries = series !== null && Object.keys(series).length > 0
  const pooled = hasSeries ? seriesValues(series!) : [...currentValues]
  if (pooled.length === 0) return null
  const sourceDecimals = measure.sourceDecimals ?? inferSourceDecimals(pooled, 3)
  const opts = { level, sourceDecimals, ...(midpoint !== undefined ? { midpoint } : {}) }
  return hasSeries ? classifySeries(valuesByYear(series!), opts) : classify(currentValues, opts)
}

/** Largest value over all years (symbols keep one size scale through playback, R8.3). */
export function symbolMaxValue(series: Record<string, Record<number, number>> | null, currentValues: readonly number[]): number {
  let max = 0
  const values = series && Object.keys(series).length > 0 ? seriesValues(series) : currentValues
  for (const v of values) if (v > max) max = v
  return max
}

/**
 * Largest circle radius (px) at a zoom. Grows with the square root of the map
 * scale so Colombo and Gampaha stay within about their own districts at the
 * default framing (R8.4) but circles do not shrink to dots when zoomed out.
 */
export function symbolRMax(zoom: number, base = 22): number {
  const z = Number.isFinite(zoom) ? zoom : 8
  return Math.max(10, Math.min(64, base * 2 ** ((z - 8) / 2)))
}

// ---------------------------------------------------------------------------
// The model (series-level part memoised; frame part per year / frame)
// ---------------------------------------------------------------------------

export interface DisplayBaseInput {
  entry: DecisionEntry | null
  metric: string | null
  level: 'district' | 'province' | 'national' | null
  /** The active measure (useActiveMeasure: re-resolved once the payload lands). */
  rawMeasure: MeasureSpec
  valueMode: ValueMode
  seriesData: Record<string, Record<number, number>>
  /** Rows on screen and their year; only used when there is no series (single-year datasets). */
  data: readonly MapData[] | null
  year: number
  decisions?: MapDecisions | null
}

/** Everything that depends on the dataset + choice, not on the year or frame. */
export interface DisplayBase {
  level: RegionLevel | null
  decision: MapDecisionResult | null
  resolved: ResolvedDisplay
  display: DisplayMode
  option: NormalizationOption | null
  rawMeasure: MeasureSpec
  /** The MeasureSpec of what is displayed (derived for a rate). */
  measure: MeasureSpec
  /** The displayed series (all years); raw for a rate choropleth and for symbols. */
  series: NormalizedSeries
  /** Breaks over every year of the displayed series; null for symbols. */
  classification: Classification | null
  /** Largest raw value over all years (symbol size scale; totals overlay). */
  rawMax: number
  /** Totals can be drawn as circles (additive raw values). */
  additiveRaw: boolean
  choices: ShowAsChoice[]
  midpoint?: number
  note?: string
}

const EMPTY_SERIES: Record<string, Record<number, number>> = {}

export function buildDisplayBase(input: DisplayBaseInput): DisplayBase {
  const { entry, metric, rawMeasure, valueMode, data, decisions } = input
  const level: RegionLevel | null = input.level === 'district' || input.level === 'province' ? input.level : null
  const decision = entry ? resolveMapDecision(entry, metric, level, decisions) : null
  const years = entry?.years
  const resolved = decision
    ? resolveDisplay(decision, valueMode, level, years)
    : { display: 'choropleth' as const, option: null, recommended: null }
  const option = level ? resolved.option : null
  const hasSeries = Object.keys(input.seriesData).length > 0
  const seriesData = hasSeries ? input.seriesData : EMPTY_SERIES
  const series = level ? displayedSeries(seriesData, level, option, rawMeasure) : { values: EMPTY_SERIES, denominators: {}, noData: [] }

  const currentRaw = level && data ? displayedRows(data, level, 0, null, rawMeasure).rows : []
  const currentDisplayed = level && data && !hasSeries ? displayedRows(data, level, input.year, option, rawMeasure).rows : []
  const sample = hasSeries ? seriesValues(series.values) : currentDisplayed.map((r) => r.value)
  const measure = displayedMeasure(rawMeasure, option, sample)
  // A declared midpoint describes the recommended view (or the rate as published).
  const midpoint = decision?.midpoint !== undefined && (option?.id ?? null) === (decision.option?.id ?? null) ? decision.midpoint : undefined
  const classification = level && resolved.display !== 'symbols'
    ? classifyDisplayed({
      series: hasSeries ? series.values : null,
      currentValues: uniqueRegionValues(option ? currentDisplayed : currentRaw),
      level,
      measure,
      ...(midpoint !== undefined ? { midpoint } : {}),
    })
    : null
  const rawMax = symbolMaxValue(hasSeries ? seriesData : null, uniqueRegionValues(currentRaw))
  return {
    level,
    decision,
    resolved,
    display: resolved.display,
    option,
    rawMeasure,
    measure,
    series,
    classification,
    rawMax,
    additiveRaw: rawMeasure.additive,
    choices: decision ? showAsChoices(decision, level, years) : [],
    ...(midpoint !== undefined ? { midpoint } : {}),
    ...(decision?.note ? { note: decision.note } : {}),
  }
}

export interface DisplayFrame {
  /** Displayed rows for the year / frame on screen (province data: expanded onto districts). */
  rows: DisplayedRow[]
  /** Lowercased map row name → row, for polygon lookups. */
  byName: Map<string, DisplayedRow>
  /** Regions with a raw value but no denominator this year. */
  missingDenominator: Set<string>
  /** Regions in each class this year (one per region), lowest class first. */
  classCounts: number[]
  /** Regions of the level without a displayed value this year. */
  noDataCount: number
  denominatorCaption: string | null
}

export function buildDisplayFrame(
  base: DisplayBase,
  data: readonly MapData[] | null,
  year: number,
  frame: { y0: number; y1: number; t: number } | null,
  expectedCount: number,
): DisplayFrame {
  const { level, option, rawMeasure } = base
  let rows: DisplayedRow[] = []
  let missing: string[] = []
  if (level && data) {
    if (frame && option && Object.keys(base.series.values).length > 0) {
      rows = displayedFrameRows(base.series, data, level, frame)
    } else {
      const out = displayedRows(data, level, frame ? frame.y0 : year, option, rawMeasure)
      rows = out.rows
      missing = out.missingDenominator
    }
  }
  const values = uniqueRegionValues(rows)
  const counts = base.classification ? classCounts(values, base.classification) : []
  return {
    rows,
    byName: new Map(rows.map((r) => [r.name.toLowerCase(), r])),
    missingDenominator: new Set(missing.map((m) => m.toLowerCase())),
    classCounts: counts,
    noDataCount: Math.max(0, expectedCount - values.length),
    denominatorCaption: denominatorCaption(option, rows.map((r) => r.denominator)),
  }
}

/**
 * Legend number formatter (R4.1–R4.3): interior breaks, being multiples of
 * the nice step, show only the step's decimals ("10 – < 20", not "10.0 –
 * < 20.0"); the ends are the true min / max at the measure's precision.
 */
export function legendFormatter(
  c: Pick<Classification, 'breaks' | 'step'>,
  measure: MeasureSpec,
  domain?: readonly number[],
): (value: number) => string {
  const breaks = new Set(c.breaks)
  const stepDecimals = c.step !== undefined ? Math.max(0, Math.ceil(-Math.log10(c.step) - 1e-9)) : undefined
  const breakMeasure = stepDecimals !== undefined
    ? { ...measure, sourceDecimals: Math.min(measure.sourceDecimals ?? stepDecimals, stepDecimals) }
    : measure
  return (value) => (breaks.has(value)
    ? formatValue(value, breakMeasure, 'legend')
    : formatValue(value, measure, 'legend', { domain }))
}

/** Tooltip copy for a region with no displayed value (R7.3). */
export function noDataText(year: number, missing: 'value' | 'population' | 'land-area'): string {
  if (missing === 'population') return `No population estimate for ${year}`
  if (missing === 'land-area') return 'No land area on record'
  return `No data for ${year}`
}
