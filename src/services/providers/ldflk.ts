/** LDFLK statistics tables: one `data.json` per year and folder under data/statistics/{year}/ (paths `datasets/…`). */
import axios from 'axios'
import type { DatasetManifestEntry, DistrictData, ProvinceData, TabularData } from '@/types'
import { inferMeasure, inferSourceDecimals, legacyUnitFromMeasure, parseNumericCell } from '@/lib/measure'
import { isTotalLabel } from '@/lib/regions'
import { normalizePresentationText } from '@/lib/presentationText'
import { explainAbbreviations } from '@/lib/datasetNaming'
import { findManifestEntryByPath, getDefaultMetricForYear, getManifestState } from '../catalogState'
import {
  CATALOG_TTL,
  PUBLIC_BASE_PATH,
  getCached,
  getSnapshotOrLive,
  parseDiagnostics,
  presentationMetricName,
  reportSourceDecimals,
  resolveRegion,
  setCache,
  slugify,
  sortYearsAscending,
} from './shared'
import type { CatalogProvider, FetchOptions, GeoLevel } from './types'

const BASE_URL = 'https://raw.githubusercontent.com/LDFLK/datasets/main/data/statistics'
const LDFLK_GIT_TREE_URL = 'https://api.github.com/repos/LDFLK/datasets/git/trees/main?recursive=1'
/** Same-origin snapshot of the git tree, refreshed daily by .github/workflows/data-refresh.yml (scripts/pipeline); the GitHub API allows 60 req/h per visitor, so live is the fallback. */
const LDFLK_GIT_TREE_SNAPSHOT_URL = `${PUBLIC_BASE_PATH}/data/snapshots/ldflk-tree.json`

interface LdfTreeEntry {
  path: string
  type: 'blob' | 'tree'
}

interface LdfTreeResponse {
  tree: LdfTreeEntry[]
}

let ldflkFetchedAt: string | null = null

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

/** LDFLK measures come from titles at catalog time (the tree lists paths only); once a table loads, report its published precision when it is wider than the entry's. The store keeps it (`measureOverrides`). */
function reportTablePrecision(entry: DatasetManifestEntry | undefined, values: number[]): void {
  if (!entry?.measure || values.length === 0) return
  const decimals = inferSourceDecimals(values)
  if (entry.measure.sourceDecimals !== undefined && entry.measure.sourceDecimals >= decimals) return
  reportSourceDecimals(entry.id, decimals)
}

function buildLdfDatasetName(path: string): string {
  const segments = path.split('/').filter(Boolean)
  const leaf = segments[segments.length - 1] ?? path
  return leaf
    .replace(/\s+/g, ' ')
    .replace(/\bvs\b/gi, 'vs')
    .trim()
}

/** LDFLK renames folders between years ("Occupancy Rates by District" 2019, "Occupancy Rate by District" after). Variants share a merge key and become one entry with `yearPaths`. */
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

  // Group by merge key.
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
      const measure = inferMeasure('', datasetName, [], { sourceId: 'ldflk' })
      const unit = legacyUnitFromMeasure(measure)
      return {
        id: `ldflk-${slugify(path)}`,
        name: datasetName,
        // The tree lists folder names only: a description would restate the title, so it explains abbreviations or stays empty.
        description: explainAbbreviations(datasetName),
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
        ...(unit ? { presentationChanges: [{ field: 'unit' as const, from: 'No source unit', to: unit, reason: 'Worked out from the dataset title; the source gives no unit.' }] } : {}),
        tags: [
          'live-catalog',
          level,
        ],
      }
    })
}

/** The folder a year lives in: renamed folders are listed under `yearPaths`. */
function resolveDatasetPath(year: number, datasetPath: string): string {
  const match = getManifestState().find((entry) => entry.path === datasetPath && entry.years.includes(year))
  if (match?.yearPaths?.[year]) {
    return match.yearPaths[year]
  }
  return match?.path ?? datasetPath
}

function getRequestedMetric(datasetId: string, year: number, valueColumn?: string): string | undefined {
  if (valueColumn) return valueColumn
  return getDefaultMetricForYear(datasetId, year) || undefined
}

/**
 * Column holding region names: the header says so ("District", "Province"), else
 * the first column whose labels mostly resolve to regions of the level. A header
 * match must still resolve: SLTDA's "Province" column of resort regions ("South
 * Coast") is not a province column.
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
 * Numeric columns making up the requested metric. A named metric picks its
 * column(s). LDFLK's synthetic `Value` is a "Total" column if present, else the
 * only numeric column, else (additive measures) the sum of the count columns
 * (SLBFE manpower × gender), else the first numeric column. All-zero columns
 * are unpublished placeholders and never count.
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
    const summable = published.filter((index) => inferMeasure('', tabular.columns[index]).additive)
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
      // Several rows per region (police divisions, spelling variants): counts add, rates keep the first.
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

async function fetchLdflkTable(year: number, datasetPath: string, options: FetchOptions): Promise<TabularData> {
  const forceRefresh = Boolean(options.forceRefresh)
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

/** One year's region rows of the requested metric; reports the table's published precision. */
async function fetchLdflkRegionRows(year: number, datasetPath: string, level: GeoLevel, valueColumn: string | undefined, options: FetchOptions): Promise<RegionRow[]> {
  const tabular = await fetchLdflkTable(year, datasetPath, options)
  const dataset = findManifestEntryByPath(datasetPath, year)
  const requestedMetric = getRequestedMetric(dataset?.id ?? '', year, valueColumn)
  const rows = extractRegionRows(tabular, level, requestedMetric, dataset?.measure?.additive ?? true, `${datasetPath}@${year}`)
  reportTablePrecision(dataset, rows.flatMap((row) => row.sourceValues))
  return rows
}

/** No `fetchSeries`: LDFLK publishes one table per year, so the series is assembled year by year. */
export const ldflkProvider: CatalogProvider = {
  fetchCatalog: fetchLdfCatalog,

  fetchTable: fetchLdflkTable,

  async fetchDistrictRows(year, datasetPath, valueColumn, options) {
    const rows = await fetchLdflkRegionRows(year, datasetPath, 'district', valueColumn, options)
    return rows.map((row) => ({
      name: row.region,
      district: row.region,
      value: row.value,
      originalName: row.raw,
      originalDistrict: row.raw,
      originalValue: row.originalValue,
    } as DistrictData))
  },

  async fetchProvinceRows(year, datasetPath, valueColumn, options) {
    const rows = await fetchLdflkRegionRows(year, datasetPath, 'province', valueColumn, options)
    return rows.map((row) => ({
      name: row.region,
      province: row.region,
      value: row.value,
      originalName: row.raw,
      originalProvince: row.raw,
      originalValue: row.originalValue,
    } as ProvinceData))
  },

  async inferLevel(year, datasetPath, options) {
    const dataset = await fetchLdflkTable(year, datasetPath, options)
    return inferTabularLevel(dataset.columns)
  },
}
