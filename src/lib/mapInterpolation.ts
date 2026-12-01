import type { MapData } from '@/types'
import { isProvinceName } from '@/lib/regionNames'

function lerpValues(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function observed(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** A region's value at linear time t between two data years. Missing is "no data", never 0: interpolate only when both endpoints were observed, else show the one observed endpoint only at its own year. A real 0 interpolates normally. */
function interpolateObserved(
  values: Record<number, number> | undefined,
  y0: number,
  y1: number,
  t: number,
): number | undefined {
  const v0 = values?.[y0]
  const v1 = values?.[y1]
  if (observed(v0) && observed(v1)) return lerpValues(v0, v1, t)
  if (observed(v0) && t <= 0) return v0
  if (observed(v1) && t >= 1) return v1
  return undefined
}

/** Map rows from a series at linear time t between two data years: one row per series region at the dataset's level. A province key that is not one of the nine provinces has no polygon and is skipped. */
export function buildMapDataInterpolated(
  seriesData: Record<string, Record<number, number>>,
  y0: number,
  y1: number,
  t: number,
  level: 'district' | 'province' | 'national' | null,
): MapData[] {
  if (!level || level === 'national') {
    return []
  }

  const rows: MapData[] = []
  for (const name of Object.keys(seriesData)) {
    if (level === 'province' && !isProvinceName(name)) continue
    const value = interpolateObserved(seriesData[name], y0, y1, t)
    if (value === undefined) continue
    rows.push(level === 'district' ? { name, district: name, value } : { name, value })
  }
  return rows
}

/** Map rows for one data year of a series; a year the source did not report is omitted, a real 0 stays. */
export function buildMapDataAtYear(
  seriesData: Record<string, Record<number, number>>,
  year: number,
  level: 'district' | 'province' | 'national' | null,
): MapData[] {
  return buildMapDataInterpolated(seriesData, year, year, 0, level)
}
