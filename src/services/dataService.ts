import axios from 'axios'
import type {
  TabularData,
  DistrictData,
  ProvinceData,
  DatasetManifestEntry,
  DatasetPresentationChange,
} from '@/types'
import { normalizeUnitLabel } from '@/lib/formatDataValue'
import { prettifyDatasetName } from '@/lib/datasetNaming'
import { normalizePresentationText } from '@/lib/presentationText'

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
const getSnapshotOrLive = async <T>(snapshotUrl: string, liveUrl: string, isUsable: (data: T) => boolean): Promise<T> => {
  try {
    const { data } = await axios.get<T>(snapshotUrl)
    if (isUsable(data)) return data
  } catch {
    // fall through to the live upstream
  }
  return (await axios.get<T>(liveUrl)).data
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

const DISTRICT_NAME_MAP: Record<string, string> = {
  amparai: 'Ampara',
  colombo: 'Colombo',
  gampaha: 'Gampaha',
  kalutara: 'Kalutara',
  kandy: 'Kandy',
  matale: 'Matale',
  'nuwara eliya': 'Nuwara Eliya',
  galle: 'Galle',
  matara: 'Matara',
  hambantota: 'Hambantota',
  jaffna: 'Jaffna',
  kilinochchi: 'Kilinochchi',
  mannar: 'Mannar',
  vavuniya: 'Vavuniya',
  mullative: 'Mullaitivu',
  mullativu: 'Mullaitivu',
  mullaitivu: 'Mullaitivu',
  batticaloa: 'Batticaloa',
  ampara: 'Ampara',
  trincomalee: 'Trincomalee',
  kurunegala: 'Kurunegala',
  puttalam: 'Puttalam',
  puttalum: 'Puttalam',
  anuradhapura: 'Anuradhapura',
  polonnaruwa: 'Polonnaruwa',
  badulla: 'Badulla',
  monaragala: 'Moneragala',
  ratnapura: 'Ratnapura',
  rathnapura: 'Ratnapura',
  kegalle: 'Kegalle',
  // data.gov.lk spelling typos seen across local datasets (population/literacy/road-accidents).
  vavunia: 'Vavuniya',
  kurunagala: 'Kurunegala',
  polannaruwa: 'Polonnaruwa',
  mullativ: 'Mullaitivu',
  mulllativu: 'Mullaitivu',
  // Crime dataset labels rows by police division, not district — canonicalize the
  // multi-division headers so the choropleth join finds the parent district.
  // (Intentionally NOT mapping "Chilaw": it is a genuine former census district in
  //  population-by-district-census, distinct from Puttalam, with no modern polygon.)
  'colombo mt. laviniya, nugegoda': 'Colombo',
  'kegalle (kegalle, sithawakapura0': 'Kegalle',
}

export function normalizeDistrict(name: string): string {
  const displayName = normalizePresentationText(name)
  const lower = displayName.toLowerCase().replace(/district\s*$/i, '').trim()
  return DISTRICT_NAME_MAP[lower] || displayName
}

const PROVINCE_NAME_MAP: Record<string, string> = {
  western: 'Western Province',
  central: 'Central Province',
  southern: 'Southern Province',
  northern: 'Northern Province',
  nothern: 'Northern Province',
  eastern: 'Eastern Province',
  'north western': 'North Western Province',
  'north central': 'North Central Province',
  'north-western': 'North Western Province',
  'north-central': 'North Central Province',
  uva: 'Uva Province',
  sabaragamuwa: 'Sabaragamuwa Province',
}

export function normalizeProvince(name: string): string {
  const displayName = normalizePresentationText(name)
  const lower = displayName.toLowerCase().replace(/province\s*$/i, '').trim()
  return PROVINCE_NAME_MAP[lower] || displayName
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

const CANONICAL_PROVINCE_ALIASES: Array<{ alias: string; canonical: string }> = [
  { alias: 'western', canonical: 'Western Province' },
  { alias: 'central', canonical: 'Central Province' },
  { alias: 'southern', canonical: 'Southern Province' },
  { alias: 'northern', canonical: 'Northern Province' },
  { alias: 'eastern', canonical: 'Eastern Province' },
  { alias: 'north western', canonical: 'North Western Province' },
  { alias: 'north-western', canonical: 'North Western Province' },
  { alias: 'north central', canonical: 'North Central Province' },
  { alias: 'north-central', canonical: 'North Central Province' },
  { alias: 'uva', canonical: 'Uva Province' },
  { alias: 'sabaragamuwa', canonical: 'Sabaragamuwa Province' },
]

const CANONICAL_DISTRICT_ALIASES: Array<{ alias: string; canonical: string }> = Object.entries(DISTRICT_NAME_MAP)
  .map(([alias, canonical]) => ({ alias, canonical }))

const LOCATION_ALIASES = [
  ...CANONICAL_PROVINCE_ALIASES.map((entry) => ({ ...entry, level: 'province' as const })),
  ...CANONICAL_DISTRICT_ALIASES.map((entry) => ({ ...entry, level: 'district' as const })),
]
  .sort((a, b) => b.alias.length - a.alias.length)

interface ResolvedLocation {
  level: 'province' | 'district'
  canonicalName: string
  baseLabel: string
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function resolveLocationInSubCategory(subCategory: string): ResolvedLocation | null {
  const normalized = normalizeLocationToken(subCategory)

  for (const alias of LOCATION_ALIASES) {
    const normalizedAlias = normalizeLocationToken(alias.alias)
    const tailPattern = new RegExp(`(?:^|\\s|-)${escapeRegExp(normalizedAlias)}$`, 'i')
    if (!tailPattern.test(normalized)) {
      continue
    }

    const baseLabel = normalized
      .replace(tailPattern, '')
      .replace(/[-\s]+$/g, '')
      .trim()

    if (!baseLabel) {
      return null
    }

    return {
      level: alias.level,
      canonicalName: alias.level === 'province'
        ? normalizeProvince(alias.canonical)
        : normalizeDistrict(alias.canonical),
      baseLabel,
    }
  }

  return null
}

function toTitleCase(value: string): string {
  return value
    .split(/\s+/)
    .map((part) => {
      if (!part) return part
      if (part.length <= 2) return part.toUpperCase()
      return part[0].toUpperCase() + part.slice(1).toLowerCase()
    })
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

/**
 * LDFLK datasets are discovered from the git tree (paths only), so the real
 * value column / unit isn't known until a dataset is opened. Infer a sensible,
 * conservative unit from the dataset name so the legend, tooltips, and sidebar
 * show a real unit instead of nothing.
 *
 * We deliberately never guess a *magnitude* (Mn./Bn.) for currency: guessing a
 * scale would risk silently multiplying values during compact display. Currency
 * is labelled "Rs" with no scale, so values render exactly as stored.
 * Unknowns return '' (treated as no-unit), which is cleaner than the old
 * placeholder 'value'.
 */
function inferLdflkUnit(name: string): string {
  const n = name.toLowerCase()
  if (/\b(?:us\$?|usd)\s*(?:million|mn\.?)\b/i.test(name)) return 'US$ Mn'
  if (/\b(?:rs\.?|lkr|slrs?)\s*(?:million|mn\.?)\b/i.test(name)) return 'Rs. Mn'
  if (n.includes('%') || /\b(rate|ratio|occupancy|percentage|percent)\b/.test(n)) return '%'
  if (/\bindex\b/.test(n)) return 'index'
  if (/\bper capita\b/.test(n)) return 'per capita'
  if (/\b(rooms?|accommodation|accommodations)\b/.test(n)) return 'rooms'
  if (/\b(registration|registrations|registered)\b/.test(n)) return 'registrations'
  if (/\b(population|persons?|people|inhabitants?)\b/.test(n)) return 'persons'
  if (/\b(students?|enrol|enrolment|enrollment)\b/.test(n)) return 'students'
  if (/\b(revenue|income|expenditure|gdp|gnp|turnover|salary|salaries|wages?|earnings|loans?|deposits?|rupees?|lkr|rs)\b/.test(n)) return 'Rs'
  if (/\b(tonnes?|tons?|metric tons?|mt)\b/.test(n)) return 'tonnes'
  if (/\b(hectares?|ha|acres?)\b/.test(n)) return 'ha'
  return ''
}

function isAggregateRow(name: string): boolean {
  const normalized = name.toLowerCase().trim()
  return normalized === 'total' || normalized === 'all' || normalized === 'sri lanka'
}

function normalizeMetricName(metric: string): string {
  return metric
    .toLowerCase()
    .replace(/[%()&]/g, ' ')
    .replace(/housekeeping assistance/g, 'housekeeping assistants')
    .replace(/housekeeping/g, 'housekeeping')
    .replace(/other female/g, 'others')
    .replace(/other male/g, 'others')
    .replace(/others/g, 'others')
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
  const normalizedMatches = columns
    .map((column, index) => ({ column, index, normalized: normalizeMetricName(column) }))
    .filter(({ normalized }) => normalized === normalizedTarget)
    .map(({ index }) => index)

  return normalizedMatches
}

function getNumericValue(row: unknown[], columnIndices: number[], fallbackIndex: number): number {
  const resolvedIndices = columnIndices.length > 0 ? columnIndices : [fallbackIndex]
  return resolvedIndices.reduce((sum, index) => sum + (Number(row[index]) || 0), 0)
}

function inferTabularLevel(columns: string[]): 'district' | 'province' | 'national' {
  const lower = columns.map((column) => column.toLowerCase())
  const hasDistrict = lower.some((column) => column.includes('district') && !column.includes('electoral'))
  if (hasDistrict) return 'district'
  const hasProvince = lower.some((column) => column.includes('province'))
  if (hasProvince) return 'province'
  return 'national'
}

const FALLBACK_DATASET_MANIFEST: DatasetManifestEntry[] = [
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
]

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
  level: 'district' | 'province' | 'national'
  unit: string
  years: number[]
  valuesByLocation: Record<string, Record<number, number>>
}

interface NuuuwanCatalogCache {
  groupsByKey: Record<string, NuuuwanGroup>
  expiresAt: number
}

let nuuuwanCatalogCache: NuuuwanCatalogCache | null = null

function sortYearsAscending(values: Iterable<number>): number[] {
  return Array.from(new Set(values)).sort((a, b) => a - b)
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

async function fetchNuuuwanGroups(options: FetchOptions = {}): Promise<Record<string, NuuuwanGroup>> {
  const forceRefresh = Boolean(options.forceRefresh)
  if (!forceRefresh && nuuuwanCatalogCache && Date.now() < nuuuwanCatalogCache.expiresAt) {
    return nuuuwanCatalogCache.groupsByKey
  }

  const cacheKey = 'nuuuwan-all-json'
  const cached = getCached<NuuuwanRawSeries[]>(cacheKey, forceRefresh)
  const allSeries = cached ?? (await getSnapshotOrLive<NuuuwanRawSeries[]>(NUUUWAN_ALL_SNAPSHOT_URL, NUUUWAN_ALL_URL, (d) => Array.isArray(d) && d.length > 0))
  if (!cached) {
    setCache(cacheKey, allSeries, CATALOG_TTL)
  }

  const grouped = new Map<string, {
    sourceId: string
    category: string
    baseLabel: string
    level: 'district' | 'province' | 'national'
    unit: string
    years: Set<number>
    valuesByLocation: Map<string, Record<number, number>>
  }>()

  // First pass: geographic series (district/province in sub_category)
  allSeries.forEach((series) => {
    const subCategory = series.sub_category ?? ''
    const category = sanitizeNuuuwanCategory(series.category)
    const resolved = resolveLocationInSubCategory(subCategory)
    if (!resolved) {
      return
    }

    const rawValues = series.cleaned_data ?? {}
    const values = Object.entries(rawValues).reduce<Record<number, number>>((acc, [dateKey, value]) => {
      const year = Number(String(dateKey).slice(0, 4))
      const numeric = Number(value)
      if (Number.isFinite(year) && Number.isFinite(numeric)) {
        acc[year] = numeric
      }
      return acc
    }, {})

    if (Object.keys(values).length === 0) {
      return
    }

    const sourceId = (series.source_id ?? 'nuuuwan').toLowerCase()
    const groupKey = [sourceId, category.trim(), resolved.baseLabel, resolved.level].join('::')

    if (!grouped.has(groupKey)) {
      grouped.set(groupKey, {
        sourceId,
        category,
        baseLabel: resolved.baseLabel,
        level: resolved.level,
        unit: normalizeUnitLabel(series.scale),
        years: new Set<number>(),
        valuesByLocation: new Map<string, Record<number, number>>(),
      })
    }

    const group = grouped.get(groupKey)
    if (!group) return

    Object.keys(values)
      .map((year) => Number(year))
      .filter((year) => Number.isFinite(year))
      .forEach((year) => group.years.add(year))

    group.valuesByLocation.set(resolved.canonicalName, values)
  })

  // Second pass: national-level series (no geographic location in sub_category)
  // Group by category — each sub_category becomes a named entity within the group
  const nationalGrouped = new Map<string, {
    sourceId: string
    category: string
    unit: string
    years: Set<number>
    valuesByLocation: Map<string, Record<number, number>>
  }>()

  allSeries.forEach((series) => {
    const subCategory = series.sub_category ?? ''
    const category = sanitizeNuuuwanCategory(series.category)

    // Skip series already handled in geographic pass
    const resolved = resolveLocationInSubCategory(subCategory)
    if (resolved) return
    if (!subCategory.trim()) return

    const rawValues = series.cleaned_data ?? {}
    const values = Object.entries(rawValues).reduce<Record<number, number>>((acc, [dateKey, value]) => {
      const year = Number(String(dateKey).slice(0, 4))
      const numeric = Number(value)
      if (Number.isFinite(year) && Number.isFinite(numeric)) {
        acc[year] = numeric
      }
      return acc
    }, {})

    if (Object.keys(values).length === 0) return

    const sourceId = (series.source_id ?? 'nuuuwan').toLowerCase()
    const nationalKey = [sourceId, category.trim(), 'national'].join('::')

    if (!nationalGrouped.has(nationalKey)) {
      nationalGrouped.set(nationalKey, {
        sourceId,
        category,
        unit: normalizeUnitLabel(series.scale),
        years: new Set<number>(),
        valuesByLocation: new Map<string, Record<number, number>>(),
      })
    }

    const group = nationalGrouped.get(nationalKey)
    if (!group) return

    const entityName = subCategory.trim()
    if (!isUsableSeriesEntityName(entityName)) return

    Object.keys(values)
      .map((y) => Number(y))
      .filter((y) => Number.isFinite(y))
      .forEach((y) => group.years.add(y))

    group.valuesByLocation.set(entityName, values)
  })

  // Merge national groups into the main grouped map
  nationalGrouped.forEach((group, key) => {
    // Require at least 2 entities for a meaningful group
    if (group.valuesByLocation.size < 2) return

    grouped.set(key, {
      ...group,
      baseLabel: group.category,
      level: 'national',
    })
  })

  const groupsByKey: Record<string, NuuuwanGroup> = {}
  grouped.forEach((group, key) => {
    if (group.valuesByLocation.size < 2) {
      return
    }

    groupsByKey[key] = {
      key,
      sourceId: group.sourceId,
      category: group.category,
      baseLabel: group.baseLabel,
      level: group.level,
      unit: group.unit,
      years: sortYearsAscending(group.years),
      valuesByLocation: Array.from(group.valuesByLocation.entries()).reduce<Record<string, Record<number, number>>>((acc, [name, values]) => {
        acc[name] = values
        return acc
      }, {}),
    }
  })

  nuuuwanCatalogCache = {
    groupsByKey,
    expiresAt: Date.now() + CATALOG_TTL,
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

async function fetchLdfCatalog(options: FetchOptions = {}): Promise<DatasetManifestEntry[]> {
  const forceRefresh = Boolean(options.forceRefresh)
  const cacheKey = 'ldflk-tree'
  const cached = getCached<LdfTreeResponse>(cacheKey, forceRefresh)
  const treeResponse = cached ?? (await getSnapshotOrLive<LdfTreeResponse>(LDFLK_GIT_TREE_SNAPSHOT_URL, LDFLK_GIT_TREE_URL, (d) => Array.isArray(d?.tree) && d.tree.length > 0))
  if (!cached) {
    setCache(cacheKey, treeResponse, CATALOG_TTL)
  }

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

  // Group by path — aggregate split-year datasets into single entries
  const grouped = new Map<string, number[]>()
  pathMatches.forEach(({ year, path }) => {
    const existing = grouped.get(path) ?? []
    existing.push(year)
    grouped.set(path, existing)
  })

  return Array.from(grouped.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, years]) => {
      const sortedYears = [...years].sort((a, b) => a - b)
      const datasetName = buildLdfDatasetName(path)
      const level = inferLevelFromPath(path)
      const hasGeo = level === 'district' || level === 'province'
      const hasTime = sortedYears.length > 1
      return {
        id: `ldflk-${slugify(path)}`,
        name: datasetName,
        description: `${datasetName} from LDFLK.`,
        source: 'ldflk' as const,
        unit: inferLdflkUnit(datasetName),
        level,
        path,
        years: sortedYears,
        metrics: ['Value'],
        defaultMetric: 'Value',
        hasGeo,
        hasTime,
        tags: [
          'live-catalog',
          level,
        ],
      }
    })
}

function formatNuuuwanDatasetName(group: NuuuwanGroup): string {
  const cat = normalizePresentationText(group.category.replace(/\s+/g, ' ').trim())
  const baseLabel = normalizePresentationText(toTitleCase(group.baseLabel))

  if (!cat || cat === 'Uncategorized') {
    return group.level === 'national'
      ? `National indicators (${group.sourceId.toUpperCase()})`
      : baseLabel
  }

  const sameAsBase = baseLabel.toLowerCase() === toTitleCase(cat).toLowerCase()
  if (group.level === 'national' && sameAsBase) {
    return `${baseLabel} (${group.sourceId.toUpperCase()})`
  }

  return `${baseLabel} (${cat})`
}

function buildNuuuwanCatalogEntries(groupsByKey: Record<string, NuuuwanGroup>): DatasetManifestEntry[] {
  return Object.values(groupsByKey)
    .sort((a, b) => a.category.localeCompare(b.category) || a.baseLabel.localeCompare(b.baseLabel))
    .map((group) => {
      const entityKeys = Object.keys(group.valuesByLocation)
        .filter(isUsableSeriesEntityName)
        .sort((a, b) => a.localeCompare(b))
      const searchHints = entityKeys.map(normalizePresentationText).slice(0, MAX_SEARCH_HINTS)
      const inferredUnit = group.unit || inferLdflkUnit(`${group.category} ${group.baseLabel}`)

      return {
        id: `nuuuwan-group-${slugify(group.key)}`,
        name: formatNuuuwanDatasetName(group),
        description: group.category === 'Uncategorized'
          ? `${group.level} series from nuuuwan (${group.sourceId.toUpperCase()}).`
          : `${group.category} by ${group.level}.`,
        source: 'nuuuwan' as const,
        secondarySource: group.sourceId.toUpperCase(),
        unit: inferredUnit,
        level: group.level,
        path: `nuuuwan-group:${encodeURIComponent(group.key)}`,
        years: group.years,
        metrics: ['Value'],
        defaultMetric: 'Value',
        hasGeo: group.level === 'district' || group.level === 'province',
        hasTime: group.years.length > 1,
        searchHints,
        ...(!group.unit && inferredUnit
          ? { presentationChanges: [{ field: 'unit' as const, from: 'No source scale', to: inferredUnit, reason: 'Inferred from an explicit rate, ratio, index, or currency cue in the series title.' }] }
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
      const years = Array.isArray(entry.years) ? entry.years : []
      const rawMetrics = entry.metrics && entry.metrics.length > 0 ? entry.metrics : ['Value']
      const metrics = rawMetrics.map(presentationMetricName)
      const rawUnit = entry.unit ?? ''
      const unit = normalizeUnitLabel(rawUnit)
      const rawMetricUnits = entry.metricUnits ?? {}
      const metricUnits = Object.fromEntries(
        Object.entries(rawMetricUnits).map(([metric, metricUnit]) => [
          presentationMetricName(metric),
          normalizeUnitLabel(metricUnit),
        ]),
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
        ...(Object.keys(metricUnits).length > 0 ? { metricUnits } : {}),
        ...(presentationChanges.length > 0 ? { presentationChanges } : {}),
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
      const byYear: Record<number, Record<string, number>> = {}
      for (const [yearKey, metricMap] of Object.entries(byYearRaw ?? {})) {
        const year = Number(yearKey)
        if (!Number.isFinite(year) || !metricMap || typeof metricMap !== 'object') continue
        const cleaned: Record<string, number> = {}
        for (const [metric, value] of Object.entries(metricMap)) {
          const num = Number(value)
          if (Number.isFinite(num)) cleaned[metric] = num
        }
        if (Object.keys(cleaned).length > 0) {
          byYear[year] = cleaned
          yearsSet.add(year)
        }
      }
      if (Object.keys(byYear).length > 0) valuesByLocation[location] = byYear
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
    const selected = ds.metrics.find((metric) => presentationMetricName(metric) === requested)
    if (selected) return selected
  }
  return ds.metrics[0] ?? 'Value'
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
  const dateKey = `${year}-01-01`

  const results = await Promise.allSettled(
    LEGACY_NUUUWAN_PROVINCES.map(async (province) => {
      const timeseries = await fetchLegacyNuuuwanTimeseries(category, province, options)
      if (!timeseries) return null

      const value = timeseries.cleaned_data[dateKey]
      if (value === undefined || value === null) return null

      const normalized = normalizeProvince(province)
      return {
        name: normalized,
        province: normalized,
        value: Number(value),
        originalName: province,
        originalProvince: province,
        originalValue: value,
      } as ProvinceData
    }),
  )

  return results
    .filter((result): result is PromiseFulfilledResult<ProvinceData | null> => result.status === 'fulfilled')
    .map((result) => result.value)
    .filter((entry): entry is ProvinceData => entry !== null && entry.value > 0)
}

/**
 * Replace the raw upstream name with a short display label + parent category,
 * preserving the original (recoverable + still searchable via searchHints).
 */
function enrichDatasetName(entry: DatasetManifestEntry): DatasetManifestEntry {
  const { displayName, category, unit } = prettifyDatasetName(entry.name)
  const resolvedUnit = unit ?? entry.unit
  const presentationChanges: DatasetPresentationChange[] = [
    ...(entry.presentationChanges ?? []),
    ...(displayName !== entry.name
      ? [{ field: 'title' as const, from: entry.name, to: displayName, reason: 'Simplified casing, source tags, or an embedded unit for a readable catalog title.' }]
      : []),
    ...(unit && unit !== entry.unit
      ? [{ field: 'unit' as const, from: entry.unit, to: unit, reason: 'Moved an explicit unit out of the title so the map and plots format values correctly.' }]
      : []),
  ]
  if (displayName === entry.name && !category && resolvedUnit === entry.unit && presentationChanges.length === 0) return entry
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

    const nuuuwanCatalog = buildNuuuwanCatalogEntries(nuuuwanGroups)
    // Local (curated) entries first so they surface at the top of the catalog.
    const manifest = [...localCatalog, ...ldflkCatalog, ...nuuuwanCatalog].map(enrichDatasetName)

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

export function getCatalogMeta() {
  return {
    lastSyncedAt: catalogLastSyncedAt,
    counts: catalogCounts,
  }
}

function findManifestEntry(datasetId: string): DatasetManifestEntry | undefined {
  return datasetManifestState.find((entry) => entry.id === datasetId)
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

function inferValueColumnIndex(columns: string[], geographicKeyword: 'district' | 'province'): number {
  const lowerKeyword = geographicKeyword.toLowerCase()
  const index = columns.findIndex((column) => {
    const lower = column.toLowerCase()
    return !lower.includes(lowerKeyword)
      && (lower.includes('number') || lower.includes('count') || lower.includes('total') || lower.includes('value'))
  })

  if (index !== -1) return index
  return columns.length - 1
}

export async function fetchDataset(year: number, datasetPath: string, options: FetchOptions = {}): Promise<TabularData> {
  const forceRefresh = Boolean(options.forceRefresh)

  if (isLocalPath(datasetPath)) {
    const ds = await fetchLocalDataset(getLocalDatasetId(datasetPath), options)
    if (!ds) return { columns: ['Location', 'Value'], rows: [] }
    const columns = ['Location', ...ds.metrics.map(presentationMetricName)]
    const rows = Object.entries(ds.valuesByLocation)
      .map(([location, byYear]) => [location, ...ds.metrics.map((m) => byYear[year]?.[m] ?? null)])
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

export async function fetchDistrictData(
  year: number,
  datasetPath: string,
  valueColumn?: string,
  options: FetchOptions = {},
): Promise<DistrictData[]> {
  if (isLocalPath(datasetPath)) {
    const ds = await fetchLocalDataset(getLocalDatasetId(datasetPath), options)
    if (!ds || ds.level !== 'district') return []
    const metric = pickLocalMetric(ds, valueColumn)
    return Object.entries(ds.valuesByLocation)
      .map(([name, byYear]) => {
        const district = normalizeDistrict(name)
        return {
          name: district,
          district,
          value: Number(byYear[year]?.[metric] ?? 0),
          originalName: name,
          originalDistrict: name,
          originalValue: byYear[year]?.[metric],
        } as DistrictData
      })
      .filter((row) => row.value > 0)
  }

  if (isNuuuwanGroupPath(datasetPath)) {
    const key = getNuuuwanGroupKey(datasetPath)
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group || group.level !== 'district') {
      return []
    }

    return Object.entries(group.valuesByLocation)
      .map(([districtName, values]) => ({
        name: normalizeDistrict(districtName),
        district: normalizeDistrict(districtName),
        value: Number(values[year] ?? 0),
        originalName: districtName,
        originalDistrict: districtName,
        originalValue: values[year],
      }))
      .filter((row) => row.value > 0)
  }

  if (isLegacyNuuuwanPath(datasetPath)) {
    return []
  }

  const tabular = await fetchDataset(year, datasetPath, options)
  const districtCol = tabular.columns.findIndex((column) =>
    column.toLowerCase().includes('district') && !column.toLowerCase().includes('electoral'),
  )
  if (districtCol === -1) return []

  const dataset = datasetManifestState.find((entry) => entry.path === datasetPath && entry.years.includes(year))
  const requestedMetric = getRequestedMetric(dataset?.id ?? '', year, valueColumn)
  const metricColumnIndices = getMetricColumnIndices(tabular.columns, requestedMetric)
  const valueCol = inferValueColumnIndex(tabular.columns, 'district')

  return tabular.rows
    .filter((row) => row[districtCol] && !isAggregateRow(String(row[districtCol])) && (metricColumnIndices.length > 0 || row[valueCol] !== undefined))
    .map((row) => {
      const district = normalizeDistrict(String(row[districtCol]))
      return {
        name: district,
        district,
        value: getNumericValue(row, metricColumnIndices, valueCol),
        originalName: String(row[districtCol]),
        originalDistrict: String(row[districtCol]),
        originalValue: metricColumnIndices.length > 1
          ? metricColumnIndices.map((index) => row[index])
          : row[valueCol],
      } as DistrictData
    })
    .filter((entry) => entry.value > 0)
}

export async function fetchProvinceData(
  year: number,
  datasetPath: string,
  valueColumn?: string,
  options: FetchOptions = {},
): Promise<ProvinceData[]> {
  if (isLocalPath(datasetPath)) {
    const ds = await fetchLocalDataset(getLocalDatasetId(datasetPath), options)
    if (!ds || ds.level !== 'province') return []
    const metric = pickLocalMetric(ds, valueColumn)
    return Object.entries(ds.valuesByLocation)
      .map(([name, byYear]) => {
        const province = normalizeProvince(name)
        return {
          // originalName is what the province choropleth joins on (geojson uses
          // the canonical "<X> Province" form), so emit the normalized name.
          name: province,
          province,
          value: Number(byYear[year]?.[metric] ?? 0),
          originalName: province,
          originalProvince: name,
          originalValue: byYear[year]?.[metric],
        } as ProvinceData
      })
      .filter((row) => row.value > 0)
  }

  if (isNuuuwanGroupPath(datasetPath)) {
    const key = getNuuuwanGroupKey(datasetPath)
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group || group.level !== 'province') {
      return []
    }

    return Object.entries(group.valuesByLocation)
      .map(([provinceName, values]) => ({
        name: normalizeProvince(provinceName),
        province: normalizeProvince(provinceName),
        value: Number(values[year] ?? 0),
        originalName: provinceName,
        originalProvince: provinceName,
        originalValue: values[year],
      }))
      .filter((row) => row.value > 0)
  }

  if (isLegacyNuuuwanPath(datasetPath)) {
    const category = valueColumn || LEGACY_NUUUWAN_REVENUE_CATEGORIES[0]
    return fetchLegacyNuuuwanProvinceData(year, category, options)
  }

  const tabular = await fetchDataset(year, datasetPath, options)
  const provinceCol = tabular.columns.findIndex((column) => column.toLowerCase().includes('province'))
  if (provinceCol === -1) return []

  const dataset = datasetManifestState.find((entry) => entry.path === datasetPath && entry.years.includes(year))
  const requestedMetric = getRequestedMetric(dataset?.id ?? '', year, valueColumn)
  const metricColumnIndices = getMetricColumnIndices(tabular.columns, requestedMetric)
  const valueCol = inferValueColumnIndex(tabular.columns, 'province')

  return tabular.rows
    .filter((row) => row[provinceCol] && !isAggregateRow(String(row[provinceCol])) && (metricColumnIndices.length > 0 || row[valueCol] !== undefined))
    .map((row) => {
      const province = normalizeProvince(String(row[provinceCol]))
      return {
        name: province,
        province,
        value: getNumericValue(row, metricColumnIndices, valueCol),
        originalName: String(row[provinceCol]),
        originalProvince: String(row[provinceCol]),
        originalValue: metricColumnIndices.length > 1
          ? metricColumnIndices.map((index) => row[index])
          : row[valueCol],
      } as ProvinceData
    })
    .filter((entry) => entry.value > 0)
}

export interface DatasetSeriesPoint {
  name: string
  values: Record<number, number>
}

export async function fetchDatasetSeries(
  datasetId: string,
  metric?: string,
  options: FetchOptions = {},
): Promise<DatasetSeriesPoint[]> {
  const dataset = findManifestEntry(datasetId)
  if (!dataset) {
    return []
  }

  if (isLocalPath(dataset.path)) {
    const ds = await fetchLocalDataset(getLocalDatasetId(dataset.path), options)
    if (!ds) return []
    const m = pickLocalMetric(ds, metric)
    return Object.entries(ds.valuesByLocation).map(([name, byYear]) => ({
      name: normalizePresentationText(name),
      values: Object.fromEntries(
        Object.entries(byYear).map(([y, metricMap]) => [Number(y), Number(metricMap[m] ?? 0)]),
      ),
    }))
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
      const labelColumnIndex = tabular.columns.findIndex((column) =>
        ['district', 'province', 'name', 'category', 'item', 'indicator'].some((keyword) => column.toLowerCase().includes(keyword)),
      )
      const safeLabelIndex = labelColumnIndex !== -1 ? labelColumnIndex : 0
      const numericColumnIndex = tabular.columns.findIndex((column, index) => index !== safeLabelIndex && /value|total|count|number|amount|index/i.test(column))
      const safeValueIndex = numericColumnIndex !== -1 ? numericColumnIndex : Math.max(1, tabular.columns.length - 1)

      const rows = tabular.rows
        .filter((row) => row[safeLabelIndex] !== undefined)
        .map((row) => ({
          name: String(row[safeLabelIndex]),
          value: Number(row[safeValueIndex]) || 0,
        }))
        .filter((row) => row.name && !isAggregateRow(row.name))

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
