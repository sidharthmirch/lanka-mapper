/** Curated datasets (data.gov.lk / CBSL / DCS): committed static files under public/data/local/, served same-origin so they honour the export basePath. */
import axios from 'axios'
import type { DatasetManifestEntry, DatasetPresentationChange, DistrictData, MeasureSpec, ProvinceData } from '@/types'
import { canonicalUnitLabel, legacyUnitFromMeasure, parseNumericCell, parsePeriodKey, inferMeasure } from '@/lib/measure'
import { isTotalLabel } from '@/lib/regions'
import { normalizePresentationText } from '@/lib/presentationText'
import { isLocalPath, localDatasetPath } from './paths'
import {
  CATALOG_TTL,
  PUBLIC_BASE_PATH,
  getCached,
  metricPresentationChanges,
  presentationMetricName,
  resolveRegion,
  setCache,
  sortYearsAscending,
} from './shared'
import type { CatalogProvider, FetchOptions } from './types'

const LOCAL_MANIFEST_URL = `${PUBLIC_BASE_PATH}/data/local/manifest.json`
const localDataUrl = (id: string): string => `${PUBLIC_BASE_PATH}/data/local/${encodeURIComponent(id)}.json`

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
      const measure = entry.measure ?? inferMeasure(rawUnit, entry.name, [], { sourceId: 'local' })
      const unit = legacyUnitFromMeasure(measure) || canonicalUnitLabel(rawUnit)
      const metricMeasures = Object.fromEntries(
        Object.entries(entry.metricMeasures ?? {}).map(([metric, spec]) => [presentationMetricName(metric), spec]),
      ) as Record<string, MeasureSpec>
      Object.entries(entry.metricUnits ?? {}).forEach(([metric, metricUnit]) => {
        const key = presentationMetricName(metric)
        if (!metricMeasures[key]) metricMeasures[key] = inferMeasure(metricUnit, `${entry.name} ${metric}`, [], { sourceId: 'local' })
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
        path: entry.path && isLocalPath(entry.path) ? entry.path : localDatasetPath(entry.id),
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

  // A file that cannot be fetched or read is an error the reader sees, never an empty dataset.
  let data: LocalDataFile
  try {
    data = (await axios.get<LocalDataFile>(localDataUrl(id))).data
  } catch {
    throw new Error('the data file could not be loaded')
  }
  if (!data || typeof data.valuesByLocation !== 'object') {
    throw new Error('the data file is not in the expected format')
  }
  {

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

export const localProvider: CatalogProvider = {
  fetchCatalog: fetchLocalCatalog,

  async fetchTable(year, id, options) {
    const ds = await fetchLocalDataset(id, options)
    if (!ds) return { columns: ['Location', 'Value'], rows: [] }
    const columns = ['Location', ...ds.metrics.map(presentationMetricName)]
    const rows = Object.entries(ds.valuesByLocation)
      .map(([location, byYear]) => [location, ...ds.metrics.map((m) => localMetricValue(byYear, year, m))])
      .filter((row) => row.slice(1).some((v) => v !== null))
    return { columns, rows }
  },

  async fetchDistrictRows(year, id, valueColumn, options) {
    const ds = await fetchLocalDataset(id, options)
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
  },

  async fetchProvinceRows(year, id, valueColumn, options) {
    const ds = await fetchLocalDataset(id, options)
    if (!ds || ds.level !== 'province') return []
    const metric = pickLocalMetric(ds, valueColumn)
    return Object.entries(ds.valuesByLocation).flatMap(([province, byYear]) => {
      const value = localMetricValue(byYear, year, metric)
      if (value === null) return []
      return [{
        // Canonical "<X> Province" (resolved on load): the name every view joins on.
        name: province,
        province,
        value,
        originalName: province,
        originalProvince: province,
        originalValue: byYear[year]?.[metric],
      } as ProvinceData]
    })
  },

  async fetchSeries(id, metric, options) {
    const ds = await fetchLocalDataset(id, options)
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
  },

  async inferLevel(_year, id, options) {
    const ds = await fetchLocalDataset(id, options)
    return ds?.level ?? 'national'
  },
}
