/** nuuuwan's all.json (CBSL and other series) parsed into region and national groups, one group per dataset. */
import type { MeasureSpec } from '@/types'
import {
  dropLeadingZeroRun,
  hasMeaningfulZero,
  isCumulativeWithinYear,
  legacyUnitFromMeasure,
  measureShortLabel,
  measureSignature,
  mergeMeasures,
  parseNumericCell,
  parsePeriodKey,
  requiresYearEnd,
  inferMeasure,
  rollupToAnnual,
  type PeriodKey,
} from '@/lib/measure'
import { regionAliasKeys, resolveDistrict, resolveProvince } from '@/lib/regions'
import {
  CATALOG_TTL,
  PUBLIC_BASE_PATH,
  getCached,
  getSnapshotOrLive,
  parseDiagnostics,
  setCache,
  slugify,
  sortYearsAscending,
} from './shared'
import type { FetchOptions, GeoLevel } from './types'

const NUUUWAN_ALL_URL = 'https://raw.githubusercontent.com/nuuuwan/lanka_data_timeseries/data/all.json'
/** Same-origin snapshot, refreshed daily by .github/workflows/data-refresh.yml (scripts/pipeline); the live file is the fallback. */
const NUUUWAN_ALL_SNAPSHOT_URL = `${PUBLIC_BASE_PATH}/data/snapshots/nuuuwan-all.json`

/**
 * What became of each raw nuuuwan series, keyed like `placeholderZeros` (several
 * raw rows share a key when CBSL publishes one series at several frequencies).
 * `groups` are the groups the rows joined; `dropped` counts rows left out of
 * every group, by rule. Read by scripts/build-source-inventory.mjs for the Sources tab.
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
 * Find the region a nuuuwan/CBSL `sub_category` is about: last ("Paddy
 * Production - Southern", "Number of Banks BATTICOLOA") or a middle segment
 * ("Road Kilometerage-Kandy-Class C"). The remaining words become the group's
 * base label so all regions of one measure share a dataset.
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

  // Middle segment: exactly one hyphen-delimited segment (or two adjacent, "North-Western") is a region; the first is the title.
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

interface NuuuwanRawSeries {
  source_id?: string
  category?: string
  sub_category?: string
  scale?: string
  cleaned_data?: Record<string, number>
}

export interface NuuuwanGroup {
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

/** When the groups last served were pulled upstream (null before the first fetch). */
export function nuuuwanGroupsFetchedAt(): string | null {
  return nuuuwanCatalogCache?.fetchedAt ?? null
}

/** Normalizes CBSL categories; empty or literal "()" collapse to Uncategorized for grouping. */
function sanitizeNuuuwanCategory(raw: string | undefined): string {
  const t = (raw ?? '').replace(/\s+/g, ' ').trim()
  if (!t || t === '()' || t === '(' || t === ')') return 'Uncategorized'
  return t
}

export function isUsableSeriesEntityName(name: string): boolean {
  const t = name.trim()
  if (!t) return false
  const lower = t.toLowerCase()
  if (lower === '()' || lower === '(' || lower === ')') return false
  return true
}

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
 * collected" run, resolve the measure, then roll sub-annual observations up to
 * one value per year (flows sum complete years, stocks take the last value,
 * rates/indices the mean of a complete year).
 *
 * Leading zeros are decided (and reported in `getParseDiagnostics`) by:
 *   - siblings, for a series in a region group (`siblingsShowZero`): if any is
 *     all zeros or has a zero after its first non-zero value, zero is real (no
 *     expressway in Kilinochchi) and stays; otherwise placeholders (Northern/
 *     Eastern provincial councils before 2007, road km before 2008);
 *   - own shape, outside a region group (`siblingsShowZero` undefined): dropped
 *     when it steps in (A/L candidates 0 → 203,688), kept when it ramps up from
 *     zero (mobile subscriptions, coal's share of generation).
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
  const measure = inferMeasure(parsedSeries.scale, subCategory, entries.map(([, v]) => v), { category, sourceId, cumulative })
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
  // CBSL publishes one entity at several frequencies ("Total Tourist Arrivals"): merge per year, published annual values winning over rolled-up ones.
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

/** A forced refresh that finished this recently is fresh enough: one reload asks for the groups several times. */
const REFRESH_REUSE_MS = 5000
let groupsInFlight: Promise<Record<string, NuuuwanGroup>> | null = null
let groupsRefreshedAt = 0

export function fetchNuuuwanGroups(options: FetchOptions = {}): Promise<Record<string, NuuuwanGroup>> {
  const forceRefresh = Boolean(options.forceRefresh)
  if (nuuuwanCatalogCache && Date.now() < nuuuwanCatalogCache.expiresAt && (!forceRefresh || Date.now() - groupsRefreshedAt < REFRESH_REUSE_MS)) {
    return Promise.resolve(nuuuwanCatalogCache.groupsByKey)
  }
  if (groupsInFlight) return groupsInFlight
  groupsInFlight = loadNuuuwanGroups(forceRefresh)
    .then((groups) => {
      groupsRefreshedAt = Date.now()
      return groups
    })
    .finally(() => {
      groupsInFlight = null
    })
  return groupsInFlight
}

async function loadNuuuwanGroups(forceRefresh: boolean): Promise<Record<string, NuuuwanGroup>> {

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
    // Members whose measure disagrees with the group, and groups naming a single region ("… Price Index for Lands - Colombo"), are national series: hand them to the national pass.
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

  // Second pass: national series, one group per (source, category), split by measure when a category mixes units (Tourism: arrivals, US$ earnings, y-o-y %) so each dataset has one unit.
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
    // A one-series category (Total Tourist Arrivals) is a headline indicator: a one-line dataset named after the series.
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
