'use client'

import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import type { DatasetManifestEntry, MeasureSpec } from '@/types'
import { resolveMeasure } from '@/lib/formatDataValue'
import { buildRegionModel, type RegionModel } from '@/lib/regionModel'

export function useActiveDataset(): DatasetManifestEntry | null {
  const { manifest, id } = useAppStore(useShallow((s) => ({ manifest: s.datasetManifest, id: s.currentDataset })))
  return useMemo(() => manifest.find((d) => d.id === id) ?? null, [manifest, id])
}

/** The MeasureSpec every view formats the active dataset + metric with. */
export function useActiveMeasure(): MeasureSpec {
  const dataset = useActiveDataset()
  const { metric, unit } = useAppStore(useShallow((s) => ({ metric: s.selectedMetric, unit: s.currentDatasetUnit })))
  return useMemo(() => resolveMeasure(dataset, metric, unit), [dataset, metric, unit])
}

/** Ranks, shares, means and previous observations for the regions on screen. */
export function useRegionModel(): RegionModel | null {
  const measure = useActiveMeasure()
  const { data, level, year, seriesData } = useAppStore(
    useShallow((s) => ({ data: s.data, level: s.currentDatasetLevel, year: s.currentYear, seriesData: s.seriesData })),
  )
  return useMemo(
    () => buildRegionModel({ data, level, year, additive: measure.additive, seriesData }),
    [data, level, year, measure.additive, seriesData],
  )
}

/** The selected region's name at the active level, or null. */
export function useSelectedRegion(): string | null {
  return useAppStore((s) => s.selectedProvince ?? s.selectedDistrict)
}
