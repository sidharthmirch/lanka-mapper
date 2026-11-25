'use client'

import { useEffect, useState } from 'react'
import { fetchDatasetSeries, normalizeDistrict } from '@/services/dataService'
import { resolveMeasure } from '@/lib/formatDataValue'
import type { DatasetManifestEntry, MeasureSpec } from '@/types'

/** The curated district indicators (public/data/local) shown in a region profile. */
export const DISTRICT_INDICATORS: ReadonlyArray<{ id: string; label: string; metric?: string }> = [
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

interface IndicatorSnapshot {
  entry: DatasetManifestEntry
  label: string
  measure: MeasureSpec
  year: number
  /** lowercased district → value at `year` */
  values: Map<string, number>
  domain: number[]
}

export interface DistrictIndicator {
  datasetId: string
  label: string
  measure: MeasureSpec
  year: number
  value: number | null
  rank: number | null
  count: number
  domain: number[]
}

const snapshots = new Map<string, Promise<IndicatorSnapshot | null>>()

/** Latest year's district values, via the data service's own local-dataset fetch. */
function loadSnapshot(entry: DatasetManifestEntry, label: string, metricName?: string): Promise<IndicatorSnapshot | null> {
  const cached = snapshots.get(entry.id)
  if (cached) return cached
  const metric = metricName && entry.metrics.includes(metricName) ? metricName : entry.defaultMetric
  const promise = fetchDatasetSeries(entry.id, metric)
    .then((series) => {
      let year = -Infinity
      for (const point of series) {
        for (const key of Object.keys(point.values)) year = Math.max(year, Number(key))
      }
      if (!Number.isFinite(year)) return null
      const values = new Map<string, number>()
      for (const point of series) {
        const v = point.values[year]
        const key = normalizeDistrict(point.name).toLowerCase()
        if (Number.isFinite(v) && !values.has(key)) values.set(key, v)
      }
      return {
        entry,
        label,
        measure: resolveMeasure(entry, metric),
        year,
        values,
        domain: Array.from(values.values()),
      }
    })
    .catch(() => null)
  snapshots.set(entry.id, promise)
  return promise
}

/**
 * Each curated indicator's value and rank (1 = highest) for one district.
 * Loads once per session; switching regions is instant.
 */
export function useDistrictIndicators(
  district: string | null,
  manifest: DatasetManifestEntry[],
): { indicators: DistrictIndicator[]; loading: boolean } {
  const [loaded, setLoaded] = useState<IndicatorSnapshot[] | null>(null)

  useEffect(() => {
    if (manifest.length === 0) return undefined
    let cancelled = false
    const entries = DISTRICT_INDICATORS
      .map(({ id, label, metric }) => ({ entry: manifest.find((d) => d.id === id), label, metric }))
      .filter((x): x is { entry: DatasetManifestEntry; label: string; metric: string | undefined } => Boolean(x.entry))
    void Promise.all(entries.map(({ entry, label, metric }) => loadSnapshot(entry, label, metric))).then((results) => {
      if (!cancelled) setLoaded(results.filter((r): r is IndicatorSnapshot => r !== null))
    })
    return () => {
      cancelled = true
    }
  }, [manifest])

  if (!district || !loaded) return { indicators: [], loading: Boolean(district) && !loaded }
  const key = normalizeDistrict(district).toLowerCase()
  const indicators = loaded.map((snap): DistrictIndicator => {
    const value = snap.values.get(key) ?? null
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
      measure: snap.measure,
      year: snap.year,
      value,
      rank,
      count: snap.values.size,
      domain: snap.domain,
    }
  })
  return { indicators, loading: false }
}
