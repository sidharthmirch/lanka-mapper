import type { MapData } from '@/types'

export const PROVINCE_TO_DISTRICTS: Record<string, string[]> = {
  'Western Province': ['Colombo', 'Gampaha', 'Kalutara'],
  'Central Province': ['Kandy', 'Matale', 'Nuwara Eliya'],
  'Southern Province': ['Galle', 'Matara', 'Hambantota'],
  'Northern Province': ['Jaffna', 'Kilinochchi', 'Mannar', 'Vavuniya', 'Mullaitivu'],
  'Eastern Province': ['Batticaloa', 'Ampara', 'Trincomalee'],
  'North Western Province': ['Kurunegala', 'Puttalam'],
  'North Central Province': ['Anuradhapura', 'Polonnaruwa'],
  'Uva Province': ['Badulla', 'Moneragala'],
  'Sabaragamuwa Province': ['Ratnapura', 'Kegalle'],
}

export function lerpValues(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function observed(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/**
 * A region's value at linear time t between two data years. A missing
 * observation is "no data", never 0: we only interpolate when both endpoints
 * were observed, and otherwise show the one observed endpoint only at its own
 * year. A real 0 is a value and interpolates like any other.
 */
export function interpolateObserved(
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

  if (level === 'district') {
    const rows: MapData[] = []
    for (const name of Object.keys(seriesData)) {
      const value = interpolateObserved(seriesData[name], y0, y1, t)
      if (value !== undefined) rows.push({ name, district: name, value })
    }
    return rows
  }

  const expanded: MapData[] = []
  for (const provinceName of Object.keys(seriesData)) {
    const value = interpolateObserved(seriesData[provinceName], y0, y1, t)
    if (value === undefined) continue
    const districts = PROVINCE_TO_DISTRICTS[provinceName] ?? []
    for (const d of districts) {
      expanded.push({ name: d, district: d, value, originalName: provinceName })
    }
  }
  return expanded
}
