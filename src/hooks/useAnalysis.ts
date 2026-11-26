'use client'

import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import type { DatasetManifestEntry, MeasureSpec } from '@/types'
import { resolveMeasure } from '@/lib/formatDataValue'
import { buildRegionModel, type RegionModel } from '@/lib/regionModel'
import { defaultPlotSeries } from '@/lib/seriesOrder'

export function useActiveDataset(): DatasetManifestEntry | null {
  const { manifest, id } = useAppStore(useShallow((s) => ({ manifest: s.datasetManifest, id: s.currentDataset })))
  return useMemo(() => manifest.find((d) => d.id === id) ?? null, [manifest, id])
}

/**
 * The MeasureSpec every view formats the active dataset + metric with.
 * Re-resolved whenever a payload lands: for LDFLK tables the data layer learns
 * `sourceDecimals` only after the table loads and writes it onto the manifest
 * entry in place, so a spec memoized at selection time would miss it.
 */
export function useActiveMeasure(): MeasureSpec {
  const dataset = useActiveDataset()
  // A boolean, not `data` itself, so playback frames do not re-render every consumer.
  const { metric, unit, tableData, loaded } = useAppStore(useShallow((s) => ({
    metric: s.selectedMetric,
    unit: s.currentDatasetUnit,
    tableData: s.tableData,
    loaded: s.data !== null,
  })))
  return useMemo(
    () => ({ ...resolveMeasure(dataset, metric, unit) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- payload identity is the re-resolve signal
    [dataset, metric, unit, tableData, loaded],
  )
}

/** Ranks, shares, means and previous observations for the regions on screen. */
export function useRegionModel(): RegionModel | null {
  const measure = useActiveMeasure()
  const { data, level, year, seriesData, baseYear } = useAppStore(
    useShallow((s) => ({ data: s.data, level: s.currentDatasetLevel, year: s.currentYear, seriesData: s.seriesData, baseYear: s.changeBase })),
  )
  return useMemo(
    () => buildRegionModel({ data, level, year, additive: measure.additive, seriesData, baseYear }),
    [data, level, year, measure.additive, seriesData, baseYear],
  )
}

/** The selected region's name at the active level, or null. */
export function useSelectedRegion(): string | null {
  return useAppStore((s) => s.selectedProvince ?? s.selectedDistrict)
}

/**
 * The series the Plots tab draws. Until the reader picks series, the default
 * comes from `drawn` (the values on screen: the rate when a rate is shown),
 * plus the selected and compared regions; after that, the reader's list.
 */
export function usePlotSeriesSelection(drawn: Record<string, Record<number, number>>): string[] {
  const { stored, auto, selected, compared } = useAppStore(useShallow((s) => ({
    stored: s.plotSeriesSelection,
    auto: s.plotSeriesAuto,
    selected: s.selectedProvince ?? s.selectedDistrict,
    compared: s.comparisonRegions,
  })))
  return useMemo(
    () => (auto ? defaultPlotSeries(drawn, [selected, ...compared]) : stored),
    [auto, drawn, selected, compared, stored],
  )
}
