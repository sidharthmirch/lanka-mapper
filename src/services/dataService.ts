/**
 * The data layer's public API. Each upstream source is a provider under
 * ./providers (LDFLK tables, nuuuwan groups, curated local files, the legacy
 * nuuuwan entry); `providerFor(path)` picks one and the functions here
 * dispatch to it, then apply what holds for every source: the catalog's
 * presentation and quality pass, and the data-quality register's withholding.
 */
import type {
  TabularData,
  DistrictData,
  ProvinceData,
  DatasetManifestEntry,
  DatasetPresentationChange,
} from '@/types'
import { parseNumericCell } from '@/lib/measure'
import { isTotalLabel } from '@/lib/regions'
import { prettifyDatasetName } from '@/lib/datasetNaming'
import { applyCatalogQuality, withholdRows, withholdSeries } from '@/lib/qualityRegister'
import {
  FALLBACK_DATASET_MANIFEST,
  findManifestEntry,
  findManifestEntryByPath,
  getManifestState,
  setManifestState,
} from './catalogState'
import { catalogProviders, providerFor } from './providers/registry'
import { CATALOG_TTL, getCached, parseDiagnostics, setCache, type ParseDiagnostic } from './providers/shared'
import type { DatasetLevel, DatasetSeriesPoint, FetchOptions } from './providers/types'

export { getDefaultMetricForYear, getMetricsForYear } from './catalogState'
export { normalizeDistrict, normalizeProvince, onSourceDecimalsLearned, type ParseDiagnostic } from './providers/shared'
export {
  getNuuuwanSeriesDispositions,
  type NuuuwanDropRule,
  type NuuuwanSeriesDisposition,
} from './providers/nuuuwanGroups'
export type { DatasetSeriesPoint } from './providers/types'

/** Cap on simultaneous year requests in `fetchDatasetSeries`: 30+ year series would otherwise hit raw.githubusercontent.com's rate limits and slow mobile networks. */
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

export function getParseDiagnostics(): Record<string, ParseDiagnostic> {
  return Object.fromEntries(Array.from(parseDiagnostics.entries()).map(([k, v]) => [k, {
    dropped: [...v.dropped],
    totals: [...v.totals],
    ...(v.placeholderZeros ? { placeholderZeros: [...v.placeholderZeros] } : {}),
    ...(v.leadingZerosKept ? { leadingZerosKept: v.leadingZerosKept } : {}),
  }]))
}

let catalogLastSyncedAt: number | null = null
let catalogCounts = { total: FALLBACK_DATASET_MANIFEST.length, ldflk: 4, nuuuwan: 1, local: 0 }

/** Replace the raw upstream name with a short label + parent category; the original stays searchable via searchHints. */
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
    // A provider that kept the upstream heading (nuuuwan tables) passes it on; otherwise the name it gave is the original.
    originalName: entry.originalName ?? entry.name,
    category,
    searchHints,
    ...(presentationChanges.length > 0 ? { presentationChanges } : {}),
  }
}

export async function fetchDatasetCatalog(options: FetchOptions = {}): Promise<DatasetManifestEntry[]> {
  const forceRefresh = Boolean(options.forceRefresh)
  const cachedManifest = getCached<DatasetManifestEntry[]>('dataset-catalog', forceRefresh)
  if (cachedManifest) {
    setManifestState(cachedManifest)
    return cachedManifest
  }

  try {
    const { ldflk, nuuuwan, local } = catalogProviders
    // One source being unreachable must not drop the other two: keep whatever loaded.
    const settled = await Promise.allSettled([
      ldflk.fetchCatalog(options),
      nuuuwan.fetchCatalog(options),
      local.fetchCatalog(options),
    ])
    if (settled.every((r) => r.status === 'rejected')) return getManifestState()
    const [ldflkCatalog, nuuuwanCatalog, localCatalog] = settled.map((r) => (r.status === 'fulfilled' ? r.value : []))
    const complete = settled.every((r) => r.status === 'fulfilled')

    // Local (curated) entries first so they surface at the top of the catalog.
    const enriched = [...localCatalog, ...ldflkCatalog, ...nuuuwanCatalog].map(enrichDatasetName)
    // Purged datasets leave the catalog; other register findings become presentation changes.
    const { manifest } = applyCatalogQuality(enriched)

    setManifestState(manifest)
    catalogLastSyncedAt = Date.now()
    catalogCounts = {
      total: manifest.length,
      ldflk: ldflkCatalog.length,
      nuuuwan: nuuuwanCatalog.length,
      local: localCatalog.length,
    }

    // A partial catalog is shown but not cached, so the next sync tries the missing source again.
    if (complete) setCache('dataset-catalog', manifest, CATALOG_TTL)
    return manifest
  } catch {
    return getManifestState()
  }
}

export function getCatalogMeta() {
  return {
    lastSyncedAt: catalogLastSyncedAt,
    counts: catalogCounts,
  }
}

export async function fetchDataset(year: number, datasetPath: string, options: FetchOptions = {}): Promise<TabularData> {
  const { provider, ref } = providerFor(datasetPath)
  return provider.fetchTable(year, ref, options)
}

/** One year's district rows, with region-years the data-quality register withholds removed. */
export async function fetchDistrictData(
  year: number,
  datasetPath: string,
  valueColumn?: string,
  options: FetchOptions = {},
): Promise<DistrictData[]> {
  const { provider, ref } = providerFor(datasetPath)
  const rows = await provider.fetchDistrictRows(year, ref, valueColumn, options)
  const entry = findManifestEntryByPath(datasetPath, year)
  return withholdRows(entry?.id, valueColumn || entry?.defaultMetric, year, rows, (row) => row.district)
}

/** One year's province rows, with region-years the data-quality register withholds removed. */
export async function fetchProvinceData(
  year: number,
  datasetPath: string,
  valueColumn?: string,
  options: FetchOptions = {},
): Promise<ProvinceData[]> {
  const { provider, ref } = providerFor(datasetPath)
  const rows = await provider.fetchProvinceRows(year, ref, valueColumn, options)
  const entry = findManifestEntryByPath(datasetPath, year)
  return withholdRows(entry?.id, valueColumn || entry?.defaultMetric, year, rows, (row) => row.province)
}

/** Every region's series, with region-years the data-quality register withholds removed. */
export async function fetchDatasetSeries(
  datasetId: string,
  metric?: string,
  options: FetchOptions = {},
): Promise<DatasetSeriesPoint[]> {
  const dataset = findManifestEntry(datasetId)
  if (!dataset) return []
  const { provider, ref } = providerFor(dataset.path)
  const points = provider.fetchSeries
    ? await provider.fetchSeries(ref, metric, options)
    : await fetchSeriesYearByYear(dataset, metric, options)
  return withholdSeries(datasetId, metric || dataset.defaultMetric, points)
}

/** A series from one read per year, through the public fetchers (so each year's rows are withheld as the map's are). */
async function fetchSeriesYearByYear(
  dataset: DatasetManifestEntry,
  metric: string | undefined,
  options: FetchOptions,
): Promise<DatasetSeriesPoint[]> {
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
 * One year of a national table as named values. Long tables name each row in a
 * label column; wide tables publish one row whose columns are the series
 * ("Male", "Female"). A wide table in two currencies keeps one (the dataset's,
 * else rupees) so a chart never mixes units.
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

export async function inferDatasetLevel(year: number, datasetPath: string, options: FetchOptions = {}): Promise<DatasetLevel> {
  const { provider, ref } = providerFor(datasetPath)
  return provider.inferLevel(year, ref, options)
}
