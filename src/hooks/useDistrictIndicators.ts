'use client'

import { useEffect, useMemo, useState } from 'react'
import { fetchDatasetSeries, normalizeDistrict, normalizeProvince } from '@/services/dataService'
import { normalizePresentationText } from '@/lib/presentationText'
import { resolveMeasure } from '@/lib/formatDataValue'
import { useAppStore } from '@/store'
import { datasetRecency } from '@/lib/datasetRecency'
import { datasetDomainIds, primaryDomain } from '@/lib/datasetDomains'
import type { DatasetManifestEntry, MeasureSpec } from '@/types'

/** The curated district indicators (public/data/local) shown in a region profile. */
const DISTRICT_INDICATORS: ReadonlyArray<{ id: string; label: string; metric?: string }> = [
  { id: 'population-by-district-census', label: 'Population' },
  { id: 'population-change-by-district-2012-2024', label: 'Population change since 2012', metric: 'Change %' },
  { id: 'poverty-by-district', label: 'Poverty headcount' },
  { id: 'unemployment-by-district', label: 'Unemployment' },
  { id: 'labour-force-participation-by-district', label: 'Labour force participation' },
  { id: 'literacy-rate-by-district', label: 'Literacy' },
  { id: 'household-expenditure-by-district', label: 'Household spending' },
  { id: 'crime-by-district', label: 'Grave crimes' },
  { id: 'road-accidents-by-district', label: 'Road casualties' },
]

/** Most same-topic datasets a profile reads (newest data first). */
const MAX_DOMAIN_INDICATORS = 8

export interface IndicatorSpec {
  entry: DatasetManifestEntry
  label: string
  metric?: string
}

interface IndicatorSnapshot {
  entry: DatasetManifestEntry
  label: string
  /** Which of the dataset's series the value is, when it has several and the label does not already say. */
  series: string | null
  measure: MeasureSpec
  year: number
  /** lowercased canonical region → value at `year` */
  values: Map<string, number>
  domain: number[]
}

export interface DistrictIndicator {
  datasetId: string
  label: string
  /** The series the value belongs to ("Female", "Urban"), so a figure from a multi-series dataset is never unlabelled. */
  series: string | null
  measure: MeasureSpec
  year: number
  value: number | null
  rank: number | null
  count: number
  domain: number[]
  /** The dataset's latest observation is overdue (src/lib/datasetRecency.ts). */
  overdue: boolean
}

const snapshots = new Map<string, Promise<IndicatorSnapshot | null>>()

/** One rule for every indicator: a dataset with several series names the one shown, unless the label already does. */
export function seriesLabel(entry: Pick<DatasetManifestEntry, 'metrics'>, label: string, metric: string): string | null {
  if (entry.metrics.length <= 1) return null
  const name = normalizePresentationText(metric)
  return label.toLowerCase().includes(name.toLowerCase()) ? null : name
}

const canonical = (level: DatasetManifestEntry['level'], name: string) =>
  (level === 'province' ? normalizeProvince(name) : normalizeDistrict(name)).toLowerCase()

/** Latest year's regional values, via the data service's own series fetch (cached per session). */
function loadSnapshot({ entry, label, metric: metricName }: IndicatorSpec): Promise<IndicatorSnapshot | null> {
  const metric = metricName && entry.metrics.includes(metricName) ? metricName : entry.defaultMetric
  const key = `${entry.id}::${metric}`
  const cached = snapshots.get(key)
  if (cached) return cached
  const promise = fetchDatasetSeries(entry.id, metric)
    .then((series) => {
      let year = -Infinity
      for (const point of series) {
        for (const k of Object.keys(point.values)) year = Math.max(year, Number(k))
      }
      if (!Number.isFinite(year)) return null
      const values = new Map<string, number>()
      for (const point of series) {
        const v = point.values[year]
        const k = canonical(entry.level, point.name)
        if (Number.isFinite(v) && !values.has(k)) values.set(k, v)
      }
      if (values.size < 2) return null
      return { entry, label, series: seriesLabel(entry, label, metric), measure: resolveMeasure(entry, metric, useAppStore.getState().measureOverrides[entry.id]), year, values, domain: Array.from(values.values()) }
    })
    .catch(() => {
      snapshots.delete(key)
      return null
    })
  snapshots.set(key, promise)
  return promise
}

/** Value and # (1 = highest) of one region on one indicator. */
export function readIndicator(snap: IndicatorSnapshot, region: string): DistrictIndicator {
  const value = snap.values.get(canonical(snap.entry.level, region)) ?? null
  let rank: number | null = null
  if (value !== null) {
    rank = 1
    snap.values.forEach((v) => {
      if (v > value) rank! += 1
    })
  }
  return {
    datasetId: snap.entry.id,
    label: snap.label,
    series: snap.series,
    measure: snap.measure,
    year: snap.year,
    value,
    rank,
    count: snap.values.size,
    domain: snap.domain,
    overdue: datasetRecency(snap.entry).overdue,
  }
}

/** Loads each spec's latest regional values once; switching regions is then instant. */
export function useIndicatorSnapshots(specs: readonly IndicatorSpec[]): { snapshots: IndicatorSnapshot[]; loading: boolean } {
  const key = specs.map((s) => `${s.entry.id}:${s.metric ?? ''}`).join('|')
  const [state, setState] = useState<{ key: string; snapshots: IndicatorSnapshot[] } | null>(null)
  useEffect(() => {
    if (specs.length === 0) return undefined
    let cancelled = false
    void Promise.all(specs.map(loadSnapshot)).then((results) => {
      if (!cancelled) setState({ key, snapshots: results.filter((r): r is IndicatorSnapshot => r !== null) })
    })
    return () => {
      cancelled = true
    }
    // `key` identifies the specs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (specs.length === 0) return { snapshots: [], loading: false }
  if (!state || state.key !== key) return { snapshots: [], loading: true }
  return { snapshots: state.snapshots, loading: false }
}

/** The curated district indicators present in the catalog. */
export function curatedDistrictSpecs(manifest: DatasetManifestEntry[]): IndicatorSpec[] {
  return DISTRICT_INDICATORS.flatMap(({ id, label, metric }): IndicatorSpec[] => {
    const entry = manifest.find((d) => d.id === id)
    return entry ? [{ entry, label, metric }] : []
  })
}

/**
 * The other regional datasets in the active dataset's topic, at the level the
 * reader is looking at (districts or provinces): newest data first, capped.
 */
export function domainSpecs(active: DatasetManifestEntry | null, manifest: DatasetManifestEntry[], level: 'district' | 'province'): { label: string; specs: IndicatorSpec[]; total: number } {
  if (!active) return { label: '', specs: [], total: 0 }
  const domain = primaryDomain(active)
  const curated = new Set(DISTRICT_INDICATORS.map((d) => d.id))
  const candidates = manifest.filter((d) => d.id !== active.id
    && d.level === level
    && d.hasGeo
    && !(level === 'district' && curated.has(d.id))
    && datasetDomainIds(d).includes(domain.id))
  const ordered = [...candidates].sort((a, b) => (datasetRecency(b).latestYear ?? 0) - (datasetRecency(a).latestYear ?? 0) || a.name.localeCompare(b.name))
  return { label: domain.label, specs: ordered.slice(0, MAX_DOMAIN_INDICATORS).map((entry) => ({ entry, label: entry.name })), total: candidates.length }
}

/**
 * Each curated indicator's value and # (1 = highest) for one district.
 * Loads once per session; switching regions is instant.
 */
export function useDistrictIndicators(
  district: string | null,
  manifest: DatasetManifestEntry[],
): { indicators: DistrictIndicator[]; loading: boolean } {
  const specs = useMemo(() => (manifest.length ? curatedDistrictSpecs(manifest) : []), [manifest])
  const { snapshots: loaded, loading } = useIndicatorSnapshots(specs)
  if (!district) return { indicators: [], loading: false }
  if (loading) return { indicators: [], loading: true }
  return { indicators: loaded.map((snap) => readIndicator(snap, district)), loading: false }
}
