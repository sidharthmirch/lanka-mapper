'use client'

import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { MAP_DECISIONS } from '@/lib/mapDecisions'
import { DISTRICT_COUNT, PROVINCE_COUNT } from '@/lib/regionNames'
import { buildDisplayBase, buildDisplayFrame, type DisplayBase, type DisplayFrame } from '@/lib/displayedValues'
import { measureSignature } from '@/lib/measure'
import { buildRegionModel, type RegionModel } from '@/lib/regionModel'
import { flaggedPredicate, valueQuality } from '@/lib/qualityRegister'
import { useActiveDataset, useActiveMeasure } from './useAnalysis'

export type DisplayedValues = DisplayBase & DisplayFrame & {
  /** The raw rows on screen (published values). */
  rawRows: NonNullable<ReturnType<typeof useAppStore.getState>['data']>
  /** Ranks, means and previous observations of the displayed values. */
  model: RegionModel | null
}

/** Series-level results shared by every reader of the model and across playback frames: one normalised series and classification per dataset + metric + level + choice. Weakly keyed on seriesData (rows for single-year datasets), so a new payload drops old entries. */
const BASE_CACHE = new WeakMap<object, Map<string, DisplayBase>>()

function cachedBase(owner: object, key: string, build: () => DisplayBase): DisplayBase {
  let byKey = BASE_CACHE.get(owner)
  if (!byKey) {
    byKey = new Map()
    BASE_CACHE.set(owner, byKey)
  }
  let base = byKey.get(key)
  if (!base) {
    base = build()
    byKey.set(key, base)
  }
  return base
}

const NO_ROWS: never[] = []

/**
 * The one "displayed value" model (map tab, legend, tooltips, rankings,
 * snapshot stats, region profile, plots): raw data + series and the map
 * decision in, displayed rows / series / measure / classes out.
 */
export function useDisplayedValues(): DisplayedValues {
  const dataset = useActiveDataset()
  const rawMeasure = useActiveMeasure()
  const { metric, level, valueMode, seriesData, data, year, frame, changeBase } = useAppStore(useShallow((s) => ({
    metric: s.selectedMetric,
    level: s.currentDatasetLevel,
    valueMode: s.valueMode,
    seriesData: s.seriesData,
    data: s.data,
    year: s.currentYear,
    frame: s.mapFrame,
    changeBase: s.changeBase,
  })))

  const hasSeries = Object.keys(seriesData).length > 0
  // Single-year datasets classify on the rows; time series never depend on the frame's rows.
  const rowsForBase = hasSeries ? null : data
  const base = useMemo(() => {
    const key = [dataset?.id, metric, level, valueMode, measureSignature(rawMeasure), rawMeasure.sourceDecimals, hasSeries ? '' : year].join('|')
    const owner = (hasSeries ? seriesData : rowsForBase) ?? BASE_CACHE
    return cachedBase(owner, key, () => buildDisplayBase({
      entry: dataset,
      metric,
      level,
      rawMeasure,
      valueMode,
      seriesData,
      data: rowsForBase,
      year,
      decisions: MAP_DECISIONS,
      flagged: flaggedPredicate(dataset?.id, metric),
      quality: dataset ? (region, y) => valueQuality(dataset.id, metric, region, y) : null,
    }))
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `year` only matters without a series
  }, [dataset, metric, level, valueMode, rawMeasure, seriesData, rowsForBase, hasSeries ? 0 : year])

  const expected = level === 'province' ? PROVINCE_COUNT : DISTRICT_COUNT
  const frameModel = useMemo(() => buildDisplayFrame(base, data, year, frame, expected), [base, data, year, frame, expected])

  // During playback the model names the year on screen (the frame's nearer data year), not the year playback started from.
  const shownYear = frame ? (frame.t < 0.5 ? frame.y0 : frame.y1) : year
  const model = useMemo(
    () => buildRegionModel({
      data: frameModel.rows,
      level,
      year: shownYear,
      additive: base.measure.additive,
      seriesData: base.series.values,
      baseYear: changeBase,
    }),
    [frameModel.rows, level, shownYear, base.measure.additive, base.series.values, changeBase],
  )

  return { ...base, ...frameModel, rawRows: data ?? NO_ROWS, model }
}
