import axios from 'axios'
import type {
  TabularData,
  DistrictData,
  ProvinceData,
  DatasetManifestEntry,
  DatasetPresentationChange,
  MeasureSpec,
  PipelineStatus,
} from '@/types'
import {
  canonicalUnitLabel,
  dropLeadingZeroRun,
  hasMeaningfulZero,
  inferSourceDecimals,
  isCumulativeWithinYear,
  legacyUnitFromMeasure,
  measureShortLabel,
  measureSignature,
  mergeMeasures,
  parseNumericCell,
  parsePeriodKey,
  requiresYearEnd,
  resolveMeasure,
  rollupToAnnual,
  type PeriodKey,
} from '@/lib/measure'
import { isTotalLabel, regionAliasKeys, resolveDistrict, resolveProvince } from '@/lib/regions'
import { prettifyDatasetName, stripGluedFootnotes } from '@/lib/datasetNaming'
import { normalizePresentationText } from '@/lib/presentationText'
import { applyCatalogQuality, withholdRows, withholdSeries, type QualityEntry } from '@/lib/qualityRegister'

const BASE_URL = 'https://raw.githubusercontent.com/LDFLK/datasets/main/data/statistics'
const LDFLK_GIT_TREE_URL = 'https://api.github.com/repos/LDFLK/datasets/git/trees/main?recursive=1'
const NUUUWAN_ALL_URL = 'https://raw.githubusercontent.com/nuuuwan/lanka_data_timeseries/data/all.json'
const NUUUWAN_BASE_URL = 'https://raw.githubusercontent.com/nuuuwan/lanka_data_timeseries/data/sources/cbsl'

/**
 * Locally-curated datasets (data.gov.lk / CBSL / DCS) live as static files we
 * commit + serve same-origin, so they honor the export basePath. Path sentinel
 * is `local:{id}`, mirroring the `nuuuwan-group:` convention.
 */
const PUBLIC_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
const LOCAL_MANIFEST_URL = `${PUBLIC_BASE_PATH}/data/local/manifest.json`
const localDataUrl = (id: string): string => `${PUBLIC_BASE_PATH}/data/local/${encodeURIComponent(id)}.json`

/**
 * Same-origin catalog snapshots, refreshed and validated daily by
 * .github/workflows/data-refresh.yml (scripts/pipeline). Preferred over the
 * live upstreams (no 60 req/h GitHub API limit per visitor); the live URL is
 * the fallback when a snapshot is missing or unusable.
 */
const NUUUWAN_ALL_SNAPSHOT_URL = `${PUBLIC_BASE_PATH}/data/snapshots/nuuuwan-all.json`
const LDFLK_GIT_TREE_SNAPSHOT_URL = `${PUBLIC_BASE_PATH}/data/snapshots/ldflk-tree.json`
const PIPELINE_STATUS_URL = `${PUBLIC_BASE_PATH}/data/pipeline-status.json`
let pipelineStatusRequest: Promise<PipelineStatus | null> | null = null
const loadPipelineStatus = (): Promise<PipelineStatus | null> =>
  (pipelineStatusRequest ??= axios.get<PipelineStatus>(PIPELINE_STATUS_URL).then((r) => r.data, () => null))

/**
 * Snapshot first, live upstream as fallback. `fetchedAt` is when the data was
 * actually pulled from upstream: the pipeline's last successful run for a
 * snapshot (not the visitor's page load, which would always look fresh), or
 * now for a live fetch.
 */
const getSnapshotOrLive = async <T>(
  snapshotUrl: string,
  liveUrl: string,
  isUsable: (data: T) => boolean,
  jobId: string,
): Promise<{ data: T; fetchedAt: string }> => {
  try {
    const { data } = await axios.get<T>(snapshotUrl)
    if (isUsable(data)) {
      const job = (await loadPipelineStatus())?.jobs.find((j) => j.id === jobId)
      if (job?.lastSuccessAt) return { data, fetchedAt: job.lastSuccessAt }
      return { data, fetchedAt: new Date().toISOString() }
    }
  } catch {
    // fall through to the live upstream
  }
  return { data: (await axios.get<T>(liveUrl)).data, fetchedAt: new Date().toISOString() }
}

const cache = new Map<string, { data: unknown; expires: number }>()
const CACHE_TTL = 5 * 60 * 1000
const CATALOG_TTL = 20 * 60 * 1000

/**
 * Upper bound on simultaneous year-level requests issued by
 * `fetchDatasetSeries`. Datasets with a long year axis (some CBSL series
 * have 30+ years) would otherwise fire a request per year in parallel,
 * which is both rude to raw.githubusercontent.com's rate limits and
 * actively counter-productive for throughput on mobile networks.
 */
const SERIES_FETCH_CONCURRENCY = 6

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return []
  const results = new Array<R>(items.length)
  let cursor = 0
  const lanes = Math.max(1, Math.min(limit, items.length))

  const runLane = async (): Promise<void> => {
    while (true) {
      const index = cursor++
      if (index >= items.length) return
      results[index] = await worker(items[index], index)
    }
  }

  await Promise.all(Array.from({ length: lanes }, runLane))
  return results
}

interface FetchOptions {
  forceRefresh?: boolean
}

function getCached<T>(key: string, forceRefresh = false): T | null {
  if (forceRefresh) return null

  const cached = cache.get(key)
  if (!cached) return null
  if (Date.now() > cached.expires) {
    cache.delete(key)
    return null
  }
  return cached.data as T
}

function setCache(key: string, data: unknown, ttl = CACHE_TTL) {
  cache.set(key, { data, expires: Date.now() + ttl })
}

// ---------------------------------------------------------------------------
// Regions
// ---------------------------------------------------------------------------

/**
 * Canonical district name (exactly a `sri-lanka-districts.geojson` feature
 * name) for an upstream label; unknown labels pass through unchanged so
 * callers can see and triage the miss.
 */
export function normalizeDistrict(name: string): string {
  const displayName = normalizePresentationText(name)
  return resolveDistrict(displayName) ?? displayName
}

/** Canonical "<X> Province" name (a `sri-lanka-provinces.geojson` feature name); unknown labels pass through. */
export function normalizeProvince(name: string): string {
  const displayName = normalizePresentationText(name)
  return resolveProvince(displayName) ?? displayName
}

type GeoLevel = 'district' | 'province'

function resolveRegion(label: string, level: GeoLevel): string | null {
  const display = normalizePresentationText(label)
  return level === 'district' ? resolveDistrict(display) : resolveProvince(display)
}

/**
 * What parsing excluded, so the validator and tests can see it instead of it
 * vanishing silently:
 *   - `dropped` / `totals`: row labels left out of map regions (unrecognised
 *     names, province subtotals in district tables, totals rows), keyed by
 *     dataset path + year;
 *   - `placeholderZeros`: period keys of a nuuuwan series' leading
 *     zero-filled run, keyed `nuuuwan:<source>:<category>:<sub_category>`.
 */
export interface ParseDiagnostic {
  dropped: string[]
  totals: string[]
  placeholderZeros?: string[]
  /** Why a nuuuwan series' leading zeros were kept as real values. */
  leadingZerosKept?: 'siblings' | 'ramp'
}

const parseDiagnostics = new Map<string, ParseDiagnostic>()

export function getParseDiagnostics(): Record<string, ParseDiagnostic> {
  return Object.fromEntries(Array.from(parseDiagnostics.entries()).map(([k, v]) => [k, {
    dropped: [...v.dropped],
    totals: [...v.totals],
    ...(v.placeholderZeros ? { placeholderZeros: [...v.placeholderZeros] } : {}),
    ...(v.leadingZerosKept ? { leadingZerosKept: v.leadingZerosKept } : {}),
  }]))
}

/**
 * What became of each raw nuuuwan series, keyed like `placeholderZeros`
 * (`nuuuwan:<source>:<category>:<sub_category>`; several raw rows share a key
 * when CBSL publishes one series at several frequencies). `groups` are the
 * region / national groups the rows joined; `dropped` counts rows left out of
 * every group, by rule. Read by scripts/build-source-inventory.mjs so the
 * Sources tab can say which upstream series are not shown and why.
 */
export type NuuuwanDropRule =
  | 'no-numeric-values' // no (period, number) point at all
  | 'placeholder-zeros-only' // only a leading zero run, judged a placeholder
  | 'no-complete-year' // sub-annual points that never cover a complete year
  | 'unusable-name' // sub_category empty or "()"
  | 'measure-conflict' // members' measures could not be merged into one

export interface NuuuwanSeriesDisposition {
  rows: number
  groups: string[]
  dropped: Partial<Record<NuuuwanDropRule, number>>
}

const nuuuwanDispositions = new Map<string, NuuuwanSeriesDisposition>()

function nuuuwanSeriesKey(series: { sourceId: string; category: string; subCategory: string }): string {
  return `nuuuwan:${series.sourceId}:${series.category}:${series.subCategory}`
}

function noteNuuuwanSeries(key: string, outcome: { group: string } | { dropped: NuuuwanDropRule }): void {
  const entry = nuuuwanDispositions.get(key) ?? { rows: 0, groups: [], dropped: {} }
  if ('group' in outcome) {
    if (!entry.groups.includes(outcome.group)) entry.groups.push(outcome.group)
  } else {
    entry.dropped[outcome.dropped] = (entry.dropped[outcome.dropped] ?? 0) + 1
  }
  nuuuwanDispositions.set(key, entry)
}

export function getNuuuwanSeriesDispositions(): Record<string, NuuuwanSeriesDisposition> {
  return Object.fromEntries(Array.from(nuuuwanDispositions.entries()).map(([k, v]) => [k, { rows: v.rows, groups: [...v.groups], dropped: { ...v.dropped } }]))
}

function normalizeLocationToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/province/g, '')
    .replace(/district/g, '')
    .replace(/[()]/g, ' ')
    .replace(/[\-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const LOCATION_ALIASES = [
  ...regionAliasKeys('province').map((entry) => ({ ...entry, level: 'province' as const })),
  ...regionAliasKeys('district').map((entry) => ({ ...entry, level: 'district' as const })),
]
  .map((entry) => ({ ...entry, token: normalizeLocationToken(entry.key) }))
  .filter((entry) => entry.token.length > 0)
  .sort((a, b) => b.token.length - a.token.length)

interface ResolvedLocation {
  level: GeoLevel
  canonicalName: string
  /** Normalized grouping label (part of the stable group key). */
  baseLabel: string
  /** Original-case title with the region removed, for display. */
  displayLabel: string
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** "Banking Sector- Number of Banks" → "Banking Sector - Number of Banks"; in-word hyphens (Y-o-Y) stay. */
function tidyDashes(title: string): string {
  return title.replace(/\s+-\s*|\s*-\s+/g, ' - ').trim()
}

/** Remove a trailing region (in any upstream spelling/separator) from an original-case title. */
function stripTrailingRegion(title: string, token: string): string {
  const words = token.split(' ').map(escapeRegExp).join('[\\s\\-–_]+')
  const pattern = new RegExp(`[\\s\\-–_(]*\\b${words}(?:\\s+(?:province|district))?[\\s)]*$`, 'i')
  return title.replace(pattern, '').replace(/[\s\-–_]+$/, '').trim()
}

/**
 * Find the region a nuuuwan/CBSL `sub_category` is about. CBSL titles put it
 * either last ("Paddy Production - Southern", "Number of Banks BATTICOLOA")
 * or as a middle segment ("Road Kilometerage-Kandy-Class C",
 * "Electricity Sales-Revenue-Western-Total"). The remaining words become the
 * group's base label so all regions of one measure land in one dataset.
 */
function resolveLocationInSubCategory(subCategory: string): ResolvedLocation | null {
  const normalized = normalizeLocationToken(subCategory)

  for (const alias of LOCATION_ALIASES) {
    const tailPattern = new RegExp(`(?:^|\\s|-)${escapeRegExp(alias.token)}$`, 'i')
    if (!tailPattern.test(normalized)) continue
    const baseLabel = normalized.replace(tailPattern, '').replace(/[-\s]+$/g, '').trim()
    if (!baseLabel) return null
    return {
      level: alias.level,
      canonicalName: alias.canonical,
      baseLabel,
      displayLabel: tidyDashes(stripTrailingRegion(subCategory, alias.token)) || baseLabel,
    }
  }

  // Middle segment: exactly one hyphen-delimited segment (or two adjacent,
  // for "North-Western") must be a region; the first segment is the title.
  const segments = subCategory.split('-').map((s) => s.trim()).filter(Boolean)
  if (segments.length < 3) return null
  const hits: Array<{ start: number; length: number; level: GeoLevel; canonical: string }> = []
  let i = 1
  while (i < segments.length) {
    let matched = 0
    for (const length of [2, 1]) {
      if (i + length > segments.length) continue
      const candidate = segments.slice(i, i + length).join(' ')
      const district = resolveDistrict(candidate)
      const province = district ? null : resolveProvince(candidate)
      if (district || province) {
        hits.push({ start: i, length, level: district ? 'district' : 'province', canonical: (district ?? province)! })
        matched = length
        break
      }
    }
    i += matched || 1
  }
  if (hits.length !== 1) return null
  const [hit] = hits
  const rest = [...segments.slice(0, hit.start), ...segments.slice(hit.start + hit.length)]
  const baseLabel = normalizeLocationToken(rest.join(' '))
  if (!baseLabel) return null
  return { level: hit.level, canonicalName: hit.canonical, baseLabel, displayLabel: tidyDashes(rest.join(' - ')) }
}

function toTitleCase(value: string): string {
  const LOWER = new Set(['of', 'and', 'by', 'in', 'on', 'for', 'to', 'the', 'a', 'an', 'or', 'as', 'at', 'per', 'vs', 'with', 'from'])
  return value
    .split(/\s+/)
    .map((part, index) => part.split('-').map((piece, pieceIndex) => {
      if (!piece) return piece
      const lower = piece.toLowerCase()
      // A lone capital is a label, not an article ("Class A").
      if (/^[A-Z]$/.test(piece) && index > 0) return piece
      if ((index > 0 || pieceIndex > 0) && LOWER.has(lower)) return lower
      // Keep acronyms the source wrote in capitals (GDP, SLTB, IIP).
      if (/^[A-Z0-9&]{2,6}$/.test(piece) && !LOWER.has(lower)) return piece
      return piece[0].toUpperCase() + piece.slice(1).toLowerCase()
    }).join('-'))
    .join(' ')
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function inferLevelFromPath(path: string): 'district' | 'province' | 'national' {
  const normalized = path.toLowerCase()
  if (normalized.includes('district')) return 'district'
  if (normalized.includes('province')) return 'province'
  return 'national'
}

function normalizeMetricName(metric: string): string {
  return metric
    .toLowerCase()
    .replace(/[%()&]/g, ' ')
    .replace(/housekeeping assistance/g, 'housekeeping assistants')
    .replace(/other female/g, 'others')
    .replace(/other male/g, 'others')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Keep source strings for lookup while presenting documented typo corrections. */
function presentationMetricName(metric: string): string {
  return normalizePresentationText(metric)
}

function metricPresentationChanges(metrics: string[]): DatasetPresentationChange[] {
  return metrics.flatMap((metric) => {
    const display = presentationMetricName(metric)
    return display === metric
      ? []
      : [{ field: 'metric' as const, from: metric, to: display, reason: 'Corrected a known upstream spelling or style variant.' }]
  })
}

function normalizeTabularPresentation(tabular: TabularData): TabularData {
  return {
    columns: tabular.columns.map(presentationMetricName),
    rows: tabular.rows.map((row) => row.map((value) => (
      typeof value === 'string' ? normalizePresentationText(value) : value
    ))),
  }
}

function getMetricColumnIndices(columns: string[], valueColumn?: string): number[] {
  if (!valueColumn) return []

  const exactMatch = columns.findIndex((column) => column.toLowerCase() === valueColumn.toLowerCase())
  if (exactMatch !== -1) return [exactMatch]

  const normalizedTarget = normalizeMetricName(valueColumn)
  return columns
    .map((column, index) => ({ index, normalized: normalizeMetricName(column) }))
    .filter(({ normalized }) => normalized === normalizedTarget)
    .map(({ index }) => index)
}

function inferTabularLevel(columns: string[]): 'district' | 'province' | 'national' {
  const lower = columns.map((column) => column.toLowerCase())
  const hasDistrict = lower.some((column) => column.includes('district') && !column.includes('electoral'))
  if (hasDistrict) return 'district'
  const hasProvince = lower.some((column) => column.includes('province'))
  if (hasProvince) return 'province'
  return 'national'
}

// ---------------------------------------------------------------------------
// Measures on manifest entries
// ---------------------------------------------------------------------------

/** Attach a resolved measure (and a matching legacy `unit`) to an entry that lacks one. */
function withResolvedMeasure(entry: DatasetManifestEntry, sampleValues: number[] = []): DatasetManifestEntry {
  if (entry.measure) return entry
  const measure = resolveMeasure(entry.unit, entry.name, sampleValues, { sourceId: entry.source })
  return { ...entry, measure, unit: legacyUnitFromMeasure(measure) || canonicalUnitLabel(entry.unit) }
}

/**
 * LDFLK measures are resolved from titles at catalog time (the tree lists
 * paths only); once a table is loaded, record the precision it publishes.
 * Monotonic: a later year with more decimals widens it, never narrows it.
 */
function refineSourceDecimals(entry: DatasetManifestEntry | undefined, values: number[]): void {
  if (!entry?.measure || values.length === 0) return
  const decimals = inferSourceDecimals(values)
  if (entry.measure.sourceDecimals !== undefined && entry.measure.sourceDecimals >= decimals) return
  entry.measure = { ...entry.measure, sourceDecimals: decimals }
}

const FALLBACK_DATASET_MANIFEST: DatasetManifestEntry[] = ([
  {
    id: 'accommodations-by-district',
    name: 'Accommodations by District',
    description: 'Number of hotel rooms by district.',
    source: 'ldflk',
    unit: 'rooms',
    level: 'district',
    path: 'datasets/Accommodations by District',
    years: [2020, 2021, 2022, 2023, 2024],
    metrics: ['Number of Rooms'],
    defaultMetric: 'Number of Rooms',
    hasGeo: true,
    hasTime: true,
  },
  {
    id: 'occupancy-rate-by-district',
    name: 'Occupancy Rate by District',
    description: 'Accommodation occupancy rate by district.',
    source: 'ldflk',
    unit: '%',
    level: 'district',
    path: 'datasets/Occupancy Rate by District',
    yearPaths: {
      2019: 'datasets/Occupancy Rates by District',
    },
    years: [2019, 2020, 2021],
    metrics: ['Occupancy Rate'],
    defaultMetric: 'Occupancy Rate',
    hasGeo: true,
    hasTime: true,
  },
  {
    id: 'slbfe-registration-by-district',
    name: 'SLBFE Registration by District',
    description: 'Foreign employment registrations by district and manpower category.',
    source: 'ldflk',
    unit: 'registrations',
    level: 'district',
    path: 'datasets/SLBFE Registration by District',
    years: [2020, 2021, 2022, 2023, 2024],
    metrics: ['Skilled Female'],
    defaultMetric: 'Skilled Female',
    hasGeo: true,
    hasTime: true,
  },
  {
    id: 'accommodations-by-province',
    name: 'Accommodations by Province',
    description: 'Number of hotel rooms by province.',
    source: 'ldflk',
    unit: 'rooms',
    level: 'province',
    path: 'datasets/Accommodations by Province',
    years: [2020, 2021, 2022, 2023, 2024],
    metrics: ['Number of Rooms'],
    defaultMetric: 'Number of Rooms',
    hasGeo: true,
    hasTime: true,
  },
  {
    id: 'cbsl-provincial-revenue',
    name: 'Provincial Revenue (CBSL)',
    description: 'Revenue collection of provincial councils (Rs. Mn).',
    source: 'nuuuwan',
    secondarySource: 'CBSL',
    unit: 'Rs. Mn',
    level: 'province',
    path: 'nuuuwan:cbsl-provincial-revenue',
    years: [2018, 2019, 2020, 2021],
    metrics: ['Total Revenue'],
    defaultMetric: 'Total Revenue',
    hasGeo: true,
    hasTime: true,
  },
] as DatasetManifestEntry[]).map((entry) => withResolvedMeasure(entry))

let datasetManifestState: DatasetManifestEntry[] = [...FALLBACK_DATASET_MANIFEST]
let catalogLastSyncedAt: number | null = null
let catalogCounts = { total: FALLBACK_DATASET_MANIFEST.length, ldflk: 4, nuuuwan: 1, local: 0 }

interface LdfTreeEntry {
  path: string
  type: 'blob' | 'tree'
}

interface LdfTreeResponse {
  tree: LdfTreeEntry[]
}

interface NuuuwanRawSeries {
  source_id?: string
  category?: string
  sub_category?: string
  scale?: string
  cleaned_data?: Record<string, number>
}

interface NuuuwanGroup {
  key: string
  sourceId: string
  category: string
  baseLabel: string
  /** Original-case title for display (geographic groups). */
  displayLabel?: string
  level: 'district' | 'province' | 'national'
  /** Legacy unit label derived from `measure`. */
  unit: string
  /** Upstream `scale` string of the group's first member, kept for provenance. */
  rawScale: string
  measure: MeasureSpec
  /** Present when a mixed-unit category was split; disambiguates the title. */
  measureLabel?: string
  latestObservation: string | null
  years: number[]
  valuesByLocation: Record<string, Record<number, number>>
}

interface NuuuwanCatalogCache {
  groupsByKey: Record<string, NuuuwanGroup>
  expiresAt: number
  fetchedAt: string
}

let nuuuwanCatalogCache: NuuuwanCatalogCache | null = null
let ldflkFetchedAt: string | null = null

function sortYearsAscending(values: Iterable<number>): number[] {
  return Array.from(new Set(Array.from(values))).sort((a, b) => a - b)
}

/** Normalizes CBSL categories; empty or literal "()" collapse to Uncategorized for grouping. */
function sanitizeNuuuwanCategory(raw: string | undefined): string {
  const t = (raw ?? '').replace(/\s+/g, ' ').trim()
  if (!t || t === '()' || t === '(' || t === ')') return 'Uncategorized'
  return t
}

function isUsableSeriesEntityName(name: string): boolean {
  const t = name.trim()
  if (!t) return false
  const lower = t.toLowerCase()
  if (lower === '()' || lower === '(' || lower === ')') return false
  return true
}

const MAX_SEARCH_HINTS = 100

interface AnalysedSeries {
  sourceId: string
  category: string
  subCategory: string
  rawScale: string
  measure: MeasureSpec
  values: Record<number, number>
  /** True when the source published annual values (not rolled up from months/quarters). */
  annual: boolean
  latestObservation: string | null
}

interface ParsedNuuuwanSeries {
  sourceId: string
  category: string
  subCategory: string
  scale: string
  /** Numeric observations. */
  entries: Array<[string, number]>
  location: ResolvedLocation | null
  /** Region group this series would join (source::category::base::level), if any. */
  groupKey: string | null
}

function parseNuuuwanSeries(series: NuuuwanRawSeries): ParsedNuuuwanSeries {
  const sourceId = (series.source_id ?? 'nuuuwan').toLowerCase()
  const category = sanitizeNuuuwanCategory(series.category)
  const subCategory = (series.sub_category ?? '').trim()
  const entries = Object.entries(series.cleaned_data ?? {})
    .map(([key, raw]) => [key, parseNumericCell(raw)] as [string, number | null])
    .filter((entry): entry is [string, number] => entry[1] !== null)
  const location = resolveLocationInSubCategory(subCategory)
  const groupKey = location ? [sourceId, category.trim(), location.baseLabel, location.level].join('::') : null
  return { sourceId, category, subCategory, scale: series.scale ?? '', entries, location, groupKey }
}

/**
 * Analyse one parsed nuuuwan series: drop a leading zero-filled "not yet
 * collected" run, resolve the measure from scale + title + values, then roll
 * sub-annual observations up to one value per year according to the measure
 * (flows sum over complete years, stocks take the year's last value,
 * rates/indices the mean of a complete year).
 *
 * Leading zeros are decided with the evidence available (reported in
 * `getParseDiagnostics`):
 *   - a series in a region group is judged by its siblings
 *     (`siblingsShowZero`): if any is all zeros or has a zero after its first
 *     non-zero value, zero is a real value of the measure (no expressway in
 *     Kilinochchi) and leading zeros stay; otherwise they are placeholders
 *     (Northern/Eastern provincial councils before 2007, road km before 2008);
 *   - a series outside any region group (`siblingsShowZero` undefined) is
 *     judged by its own shape: dropped when it steps into existence (A/L
 *     candidates 0 → 203,688), kept when it ramps up from zero (mobile
 *     subscriptions, coal's share of generation).
 */
function analyseNuuuwanSeries(parsedSeries: ParsedNuuuwanSeries, siblingsShowZero: boolean | undefined): AnalysedSeries | null {
  const { sourceId, category, subCategory } = parsedSeries
  const zeroRun = dropLeadingZeroRun(parsedSeries.entries, siblingsShowZero === undefined
    ? {}
    : { zeroIsMeaningful: siblingsShowZero, stepRatio: 0 })
  const entries = zeroRun.kept
  const key = `nuuuwan:${sourceId}:${category}:${subCategory}`
  if (zeroRun.dropped.length > 0) {
    parseDiagnostics.set(key, { dropped: [], totals: [], placeholderZeros: zeroRun.dropped })
  } else if (zeroRun.keptBecause === 'siblings' || zeroRun.keptBecause === 'ramp') {
    parseDiagnostics.set(key, { dropped: [], totals: [], leadingZerosKept: zeroRun.keptBecause })
  }
  if (entries.length === 0) {
    noteNuuuwanSeries(key, { dropped: zeroRun.dropped.length > 0 ? 'placeholder-zeros-only' : 'no-numeric-values' })
    return null
  }

  const points = entries
    .map(([key, value]) => [parsePeriodKey(key), value] as [PeriodKey | null, number])
    .filter((point): point is [PeriodKey, number] => point[0] !== null)
  const cumulative = isCumulativeWithinYear(points)
  const measure = resolveMeasure(parsedSeries.scale, subCategory, entries.map(([, v]) => v), { category, sourceId, cumulative })
  const rolled = rollupToAnnual(entries, measure.annualRollup ?? 'last', {
    requireYearEnd: requiresYearEnd(measure, subCategory, cumulative),
  })
  if (Object.keys(rolled.values).length === 0) {
    noteNuuuwanSeries(key, { dropped: 'no-complete-year' })
    return null
  }

  return {
    sourceId,
    category,
    subCategory,
    rawScale: parsedSeries.scale,
    measure,
    values: rolled.values,
    annual: rolled.frequency === 'annual',
    latestObservation: rolled.latestObservation,
  }
}

function latestOf(dates: Array<string | null>): string | null {
  return dates.filter((d): d is string => Boolean(d)).sort().pop() ?? null
}

interface GroupDraft {
  key: string
  sourceId: string
  category: string
  baseLabel: string
  displayLabel?: string
  level: 'district' | 'province' | 'national'
  members: Array<{ name: string; series: AnalysedSeries }>
  measureLabel?: string
}

function finalizeGroup(draft: GroupDraft): NuuuwanGroup | null {
  const valuesByLocation: Record<string, Record<number, number>> = {}
  // CBSL often publishes one entity at several frequencies ("Total Tourist
  // Arrivals" annual, monthly and quarterly). Merge them per year, letting
  // published annual values win over ones rolled up from months/quarters.
  const ordered = [...draft.members].sort((a, b) => Number(b.series.annual) - Number(a.series.annual))
  ordered.forEach(({ name, series }) => {
    const target = valuesByLocation[name] ?? {}
    Object.entries(series.values).forEach(([year, value]) => {
      if (target[Number(year)] === undefined) target[Number(year)] = value
    })
    valuesByLocation[name] = target
  })
  const measure = mergeMeasures(draft.members.map((m) => m.series.measure))
  if (!measure) return null
  const years = sortYearsAscending(Object.values(valuesByLocation).flatMap((v) => Object.keys(v).map(Number)))
  return {
    key: draft.key,
    sourceId: draft.sourceId,
    category: draft.category,
    baseLabel: draft.baseLabel,
    ...(draft.displayLabel ? { displayLabel: draft.displayLabel } : {}),
    level: draft.level,
    unit: legacyUnitFromMeasure(measure),
    rawScale: draft.members[0]?.series.rawScale ?? '',
    measure,
    ...(draft.measureLabel ? { measureLabel: draft.measureLabel } : {}),
    latestObservation: latestOf(draft.members.map((m) => m.series.latestObservation)),
    years,
    valuesByLocation,
  }
}

/** Most common measure signature among members (ties: first seen). */
function majoritySignature(members: Array<{ series: AnalysedSeries }>): string {
  const counts = new Map<string, number>()
  members.forEach(({ series }) => {
    const sig = measureSignature(series.measure)
    counts.set(sig, (counts.get(sig) ?? 0) + 1)
  })
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0]
}

async function fetchNuuuwanGroups(options: FetchOptions = {}): Promise<Record<string, NuuuwanGroup>> {
  const forceRefresh = Boolean(options.forceRefresh)
  if (!forceRefresh && nuuuwanCatalogCache && Date.now() < nuuuwanCatalogCache.expiresAt) {
    return nuuuwanCatalogCache.groupsByKey
  }

  const cacheKey = 'nuuuwan-all-json'
  const cached = getCached<NuuuwanRawSeries[]>(cacheKey, forceRefresh)
  const fetched = cached
    ? null
    : await getSnapshotOrLive<NuuuwanRawSeries[]>(NUUUWAN_ALL_SNAPSHOT_URL, NUUUWAN_ALL_URL, (d) => Array.isArray(d) && d.length > 0, 'catalog-nuuuwan')
  const allSeries = cached ?? fetched!.data
  if (fetched) {
    setCache(cacheKey, allSeries, CATALOG_TTL)
  }
  const fetchedAt = fetched?.fetchedAt ?? nuuuwanCatalogCache?.fetchedAt ?? new Date().toISOString()

  const parsedSeries = allSeries.map(parseNuuuwanSeries)
  nuuuwanDispositions.clear()
  parsedSeries.forEach((parsed) => {
    const key = nuuuwanSeriesKey(parsed)
    const entry = nuuuwanDispositions.get(key) ?? { rows: 0, groups: [], dropped: {} }
    entry.rows += 1
    nuuuwanDispositions.set(key, entry)
  })
  // Sibling evidence per region group: does zero occur there as a real value?
  const groupShowsZero = new Map<string, boolean>()
  parsedSeries.forEach(({ groupKey, entries }) => {
    if (!groupKey || entries.length === 0) return
    const ordered = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v)
    groupShowsZero.set(groupKey, (groupShowsZero.get(groupKey) ?? false) || hasMeaningfulZero(ordered))
  })
  const analysed = parsedSeries
    .map((parsed) => {
      const series = analyseNuuuwanSeries(parsed, parsed.groupKey ? groupShowsZero.get(parsed.groupKey) ?? false : undefined)
      return series ? { series, resolved: parsed.location } : null
    })
    .filter((entry): entry is { series: AnalysedSeries; resolved: ResolvedLocation | null } => entry !== null)

  // First pass: geographic series (district/province named in sub_category).
  const geoDrafts = new Map<string, GroupDraft>()
  const nationalCandidates: AnalysedSeries[] = []
  analysed.forEach(({ series, resolved }) => {
    if (!resolved) {
      nationalCandidates.push(series)
      return
    }
    const key = [series.sourceId, series.category.trim(), resolved.baseLabel, resolved.level].join('::')
    const draft = geoDrafts.get(key) ?? {
      key, sourceId: series.sourceId, category: series.category, baseLabel: resolved.baseLabel, displayLabel: resolved.displayLabel, level: resolved.level, members: [],
    }
    draft.members.push({ name: resolved.canonicalName, series })
    geoDrafts.set(key, draft)
  })

  const groupsByKey: Record<string, NuuuwanGroup> = {}
  geoDrafts.forEach((draft) => {
    // Members whose measure disagrees with the group (and groups that name a
    // single region, e.g. "… Price Index for Lands - Colombo") are national
    // series, not a map layer: hand them to the national pass instead of
    // dropping them.
    const signature = majoritySignature(draft.members)
    const agreeing = draft.members.filter((m) => measureSignature(m.series.measure) === signature)
    draft.members.filter((m) => !agreeing.includes(m)).forEach((m) => nationalCandidates.push(m.series))
    const regions = new Set(agreeing.map((m) => m.name))
    if (regions.size < 2) {
      agreeing.forEach((m) => nationalCandidates.push(m.series))
      return
    }
    const group = finalizeGroup({ ...draft, members: agreeing })
    if (group) groupsByKey[group.key] = group
    agreeing.forEach((m) => noteNuuuwanSeries(nuuuwanSeriesKey(m.series), group ? { group: group.key } : { dropped: 'measure-conflict' }))
  })

  // Second pass: national series, one group per (source, category), split by
  // measure when a CBSL/WB category mixes units (e.g. Tourism mixes arrivals,
  // US$ earnings and y-o-y %), so every dataset has exactly one unit.
  const byCategory = new Map<string, AnalysedSeries[]>()
  nationalCandidates.forEach((series) => {
    if (!isUsableSeriesEntityName(series.subCategory)) {
      noteNuuuwanSeries(nuuuwanSeriesKey(series), { dropped: 'unusable-name' })
      return
    }
    const key = [series.sourceId, series.category.trim(), 'national'].join('::')
    const list = byCategory.get(key) ?? []
    list.push(series)
    byCategory.set(key, list)
  })

  byCategory.forEach((seriesList, baseKey) => {
    // A category with one series (Total Tourist Arrivals, Merchandise Exports)
    // is a headline indicator: it becomes a one-line dataset named after the series.
    const entityNames = new Set(seriesList.map((s) => s.subCategory))
    const soleSeries = entityNames.size === 1 ? seriesList[0].subCategory : null
    const bySignature = new Map<string, AnalysedSeries[]>()
    seriesList.forEach((series) => {
      const sig = measureSignature(series.measure)
      const list = bySignature.get(sig) ?? []
      list.push(series)
      bySignature.set(sig, list)
    })
    const split = bySignature.size > 1
    bySignature.forEach((members, sig) => {
      const [first] = members
      const draft: GroupDraft = {
        key: split ? `${baseKey}::${slugify(sig)}` : baseKey,
        sourceId: first.sourceId,
        category: first.category,
        baseLabel: first.category,
        ...(soleSeries ? { displayLabel: soleSeries } : {}),
        level: 'national',
        members: members.map((series) => ({ name: series.subCategory, series })),
        ...(split ? { measureLabel: measureShortLabel(first.measure) } : {}),
      }
      const group = finalizeGroup(draft)
      if (group) groupsByKey[group.key] = group
      members.forEach((series) => noteNuuuwanSeries(nuuuwanSeriesKey(series), group ? { group: group.key } : { dropped: 'measure-conflict' }))
    })
  })

  nuuuwanCatalogCache = {
    groupsByKey,
    expiresAt: Date.now() + CATALOG_TTL,
    fetchedAt,
  }

  return groupsByKey
}

function buildLdfDatasetName(path: string): string {
  const segments = path.split('/').filter(Boolean)
  const leaf = segments[segments.length - 1] ?? path
  return leaf
    .replace(/\s+/g, ' ')
    .replace(/\bvs\b/gi, 'vs')
    .trim()
}

/**
 * LDFLK renames folders between years ("Occupancy Rates by District" in 2019,
 * "Occupancy Rate by District" after; case flips such as "SLBFE registration
 * by …"). Variants of one dataset share a merge key so they become one entry
 * with `yearPaths`, instead of several entries with a year or two each.
 */
const LDFLK_PATH_MERGES: Record<string, string> = {
  // Same SLTDA table (Number of Rooms by district), renamed after 2019.
  'datasets/accommodation capacity by district': 'datasets/accommodations by district',
  // Same SLBFE registrations by district; 2020–2023 split by manpower level
  // and gender, 2024 by gender only. `Value` is the all-category total.
  'datasets/slbfe registration by district vs manpower level vs gender': 'datasets/slbfe registration by district',
}

function ldflkMergeKey(path: string): string {
  const key = path.toLowerCase().replace(/\s+/g, ' ').trim().replace(/\brates\b/g, 'rate')
  return LDFLK_PATH_MERGES[key] ?? key
}

async function fetchLdfCatalog(options: FetchOptions = {}): Promise<DatasetManifestEntry[]> {
  const forceRefresh = Boolean(options.forceRefresh)
  const cacheKey = 'ldflk-tree'
  const cached = getCached<LdfTreeResponse>(cacheKey, forceRefresh)
  const fetched = cached
    ? null
    : await getSnapshotOrLive<LdfTreeResponse>(LDFLK_GIT_TREE_SNAPSHOT_URL, LDFLK_GIT_TREE_URL, (d) => Array.isArray(d?.tree) && d.tree.length > 0, 'catalog-ldflk')
  const treeResponse = cached ?? fetched!.data
  if (fetched) {
    setCache(cacheKey, treeResponse, CATALOG_TTL)
    ldflkFetchedAt = fetched.fetchedAt
  }
  const fetchedAt = ldflkFetchedAt ?? new Date().toISOString()

  const pathMatches = treeResponse.tree
    .map((entry) => entry.path)
    .map((path) => {
      const match = path.match(/^data\/statistics\/(\d{4})\/(.+)\/data\.json$/)
      if (!match) return null
      return {
        year: Number(match[1]),
        path: match[2],
      }
    })
    .filter((entry): entry is { year: number; path: string } => entry !== null)

  // Group by merge key — aggregate split-year and renamed datasets into single entries.
  const grouped = new Map<string, Array<{ year: number; path: string }>>()
  pathMatches.forEach((match) => {
    const key = ldflkMergeKey(match.path)
    const existing = grouped.get(key) ?? []
    existing.push(match)
    grouped.set(key, existing)
  })

  return Array.from(grouped.values())
    .map((matches) => {
      const sorted = [...matches].sort((a, b) => a.year - b.year || a.path.localeCompare(b.path))
      // The most recent folder name is the canonical path; older names map by year.
      const path = sorted[sorted.length - 1].path
      const yearPaths: Record<number, string> = {}
      sorted.forEach(({ year, path: yearPath }) => {
        if (yearPath !== path && !sorted.some((m) => m.year === year && m.path === path)) yearPaths[year] = yearPath
      })
      return { path, yearPaths, years: sortYearsAscending(sorted.map((m) => m.year)) }
    })
    .sort((a, b) => a.path.localeCompare(b.path))
    .map(({ path, yearPaths, years }) => {
      const datasetName = buildLdfDatasetName(path)
      const level = inferLevelFromPath(path)
      const hasGeo = level === 'district' || level === 'province'
      const measure = resolveMeasure('', datasetName, [], { sourceId: 'ldflk' })
      const unit = legacyUnitFromMeasure(measure)
      return {
        id: `ldflk-${slugify(path)}`,
        name: datasetName,
        description: `${datasetName} from LDFLK.`,
        source: 'ldflk' as const,
        unit,
        measure,
        level,
        path,
        ...(Object.keys(yearPaths).length > 0 ? { yearPaths } : {}),
        years,
        metrics: ['Value'],
        defaultMetric: 'Value',
        hasGeo,
        hasTime: years.length > 1,
        latestObservation: String(years[years.length - 1]),
        fetchedAt,
        ...(unit ? { presentationChanges: [{ field: 'unit' as const, from: 'No source unit', to: unit, reason: 'Inferred from the dataset title; LDFLK tables carry no unit field.' }] } : {}),
        tags: [
          'live-catalog',
          level,
        ],
      }
    })
}

function formatNuuuwanDatasetName(group: NuuuwanGroup): string {
  const cat = normalizePresentationText(stripGluedFootnotes(group.category).replace(/\s+/g, ' ').trim())
  const baseLabel = normalizePresentationText(toTitleCase(stripGluedFootnotes(group.displayLabel ?? group.baseLabel)))
  // "Exports, % (Trade)": a comma, not a dash, joins the measure to the name.
  const measurePart = group.measureLabel ? `, ${group.measureLabel}` : ''

  if (!cat || cat === 'Uncategorized') {
    return group.level === 'national'
      ? `National indicators${measurePart} (${group.sourceId.toUpperCase()})`
      : baseLabel
  }

  const sameAsBase = baseLabel.toLowerCase() === toTitleCase(cat).toLowerCase()
  // A national group carries a displayLabel only when it is its category's sole
  // series (a headline indicator): name it by the series and its publisher.
  const soleSeries = group.level === 'national' && Boolean(group.displayLabel)
  if (group.level === 'national' && (sameAsBase || soleSeries)) {
    return `${baseLabel}${measurePart} (${group.sourceId.toUpperCase()})`
  }

  return `${baseLabel}${measurePart} (${cat})`
}

/** Notes for groups whose regional definition differs from the plain province/district. */
const NUUUWAN_GROUP_NOTES: Array<[RegExp, string]> = [
  [/electricity sales/i, 'CEB sales regions: Colombo City and LECO bulk supply are reported separately, so Western Province here excludes them.'],
]

function buildNuuuwanCatalogEntries(groupsByKey: Record<string, NuuuwanGroup>, fetchedAt: string): DatasetManifestEntry[] {
  return Object.values(groupsByKey)
    .sort((a, b) => a.category.localeCompare(b.category) || a.baseLabel.localeCompare(b.baseLabel) || a.key.localeCompare(b.key))
    .map((group) => {
      const entityKeys = Object.keys(group.valuesByLocation)
        .filter(isUsableSeriesEntityName)
        .sort((a, b) => a.localeCompare(b))
      const searchHints = entityKeys.map(normalizePresentationText).slice(0, MAX_SEARCH_HINTS)
      const rawUnit = canonicalUnitLabel(group.rawScale)
      const note = NUUUWAN_GROUP_NOTES.find(([re]) => re.test(`${group.category} ${group.baseLabel}`))?.[1]
      const baseDescription = group.category === 'Uncategorized'
        ? `${group.level} series from nuuuwan (${group.sourceId.toUpperCase()}).`
        : `${group.category} by ${group.level}.`

      return {
        id: `nuuuwan-group-${slugify(group.key)}`,
        name: formatNuuuwanDatasetName(group),
        description: note ? `${baseDescription} ${note}` : baseDescription,
        source: 'nuuuwan' as const,
        secondarySource: group.sourceId.toUpperCase(),
        unit: group.unit,
        measure: group.measure,
        level: group.level,
        path: `nuuuwan-group:${encodeURIComponent(group.key)}`,
        years: group.years,
        metrics: ['Value'],
        defaultMetric: 'Value',
        hasGeo: group.level === 'district' || group.level === 'province',
        hasTime: group.years.length > 1,
        ...(group.latestObservation ? { latestObservation: group.latestObservation } : {}),
        fetchedAt,
        searchHints,
        ...(rawUnit !== group.unit
          ? { presentationChanges: [{ field: 'unit' as const, from: group.rawScale.trim() || 'No source scale', to: group.unit || 'No unit', reason: 'Resolved the unit and magnitude from the source scale, series title and source conventions.' }] }
          : {}),
        tags: [
          'live-catalog',
          group.level,
          ...(group.years.length > 1 ? ['timeseries'] : []),
        ],
      }
    })
}

function isNuuuwanGroupPath(datasetPath: string): boolean {
  return datasetPath.startsWith('nuuuwan-group:')
}

function getNuuuwanGroupKey(datasetPath: string): string {
  return decodeURIComponent(datasetPath.replace('nuuuwan-group:', ''))
}

function isLegacyNuuuwanPath(datasetPath: string): boolean {
  return datasetPath.startsWith('nuuuwan:')
}

// ---- Local (curated) datasets — static files under public/data/local/ ----

function isLocalPath(datasetPath: string): boolean {
  return datasetPath.startsWith('local:')
}

function getLocalDatasetId(datasetPath: string): string {
  return datasetPath.replace('local:', '')
}

/** On-disk shape of public/data/local/{id}.json: location → year → metric → number. */
interface LocalDataFile {
  level: 'district' | 'province' | 'national'
  unit: string
  metrics?: string[]
  valuesByLocation: Record<string, Record<string, Record<string, number>>>
}

/** Normalized in-memory local dataset (analogue of NuuuwanGroup). */
interface LocalDataset {
  id: string
  level: 'district' | 'province' | 'national'
  unit: string
  metrics: string[]
  years: number[]
  valuesByLocation: Record<string, Record<number, Record<string, number>>>
}

let localCatalogCache: { entries: DatasetManifestEntry[]; expiresAt: number } | null = null

/** Reads the static local manifest; failures degrade to [] so they never break the live catalog. */
async function fetchLocalCatalog(options: FetchOptions = {}): Promise<DatasetManifestEntry[]> {
  const forceRefresh = Boolean(options.forceRefresh)
  if (!forceRefresh && localCatalogCache && Date.now() < localCatalogCache.expiresAt) {
    return localCatalogCache.entries
  }
  try {
    const { data } = await axios.get<DatasetManifestEntry[]>(LOCAL_MANIFEST_URL)
    if (!Array.isArray(data)) return []
    const entries: DatasetManifestEntry[] = data.map((entry) => {
      const years = Array.isArray(entry.years) ? sortYearsAscending(entry.years) : []
      const rawMetrics = entry.metrics && entry.metrics.length > 0 ? entry.metrics : ['Value']
      const metrics = rawMetrics.map(presentationMetricName)
      const rawUnit = entry.unit ?? ''
      // Curated measures come from the build script; resolve only if absent.
      const measure = entry.measure ?? resolveMeasure(rawUnit, entry.name, [], { sourceId: 'local' })
      const unit = legacyUnitFromMeasure(measure) || canonicalUnitLabel(rawUnit)
      const metricMeasures = Object.fromEntries(
        Object.entries(entry.metricMeasures ?? {}).map(([metric, spec]) => [presentationMetricName(metric), spec]),
      ) as Record<string, MeasureSpec>
      Object.entries(entry.metricUnits ?? {}).forEach(([metric, metricUnit]) => {
        const key = presentationMetricName(metric)
        if (!metricMeasures[key]) metricMeasures[key] = resolveMeasure(metricUnit, `${entry.name} ${metric}`, [], { sourceId: 'local' })
      })
      const metricUnits = Object.fromEntries(
        Object.entries(metricMeasures).map(([metric, spec]) => [metric, legacyUnitFromMeasure(spec)]),
      )
      const presentationChanges: DatasetPresentationChange[] = [
        ...(entry.presentationChanges ?? []),
        ...metricPresentationChanges(rawMetrics),
        ...(unit !== rawUnit ? [{ field: 'unit' as const, from: rawUnit, to: unit, reason: 'Canonicalized the source unit for consistent plotting and formatting.' }] : []),
      ]
      return {
        ...entry,
        source: 'local' as const,
        path: entry.path && entry.path.startsWith('local:') ? entry.path : `local:${entry.id}`,
        years,
        metrics,
        defaultMetric: presentationMetricName(entry.defaultMetric ?? rawMetrics[0]),
        unit,
        measure,
        ...(Object.keys(metricMeasures).length > 0 ? { metricMeasures, metricUnits } : {}),
        ...(presentationChanges.length > 0 ? { presentationChanges } : {}),
        ...(entry.latestObservation || years.length > 0
          ? { latestObservation: entry.latestObservation || String(years[years.length - 1]) }
          : {}),
        hasGeo: entry.level !== 'national',
        hasTime: entry.hasTime ?? years.length > 1,
      }
    })
    localCatalogCache = { entries, expiresAt: Date.now() + CATALOG_TTL }
    return entries
  } catch {
    return []
  }
}

async function fetchLocalDataset(id: string, options: FetchOptions = {}): Promise<LocalDataset | null> {
  const forceRefresh = Boolean(options.forceRefresh)
  const cacheKey = `local-data-${id}`
  const cached = getCached<LocalDataset>(cacheKey, forceRefresh)
  if (cached) return cached

  try {
    const { data } = await axios.get<LocalDataFile>(localDataUrl(id))
    if (!data || typeof data.valuesByLocation !== 'object') return null

    const yearsSet = new Set<number>()
    const valuesByLocation: Record<string, Record<number, Record<string, number>>> = {}
    for (const [location, byYearRaw] of Object.entries(data.valuesByLocation)) {
      // Curated files store canonical names; canonicalize anyway so a stale
      // file can never paint a region under a second spelling.
      const resolved = data.level === 'district'
        ? resolveRegion(location, 'district')
        : data.level === 'province' ? resolveRegion(location, 'province') : normalizePresentationText(location)
      if (!resolved || isTotalLabel(location)) continue
      const byYear: Record<number, Record<string, number>> = valuesByLocation[resolved] ?? {}
      for (const [yearKey, metricMap] of Object.entries(byYearRaw ?? {})) {
        const period = parsePeriodKey(yearKey)
        if (!period || !metricMap || typeof metricMap !== 'object') continue
        const cleaned: Record<string, number> = { ...(byYear[period.year] ?? {}) }
        for (const [metric, value] of Object.entries(metricMap)) {
          const num = parseNumericCell(value)
          if (num !== null) cleaned[metric] = num
        }
        if (Object.keys(cleaned).length > 0) {
          byYear[period.year] = cleaned
          yearsSet.add(period.year)
        }
      }
      if (Object.keys(byYear).length > 0) valuesByLocation[resolved] = byYear
    }

    const metrics = data.metrics && data.metrics.length > 0 ? data.metrics : ['Value']
    const dataset: LocalDataset = {
      id,
      level: data.level,
      unit: data.unit,
      metrics,
      years: sortYearsAscending(yearsSet),
      valuesByLocation,
    }
    setCache(cacheKey, dataset, CATALOG_TTL)
    return dataset
  } catch {
    return null
  }
}

function pickLocalMetric(ds: LocalDataset, requested?: string): string {
  if (requested) {
    const selected = ds.metrics.find((metric) => presentationMetricName(metric) === requested || metric === requested)
    if (selected) return selected
  }
  return ds.metrics[0] ?? 'Value'
}

function localMetricValue(byYear: Record<number, Record<string, number>> | undefined, year: number, metric: string): number | null {
  const value = byYear?.[year]?.[metric]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

interface NuuuwanTimeseries {
  source_id: string
  category: string
  sub_category: string
  scale: string
  unit: string
  frequency_name: string
  footnotes: Record<string, string>
  cleaned_data: Record<string, number>
}

const LEGACY_NUUUWAN_PROVINCES: string[] = [
  'Central', 'Eastern', 'North-Central', 'North-Western',
  'Northern', 'Sabaragamuwa', 'Southern', 'Uva', 'Western',
]

const LEGACY_NUUUWAN_REVENUE_CATEGORIES: string[] = [
  'Total Revenue',
  'Excise Duty on Liquor',
  'Stamp Duty',
  'Turnover Tax',
  'Licence Fee - Liquor',
  'Licence Fee - Vehicles',
  'Licence Fee - Others',
  'Profit and Dividends',
  'Other Revenue',
]

function buildLegacyNuuuwanUrl(category: string, province: string): string {
  const filename = `cbsl.Analysis of Revenue Collection of Provincial Councils-${category}-${province}.Annual.json`
  return `${NUUUWAN_BASE_URL}/${encodeURIComponent(filename)}`
}

async function fetchLegacyNuuuwanTimeseries(category: string, province: string, options: FetchOptions = {}): Promise<NuuuwanTimeseries | null> {
  const forceRefresh = Boolean(options.forceRefresh)
  const url = buildLegacyNuuuwanUrl(category, province)
  const cacheKey = `legacy-nuuuwan-${category}-${province}`
  const cached = getCached<NuuuwanTimeseries>(cacheKey, forceRefresh)
  if (cached) return cached

  try {
    const { data } = await axios.get<NuuuwanTimeseries>(url)
    setCache(cacheKey, data)
    return data
  } catch {
    return null
  }
}

async function fetchLegacyNuuuwanProvinceData(year: number, category: string, options: FetchOptions = {}): Promise<ProvinceData[]> {
  const results = await Promise.allSettled(
    LEGACY_NUUUWAN_PROVINCES.map(async (province) => {
      const timeseries = await fetchLegacyNuuuwanTimeseries(category, province, options)
      if (!timeseries) return null

      const raw = Object.entries(timeseries.cleaned_data ?? {})
        .find(([key]) => parsePeriodKey(key)?.year === year)?.[1]
      const value = parseNumericCell(raw)
      if (value === null) return null

      const normalized = normalizeProvince(province)
      return {
        name: normalized,
        province: normalized,
        value,
        originalName: province,
        originalProvince: province,
        originalValue: raw,
      } as ProvinceData
    }),
  )

  return results
    .filter((result): result is PromiseFulfilledResult<ProvinceData | null> => result.status === 'fulfilled')
    .map((result) => result.value)
    .filter((entry): entry is ProvinceData => entry !== null)
}

/**
 * Replace the raw upstream name with a short display label + parent category,
 * preserving the original (recoverable + still searchable via searchHints).
 */
function enrichDatasetName(entry: DatasetManifestEntry): DatasetManifestEntry {
  const { displayName, category, unit } = prettifyDatasetName(entry.name)
  // A resolved measure already accounts for units embedded in the title.
  const resolvedUnit = entry.measure ? entry.unit : (unit ?? entry.unit)
  const presentationChanges: DatasetPresentationChange[] = [
    ...(entry.presentationChanges ?? []),
    ...(displayName !== entry.name
      ? [{ field: 'title' as const, from: entry.name, to: displayName, reason: 'Simplified casing, source tags, or an embedded unit for a readable catalog title.' }]
      : []),
    ...(!entry.measure && unit && unit !== entry.unit
      ? [{ field: 'unit' as const, from: entry.unit, to: unit, reason: 'Moved an explicit unit out of the title so the map and plots format values correctly.' }]
      : []),
  ]
  if (displayName === entry.name && !category && resolvedUnit === entry.unit && presentationChanges.length === (entry.presentationChanges ?? []).length) return entry
  const searchHints = Array.from(new Set([...(entry.searchHints ?? []), entry.name]))
  return {
    ...entry,
    name: displayName,
    unit: resolvedUnit,
    originalName: entry.name,
    category,
    searchHints,
    ...(presentationChanges.length > 0 ? { presentationChanges } : {}),
  }
}

export async function fetchDatasetCatalog(options: FetchOptions = {}): Promise<DatasetManifestEntry[]> {
  const forceRefresh = Boolean(options.forceRefresh)
  const cachedManifest = getCached<DatasetManifestEntry[]>('dataset-catalog', forceRefresh)
  if (cachedManifest) {
    datasetManifestState = cachedManifest
    return cachedManifest
  }

  try {
    const [ldflkCatalog, nuuuwanGroups, localCatalog] = await Promise.all([
      fetchLdfCatalog(options),
      fetchNuuuwanGroups(options),
      fetchLocalCatalog(options),
    ])

    const nuuuwanCatalog = buildNuuuwanCatalogEntries(nuuuwanGroups, nuuuwanCatalogCache?.fetchedAt ?? new Date().toISOString())
    // Local (curated) entries first so they surface at the top of the catalog.
    const enriched = [...localCatalog, ...ldflkCatalog, ...nuuuwanCatalog].map(enrichDatasetName)
    // Reviewed data-quality register: purged datasets leave the catalog (and
    // are listed by getPurgedDatasets); other findings become presentation changes.
    const { manifest, purged } = applyCatalogQuality(enriched)
    const names = new Map(enriched.map((e) => [e.id, e.name]))
    purgedState = purged.map((entry) => ({ ...entry, name: names.get(entry.datasetId) ?? entry.datasetId }))

    datasetManifestState = manifest
    catalogLastSyncedAt = Date.now()
    catalogCounts = {
      total: manifest.length,
      ldflk: ldflkCatalog.length,
      nuuuwan: nuuuwanCatalog.length,
      local: localCatalog.length,
    }

    setCache('dataset-catalog', manifest, CATALOG_TTL)
    return manifest
  } catch {
    return datasetManifestState
  }
}

export interface PurgedDataset extends QualityEntry {
  /** Display name the dataset had before it was removed. */
  name: string
}

let purgedState: PurgedDataset[] = []

/** Datasets (or metrics) the data-quality register removed from the catalog, so nothing disappears silently. */
export function getPurgedDatasets(): PurgedDataset[] {
  return purgedState.map((p) => ({ ...p }))
}

export function getCatalogMeta() {
  return {
    lastSyncedAt: catalogLastSyncedAt,
    counts: catalogCounts,
  }
}

function findManifestEntry(datasetId: string): DatasetManifestEntry | undefined {
  return datasetManifestState.find((entry) => entry.id === datasetId)
}

function findManifestEntryByPath(datasetPath: string, year: number): DatasetManifestEntry | undefined {
  return datasetManifestState.find((entry) => entry.path === datasetPath && entry.years.includes(year))
    ?? datasetManifestState.find((entry) => entry.path === datasetPath)
}

function resolveDatasetPath(year: number, datasetPath: string): string {
  if (isNuuuwanGroupPath(datasetPath) || isLegacyNuuuwanPath(datasetPath) || isLocalPath(datasetPath)) {
    return datasetPath
  }

  const match = datasetManifestState.find((entry) => entry.path === datasetPath && entry.years.includes(year))
  if (match?.yearPaths?.[year]) {
    return match.yearPaths[year]
  }
  return match?.path ?? datasetPath
}

function getRequestedMetric(datasetId: string, year: number, valueColumn?: string): string | undefined {
  if (valueColumn) return valueColumn
  return getDefaultMetricForYear(datasetId, year) || undefined
}

export function getMetricsForYear(datasetId: string, year: number): string[] {
  const entry = findManifestEntry(datasetId)
  if (!entry) return []
  return entry.yearMetrics?.[year] ?? entry.metrics
}

export function getDefaultMetricForYear(datasetId: string, year: number): string {
  const entry = findManifestEntry(datasetId)
  if (!entry) return ''
  return entry.yearDefaultMetric?.[year] ?? entry.defaultMetric
}

// ---------------------------------------------------------------------------
// LDFLK tables → region rows
// ---------------------------------------------------------------------------

/**
 * Column holding region names: the header says so ("District", "Province"),
 * or failing that the first column whose labels mostly resolve to regions of
 * that level ("Region" holding "Western Province", …). A header match still
 * has to resolve: SLTDA's "Province" column of resort regions ("South
 * Coast", "Ancient Cities") is not a province column.
 */
function findRegionColumn(tabular: TabularData, level: GeoLevel): number {
  const headerMatches = tabular.columns
    .map((column, index) => ({ lower: column.toLowerCase(), index }))
    .filter(({ lower }) => lower.includes(level) && !lower.includes('electoral'))
    .map(({ index }) => index)
  const candidates = headerMatches.length > 0 ? headerMatches : tabular.columns.map((_, index) => index)
  for (const index of candidates) {
    const labels = tabular.rows
      .map((row) => row[index])
      .filter((v): v is string => typeof v === 'string' && v.trim() !== '' && !isTotalLabel(v))
    if (labels.length === 0) continue
    const resolved = labels.filter((label) => resolveRegion(label, level) !== null).length
    if (resolved / labels.length >= 0.6) return index
  }
  return -1
}

const TOTAL_COLUMN_RE = /^(?:grand\s+)?total\b|\btotal$/i

/**
 * Which numeric columns make up the requested metric. A named metric picks
 * its column(s). LDFLK's synthetic `Value` resolves to a "Total" column if
 * the table has one, else its only numeric column, else — for additive
 * measures — the sum of the published count columns (SLBFE: all manpower ×
 * gender categories), else the first numeric column. Columns that are zero
 * in every row are unpublished placeholders and never count.
 */
function pickValueColumns(tabular: TabularData, regionColumn: number, requestedMetric: string | undefined, additive: boolean): number[] {
  const requested = getMetricColumnIndices(tabular.columns, requestedMetric)
  if (requested.length > 0) return requested

  const rows = tabular.rows
  const numeric = tabular.columns
    .map((_, index) => index)
    .filter((index) => index !== regionColumn)
    .filter((index) => rows.filter((row) => parseNumericCell(row[index]) !== null).length >= Math.max(1, rows.length * 0.5))
  const published = numeric.filter((index) => rows.some((row) => {
    const v = parseNumericCell(row[index])
    return v !== null && v !== 0
  }))
  const total = published.find((index) => TOTAL_COLUMN_RE.test(tabular.columns[index].trim()))
  if (total !== undefined) return [total]
  if (published.length <= 1) return published
  if (additive) {
    const summable = published.filter((index) => resolveMeasure('', tabular.columns[index]).additive)
    return summable.length > 0 ? summable : [published[0]]
  }
  return [published[0]]
}

interface RegionRow {
  region: string
  raw: string
  value: number
  originalValue: unknown
  sourceValues: number[]
}

function extractRegionRows(
  tabular: TabularData,
  level: GeoLevel,
  requestedMetric: string | undefined,
  additive: boolean,
  diagnosticsKey: string,
): RegionRow[] {
  const regionColumn = findRegionColumn(tabular, level)
  if (regionColumn === -1) return []
  const valueColumns = pickValueColumns(tabular, regionColumn, requestedMetric, additive)
  if (valueColumns.length === 0) return []

  const diagnostics = { dropped: [] as string[], totals: [] as string[] }
  const byRegion = new Map<string, RegionRow>()
  tabular.rows.forEach((row) => {
    const label = row[regionColumn]
    if (typeof label !== 'string' || !label.trim()) return
    if (isTotalLabel(label)) { diagnostics.totals.push(label); return }
    const region = resolveRegion(label, level)
    if (!region) { diagnostics.dropped.push(label); return }
    const cells = valueColumns.map((index) => parseNumericCell(row[index]))
    const present = cells.filter((v): v is number => v !== null)
    if (present.length === 0) return
    const value = present.reduce((sum, v) => sum + v, 0)
    const originalValue = valueColumns.length > 1 ? valueColumns.map((index) => row[index]) : row[valueColumns[0]]
    const existing = byRegion.get(region)
    if (existing) {
      // Several rows for one region (police divisions, spelling variants):
      // counts add up; for rates the first published row stands.
      if (additive) {
        existing.value += value
        existing.sourceValues.push(...present)
      }
      return
    }
    byRegion.set(region, { region, raw: label, value, originalValue, sourceValues: present })
  })
  if (diagnostics.dropped.length || diagnostics.totals.length) parseDiagnostics.set(diagnosticsKey, diagnostics)
  return Array.from(byRegion.values())
}

export async function fetchDataset(year: number, datasetPath: string, options: FetchOptions = {}): Promise<TabularData> {
  const forceRefresh = Boolean(options.forceRefresh)

  if (isLocalPath(datasetPath)) {
    const ds = await fetchLocalDataset(getLocalDatasetId(datasetPath), options)
    if (!ds) return { columns: ['Location', 'Value'], rows: [] }
    const columns = ['Location', ...ds.metrics.map(presentationMetricName)]
    const rows = Object.entries(ds.valuesByLocation)
      .map(([location, byYear]) => [location, ...ds.metrics.map((m) => localMetricValue(byYear, year, m))])
      .filter((row) => row.slice(1).some((v) => v !== null))
    return { columns, rows }
  }

  if (isNuuuwanGroupPath(datasetPath)) {
    const key = getNuuuwanGroupKey(datasetPath)
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group) {
      return { columns: ['Location', 'Value'], rows: [] }
    }

    const rows = Object.entries(group.valuesByLocation)
      .map(([location, values]) => [location, values[year] ?? null])
      .filter((row) => row[1] !== null)

    return {
      columns: ['Location', 'Value'],
      rows,
    }
  }

  if (isLegacyNuuuwanPath(datasetPath)) {
    const category = LEGACY_NUUUWAN_REVENUE_CATEGORIES[0]
    const provinceRows = await fetchLegacyNuuuwanProvinceData(year, category, options)
    return {
      columns: ['Province', category],
      rows: provinceRows.map((row) => [row.name, row.value]),
    }
  }

  const resolvedPath = resolveDatasetPath(year, datasetPath)
  const cacheKey = `dataset-${year}-${resolvedPath}`
  const cached = getCached<TabularData>(cacheKey, forceRefresh)
  if (cached) return cached

  const url = `${BASE_URL}/${year}/${resolvedPath}/data.json`
  const { data } = await axios.get<TabularData>(url)
  const presented = normalizeTabularPresentation(data)
  setCache(cacheKey, presented)
  return presented
}

/** One year's district rows, with region-years the data-quality register withholds removed. */
export async function fetchDistrictData(
  year: number,
  datasetPath: string,
  valueColumn?: string,
  options: FetchOptions = {},
): Promise<DistrictData[]> {
  const rows = await fetchDistrictRows(year, datasetPath, valueColumn, options)
  const entry = findManifestEntryByPath(datasetPath, year)
  return withholdRows(entry?.id, valueColumn || entry?.defaultMetric, year, rows, (row) => row.district)
}

async function fetchDistrictRows(
  year: number,
  datasetPath: string,
  valueColumn?: string,
  options: FetchOptions = {},
): Promise<DistrictData[]> {
  if (isLocalPath(datasetPath)) {
    const ds = await fetchLocalDataset(getLocalDatasetId(datasetPath), options)
    if (!ds || ds.level !== 'district') return []
    const metric = pickLocalMetric(ds, valueColumn)
    return Object.entries(ds.valuesByLocation).flatMap(([name, byYear]) => {
      const value = localMetricValue(byYear, year, metric)
      if (value === null) return []
      return [{
        name,
        district: name,
        value,
        originalName: name,
        originalDistrict: name,
        originalValue: byYear[year]?.[metric],
      } as DistrictData]
    })
  }

  if (isNuuuwanGroupPath(datasetPath)) {
    const key = getNuuuwanGroupKey(datasetPath)
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group || group.level !== 'district') {
      return []
    }

    return Object.entries(group.valuesByLocation).flatMap(([districtName, values]) => {
      const value = values[year]
      if (typeof value !== 'number' || !Number.isFinite(value)) return []
      return [{
        name: districtName,
        district: districtName,
        value,
        originalName: districtName,
        originalDistrict: districtName,
        originalValue: value,
      }]
    })
  }

  if (isLegacyNuuuwanPath(datasetPath)) {
    return []
  }

  const tabular = await fetchDataset(year, datasetPath, options)
  const dataset = findManifestEntryByPath(datasetPath, year)
  const requestedMetric = getRequestedMetric(dataset?.id ?? '', year, valueColumn)
  const rows = extractRegionRows(tabular, 'district', requestedMetric, dataset?.measure?.additive ?? true, `${datasetPath}@${year}`)
  refineSourceDecimals(dataset, rows.flatMap((row) => row.sourceValues))

  return rows.map((row) => ({
    name: row.region,
    district: row.region,
    value: row.value,
    originalName: row.raw,
    originalDistrict: row.raw,
    originalValue: row.originalValue,
  } as DistrictData))
}

/** One year's province rows, with region-years the data-quality register withholds removed. */
export async function fetchProvinceData(
  year: number,
  datasetPath: string,
  valueColumn?: string,
  options: FetchOptions = {},
): Promise<ProvinceData[]> {
  const rows = await fetchProvinceRows(year, datasetPath, valueColumn, options)
  const entry = findManifestEntryByPath(datasetPath, year)
  return withholdRows(entry?.id, valueColumn || entry?.defaultMetric, year, rows, (row) => row.province)
}

async function fetchProvinceRows(
  year: number,
  datasetPath: string,
  valueColumn?: string,
  options: FetchOptions = {},
): Promise<ProvinceData[]> {
  if (isLocalPath(datasetPath)) {
    const ds = await fetchLocalDataset(getLocalDatasetId(datasetPath), options)
    if (!ds || ds.level !== 'province') return []
    const metric = pickLocalMetric(ds, valueColumn)
    return Object.entries(ds.valuesByLocation).flatMap(([province, byYear]) => {
      const value = localMetricValue(byYear, year, metric)
      if (value === null) return []
      return [{
        // originalName is what the province choropleth joins on (geojson uses
        // the canonical "<X> Province" form), so emit the normalized name.
        name: province,
        province,
        value,
        originalName: province,
        originalProvince: province,
        originalValue: byYear[year]?.[metric],
      } as ProvinceData]
    })
  }

  if (isNuuuwanGroupPath(datasetPath)) {
    const key = getNuuuwanGroupKey(datasetPath)
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group || group.level !== 'province') {
      return []
    }

    return Object.entries(group.valuesByLocation).flatMap(([provinceName, values]) => {
      const value = values[year]
      if (typeof value !== 'number' || !Number.isFinite(value)) return []
      return [{
        name: provinceName,
        province: provinceName,
        value,
        originalName: provinceName,
        originalProvince: provinceName,
        originalValue: value,
      }]
    })
  }

  if (isLegacyNuuuwanPath(datasetPath)) {
    const category = valueColumn || LEGACY_NUUUWAN_REVENUE_CATEGORIES[0]
    return fetchLegacyNuuuwanProvinceData(year, category, options)
  }

  const tabular = await fetchDataset(year, datasetPath, options)
  const dataset = findManifestEntryByPath(datasetPath, year)
  const requestedMetric = getRequestedMetric(dataset?.id ?? '', year, valueColumn)
  const rows = extractRegionRows(tabular, 'province', requestedMetric, dataset?.measure?.additive ?? true, `${datasetPath}@${year}`)
  refineSourceDecimals(dataset, rows.flatMap((row) => row.sourceValues))

  return rows.map((row) => ({
    name: row.region,
    province: row.region,
    value: row.value,
    originalName: row.raw,
    originalProvince: row.raw,
    originalValue: row.originalValue,
  } as ProvinceData))
}

export interface DatasetSeriesPoint {
  name: string
  values: Record<number, number>
}

/** Every region's series, with region-years the data-quality register withholds removed. */
export async function fetchDatasetSeries(
  datasetId: string,
  metric?: string,
  options: FetchOptions = {},
): Promise<DatasetSeriesPoint[]> {
  const dataset = findManifestEntry(datasetId)
  if (!dataset) return []
  const points = await fetchSeriesPoints(dataset, metric, options)
  return withholdSeries(datasetId, metric || dataset.defaultMetric, points)
}

async function fetchSeriesPoints(
  dataset: DatasetManifestEntry,
  metric: string | undefined,
  options: FetchOptions,
): Promise<DatasetSeriesPoint[]> {

  if (isLocalPath(dataset.path)) {
    const ds = await fetchLocalDataset(getLocalDatasetId(dataset.path), options)
    if (!ds) return []
    const m = pickLocalMetric(ds, metric)
    return Object.entries(ds.valuesByLocation).flatMap(([name, byYear]) => {
      const values: Record<number, number> = {}
      Object.keys(byYear).map(Number).forEach((year) => {
        const value = localMetricValue(byYear, year, m)
        if (value !== null) values[year] = value
      })
      return Object.keys(values).length > 0 ? [{ name: normalizePresentationText(name), values }] : []
    })
  }

  if (isNuuuwanGroupPath(dataset.path)) {
    const key = getNuuuwanGroupKey(dataset.path)
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group) return []

    return Object.entries(group.valuesByLocation)
      .filter(([name]) => isUsableSeriesEntityName(name))
      .map(([name, values]) => ({ name: normalizePresentationText(name), values }))
  }

  const byName = new Map<string, DatasetSeriesPoint>()

  const yearRows = await mapWithConcurrency(dataset.years, SERIES_FETCH_CONCURRENCY, async (year) => {
      if (dataset.level === 'district') {
        const rows = await fetchDistrictData(year, dataset.path, metric, options)
        return { year, rows }
      }

      if (dataset.level === 'province') {
        const rows = await fetchProvinceData(year, dataset.path, metric, options)
        return { year, rows }
      }

      const tabular = await fetchDataset(year, dataset.path, options)
      const rows = seriesRowsFromTable(tabular.columns, tabular.rows, dataset.measure?.currency)

      return { year, rows }
    },
  )

  yearRows.forEach(({ year, rows }) => {
    rows.forEach((row) => {
      const existing = byName.get(row.name) ?? { name: row.name, values: {} }
      existing.values[year] = row.value
      byName.set(row.name, existing)
    })
  })

  return Array.from(byName.values())
}

const LABEL_COLUMN_RE = /district|province|name|category|item|indicator/i
const VALUE_COLUMN_RE = /value|total|count|number|amount|index/i
const USD_COLUMN_RE = /us\s*\$|\busd\b/i
const RS_COLUMN_RE = /\brs\b|\blkr\b|rupees?/i

/**
 * One year of a national table as named values.
 *
 * Long tables name each row in a label column. Wide tables publish one row
 * whose columns are the series ("Male", "Female"): each column is a series.
 * A wide table that states its figures in two currencies keeps one of them
 * (the dataset's, else rupees) so one chart never mixes units.
 */
export function seriesRowsFromTable(
  columns: string[],
  tableRows: unknown[][],
  currency?: 'Rs' | 'US$',
): Array<{ name: string; value: number }> {
  const isNumericColumn = (index: number) => tableRows.every((row) => parseNumericCell(row[index]) !== null)
  const keep = (row: { name: string; value: number | null }): row is { name: string; value: number } =>
    Boolean(row.name.trim()) && row.value !== null && !isTotalLabel(row.name)

  if (tableRows.length === 1 && columns.length > 0 && columns.every((_, index) => isNumericColumn(index))) {
    const usd = columns.filter((c) => USD_COLUMN_RE.test(c))
    const rs = columns.filter((c) => RS_COLUMN_RE.test(c) && !USD_COLUMN_RE.test(c))
    const wanted = usd.length > 0 && rs.length > 0 ? new Set(currency === 'US$' ? usd : rs) : null
    return columns
      .map((name, index) => ({ name, value: parseNumericCell(tableRows[0][index]) }))
      .filter((row) => !wanted || wanted.has(row.name))
      .filter(keep)
  }

  // A numbered first column ("Ref. No.") is not a label: prefer a named label column, then the first text column.
  const keyword = columns.findIndex((column) => LABEL_COLUMN_RE.test(column))
  const firstText = columns.findIndex((_, index) => !isNumericColumn(index))
  const labelIndex = keyword !== -1 ? keyword : firstText !== -1 ? firstText : 0
  const named = columns.findIndex((column, index) => index !== labelIndex && VALUE_COLUMN_RE.test(column))
  const valueIndex = named !== -1 ? named : Math.max(1, columns.length - 1)

  return tableRows
    .filter((row) => row[labelIndex] !== undefined && row[labelIndex] !== null)
    .map((row) => ({ name: String(row[labelIndex]), value: parseNumericCell(row[valueIndex]) }))
    .filter(keep)
}

export async function inferDatasetLevel(year: number, datasetPath: string, options: FetchOptions = {}): Promise<'district' | 'province' | 'national'> {
  if (isLocalPath(datasetPath)) {
    const ds = await fetchLocalDataset(getLocalDatasetId(datasetPath), options)
    return ds?.level ?? 'national'
  }

  if (isNuuuwanGroupPath(datasetPath)) {
    const key = getNuuuwanGroupKey(datasetPath)
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group) return 'national'
    return group.level
  }

  if (isLegacyNuuuwanPath(datasetPath)) {
    return 'province'
  }

  const dataset = await fetchDataset(year, datasetPath, options)
  return inferTabularLevel(dataset.columns)
}
