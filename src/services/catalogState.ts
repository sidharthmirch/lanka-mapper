/** The manifest the data layer runs on: the fallback entries until the live catalog loads, then the catalog. */
import type { DatasetManifestEntry } from '@/types'
import { canonicalUnitLabel, legacyUnitFromMeasure, inferMeasure } from '@/lib/measure'

/** Attach a resolved measure (and a matching legacy `unit`) to an entry that lacks one. */
function withResolvedMeasure(entry: DatasetManifestEntry, sampleValues: number[] = []): DatasetManifestEntry {
  if (entry.measure) return entry
  const measure = inferMeasure(entry.unit, entry.name, sampleValues, { sourceId: entry.source })
  return { ...entry, measure, unit: legacyUnitFromMeasure(measure) || canonicalUnitLabel(entry.unit) }
}

export const FALLBACK_DATASET_MANIFEST: DatasetManifestEntry[] = ([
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

export function getManifestState(): DatasetManifestEntry[] {
  return datasetManifestState
}

export function setManifestState(manifest: DatasetManifestEntry[]): void {
  datasetManifestState = manifest
}

export function findManifestEntry(datasetId: string): DatasetManifestEntry | undefined {
  return datasetManifestState.find((entry) => entry.id === datasetId)
}

export function findManifestEntryByPath(datasetPath: string, year: number): DatasetManifestEntry | undefined {
  return datasetManifestState.find((entry) => entry.path === datasetPath && entry.years.includes(year))
    ?? datasetManifestState.find((entry) => entry.path === datasetPath)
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
