/**
 * Internal suitability ranking: how well a catalog entry suits a choropleth
 * map, a table, or a time-series plot, judged purely from manifest metadata
 * (no data fetch). Deterministic and pure: the only clock is the entry's own
 * `fetchedAt` (or an explicit `asOfYear`), never `Date.now()`.
 *
 * Every score is a weighted sum of factors with scores in [0, 1]; the factors
 * are returned so a ranking can be explained. Factor ids are prefixed with the
 * axis they feed: `map.*`, `table.*`, `plot.*`.
 *
 * Weights (each axis sums to 100, so a score reads as "points out of 100"):
 *
 *   map.geography 30  The number of polygons is the spatial signal itself:
 *                     25 districts show pattern, 9 provinces show much less.
 *   map.measure   30  Equally decisive, and read from the reviewed map decision
 *                     (src/data/map-decisions.json via resolveMapDecision): a
 *                     plain or normalised choropleth is a mapped rate (full
 *                     score); proportional symbols (distinct counts, too few
 *                     cases, no sensible denominator) score low. Undecided
 *                     entries use the rule-table default.
 *   map.timeDepth 15  More years = map playback is worth something; secondary.
 *   map.focus     15  One choropleth shows one metric; many metrics or
 *                     sub-series dilute what a single map can say.
 *   map.freshness 10  Mild: an old map is still a correct map of its year.
 *
 *   table.breadth    45  Many metrics / sub-series are what tables are for.
 *   table.singleYear 25  A single snapshot loses nothing in a table.
 *   table.geography  20  No geography (national) leaves only table or plot;
 *                        9 provinces also fit a table comfortably.
 *   table.measure    10  Raw additive totals read exactly in a table.
 *
 *   plot.timeDepth  60  A plot exists to show change over time.
 *   plot.focus      25  A readable plot holds a handful of lines.
 *   plot.geography  15  1 national line or 9 province lines read well; 25
 *                       district lines are spaghetti.
 *
 * Recommended view: map when mappability >= MAP_THRESHOLD and it beats
 * tabularity; otherwise plot when plotability >= tabularity (and the entry has
 * a time axis); otherwise table.
 */
import type { DatasetManifestEntry, MeasureSpec } from '@/types'
import { resolveMeasure } from './formatDataValue'
import { MAP_DECISIONS } from './mapDecisions'
import { resolveMapDecision, type MapDecisionResult, type MapDecisions } from './normalize'
import { isTotalLabel, resolveDistrict, resolveProvince } from './regions'

export type SuitabilityView = 'map' | 'plot' | 'table'

export interface SuitabilityFactor {
  /** `axis.name`, e.g. `map.geography`. */
  id: string
  /** Points this factor is worth on its axis (axis weights sum to 100). */
  weight: number
  /** 0–1; contribution = weight × score. */
  score: number
  note: string
}

export interface DatasetSuitability {
  /** 0–100; 0 for national or non-geographic entries. */
  mappability: number
  /** 0–100. */
  tabularity: number
  /** 0–100; 0 without a time axis of at least two years. */
  plotability: number
  recommendedView: SuitabilityView
  factors: SuitabilityFactor[]
}

export interface AssessOptions {
  /** Reference year for staleness. Defaults to the year of `entry.fetchedAt`, else no penalty. */
  asOfYear?: number
  /** Reviewed map decisions (keyed by `decisionKey`). Defaults to `MAP_DECISIONS`. */
  decisions?: MapDecisions
}

export const MAP_THRESHOLD = 50

const WEIGHTS = {
  map: { geography: 30, measure: 30, timeDepth: 15, focus: 15, freshness: 10 },
  table: { breadth: 45, singleYear: 25, geography: 20, measure: 10 },
  plot: { timeDepth: 60, focus: 25, geography: 15 },
} as const

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x))
const round = (x: number): number => Math.round(x)

/** Sub-series labels in searchHints, excluding region names, totals and the dataset's own name. */
export function subSeriesCount(entry: DatasetManifestEntry): number {
  return (entry.searchHints ?? []).filter(
    (hint) =>
      hint !== entry.name &&
      hint !== entry.originalName &&
      !resolveDistrict(hint) &&
      !resolveProvince(hint) &&
      !isTotalLabel(hint),
  ).length
}

/** Distinct things a reader could pick from: metrics plus sub-series. */
function breadthOf(entry: DatasetManifestEntry): number {
  return Math.max(1, entry.metrics.length) + subSeriesCount(entry)
}

/** `rate`: drawn as a choropleth of a rate (as published or computed); `symbols`: circles on neutral polygons. */
type MeasureClass = 'rate' | 'symbols'

function classifyMeasure(decision: MapDecisionResult): MeasureClass {
  return decision.display === 'symbols' ? 'symbols' : 'rate'
}

const MEASURE_SCORE: Record<MeasureClass, number> = { rate: 1, symbols: 0.2 }

function measureNote(measure: MeasureSpec, decision: MapDecisionResult): string {
  const what = `${measure.kind}${measure.unit ? ` (${measure.unit})` : ''}`
  const by = decision.source === 'decision' ? 'reviewed decision' : `rule ${decision.rule}`
  if (decision.display === 'symbols') return `${what}: shown as symbols (${by}); no rate to shade`
  if (decision.display === 'normalized-choropleth') return `${what}: mapped as a rate, ${decision.option?.label ?? decision.normalization} (${by})`
  return `${what}: a rate as published (${by})`
}

function yearOf(iso: string | undefined): number | null {
  const y = iso ? Number(String(iso).slice(0, 4)) : NaN
  return Number.isFinite(y) ? y : null
}

export function assessDataset(entry: DatasetManifestEntry, options: AssessOptions = {}): DatasetSuitability {
  const measure = resolveMeasure(entry, entry.defaultMetric)
  const decision = resolveMapDecision(entry, entry.defaultMetric, entry.level, options.decisions ?? MAP_DECISIONS)
  const mClass = classifyMeasure(decision)
  const nYears = entry.years.length
  const breadth = breadthOf(entry)
  const geographic = entry.hasGeo && entry.level !== 'national'
  const timed = entry.hasTime && nYears >= 2
  const factors: SuitabilityFactor[] = []
  const add = (id: string, weight: number, score: number, note: string): number => {
    const s = clamp01(score)
    factors.push({ id, weight, score: Math.round(s * 1000) / 1000, note })
    return weight * s
  }

  // --- map --------------------------------------------------------------
  let mappability = 0
  if (!geographic) {
    factors.push({ id: 'map.gate', weight: 0, score: 0, note: entry.level === 'national' ? 'national level: nothing to map' : 'no geography' })
  } else {
    const w = WEIGHTS.map
    const asOf = options.asOfYear ?? yearOf(entry.fetchedAt)
    const latest = yearOf(entry.latestObservation) ?? entry.years[nYears - 1] ?? null
    const staleness = asOf !== null && latest !== null ? Math.max(0, asOf - latest) : 0
    mappability = round(
      add('map.geography', w.geography, entry.level === 'district' ? 1 : 0.6, `${entry.level === 'district' ? '25 districts' : '9 provinces'}`) +
        add('map.measure', w.measure, MEASURE_SCORE[mClass], measureNote(measure, decision)) +
        add('map.timeDepth', w.timeDepth, 0.2 + 0.8 * clamp01((nYears - 1) / 9), `${nYears} year(s)${timed ? '; playback available' : ''}`) +
        add('map.focus', w.focus, breadth <= 1 ? 1 : breadth <= 4 ? 0.7 : breadth <= 10 ? 0.4 : 0.2, `${breadth} metric(s)/sub-series`) +
        add('map.freshness', w.freshness, 1 - Math.max(0, staleness - 2) / 10, `latest observation ${latest ?? 'unknown'}, ${staleness} year(s) old`),
    )
  }

  // --- table ------------------------------------------------------------
  const wt = WEIGHTS.table
  const tabularity = round(
    add('table.breadth', wt.breadth, Math.log2(breadth) / Math.log2(32), `${breadth} metric(s)/sub-series`) +
      add('table.singleYear', wt.singleYear, nYears <= 1 ? 1 : nYears <= 3 ? 0.5 : 0, `${nYears} year(s)`) +
      add('table.geography', wt.geography, !geographic ? 1 : entry.level === 'province' ? 0.3 : 0, geographic ? entry.level : 'no map alternative') +
      add('table.measure', wt.measure, 1 - MEASURE_SCORE[mClass], mClass === 'rate' ? 'rate-like values' : 'exact totals read well in a table'),
  )

  // --- plot -------------------------------------------------------------
  let plotability = 0
  if (!timed) {
    factors.push({ id: 'plot.gate', weight: 0, score: 0, note: 'no time axis of two or more years' })
  } else {
    const wp = WEIGHTS.plot
    const lines = breadth * (entry.level === 'district' ? 25 : entry.level === 'province' ? 9 : 1)
    plotability = round(
      add('plot.timeDepth', wp.timeDepth, (nYears - 1) / 14, `${nYears} years`) +
        add('plot.focus', wp.focus, breadth <= 8 ? 1 : 8 / breadth, `${breadth} series to choose from`) +
        add('plot.geography', wp.geography, lines <= 10 ? 1 : lines <= 25 ? 0.6 : 0.4, `up to ${lines} line(s) at once`),
    )
  }

  const recommendedView: SuitabilityView =
    mappability >= MAP_THRESHOLD && mappability >= tabularity ? 'map' : timed && plotability >= tabularity ? 'plot' : 'table'

  return { mappability, tabularity, plotability, recommendedView, factors }
}

export interface RankedDataset {
  entry: DatasetManifestEntry
  suitability: DatasetSuitability
}

/** Highest mappability first; ties by tabularity (lower first), then id. */
export function rankByMappability(entries: readonly DatasetManifestEntry[], options: AssessOptions = {}): RankedDataset[] {
  return entries
    .map((entry) => ({ entry, suitability: assessDataset(entry, options) }))
    .sort(
      (a, b) =>
        b.suitability.mappability - a.suitability.mappability ||
        a.suitability.tabularity - b.suitability.tabularity ||
        a.entry.id.localeCompare(b.entry.id),
    )
}
