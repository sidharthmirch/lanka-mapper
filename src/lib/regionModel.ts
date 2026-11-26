import type { MapData } from '@/types'
import { DISTRICT_COUNT, PROVINCE_COUNT, provinceOfDistrict } from '@/lib/regionNames'

export interface RegionRow {
  name: string
  value: number
  /** Competition rank by value, 1 = highest; ties share a rank. */
  rank: number
  /** Share of the listed regions' total. Null for non-additive measures. */
  share: number | null
  province: string | null
  /** The region's most recent earlier observation, if the series has one. */
  previous: { year: number; value: number } | null
}

/**
 * The one per-year view of the regions every panel reads (inspector, rankings,
 * table, tooltip, region profile), so a rank or share is computed once.
 */
export interface RegionModel {
  level: 'district' | 'province'
  year: number
  /** Sorted by value, highest first. */
  rows: RegionRow[]
  byName: Map<string, RegionRow>
  count: number
  /** How many regions exist at this level (25 districts / 9 provinces). */
  expectedCount: number
  /** Sum across regions; null for non-additive measures. */
  total: number | null
  /** Unweighted mean of the regions. */
  mean: number
  median: number
  domain: number[]
  /** Unweighted mean of each province's districts (district data only). */
  provinceMeans: Map<string, number>
}

interface BuildRegionModelInput {
  data: MapData[] | null
  level: 'district' | 'province' | 'national' | null
  year: number
  additive: boolean
  seriesData?: Record<string, Record<number, number>>
  /** Measure change from this year for every region; null or absent = each region's previous observation. */
  baseYear?: number | null
}

function previousObservation(values: Record<number, number> | undefined, year: number): RegionRow['previous'] {
  if (!values) return null
  let best: RegionRow['previous'] = null
  for (const key of Object.keys(values)) {
    const y = Number(key)
    const v = values[y]
    if (y < year && Number.isFinite(v) && (!best || y > best.year)) best = { year: y, value: v }
  }
  return best
}

function baseObservation(values: Record<number, number> | undefined, baseYear: number): RegionRow['previous'] {
  const v = values?.[baseYear]
  return v !== undefined && Number.isFinite(v) ? { year: baseYear, value: v } : null
}

export function buildRegionModel({ data, level, year, additive, seriesData = {}, baseYear = null }: BuildRegionModelInput): RegionModel | null {
  if (!data || data.length === 0 || (level !== 'district' && level !== 'province')) return null

  // Province datasets arrive expanded onto districts; collapse back to one row per province.
  const unique = new Map<string, { name: string; value: number }>()
  for (const row of data) {
    if (!Number.isFinite(row.value)) continue
    const name = level === 'province' && typeof row.originalName === 'string' && row.originalName ? row.originalName : row.name
    const key = name.toLowerCase()
    if (!unique.has(key)) unique.set(key, { name, value: row.value })
  }
  const entries = Array.from(unique.values()).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
  if (entries.length === 0) return null

  const seriesKeyByLower = new Map(Object.keys(seriesData).map((k) => [k.toLowerCase(), k]))
  // A chosen base applies only when it is earlier and at least one region was observed in it.
  const base = baseYear !== null && baseYear < year && Object.values(seriesData).some((v) => Number.isFinite(v[baseYear])) ? baseYear : null
  let total = 0
  for (const e of entries) total += e.value

  const rows: RegionRow[] = []
  entries.forEach((entry, index) => {
    const tiedWithPrevious = index > 0 && entries[index - 1].value === entry.value
    const rank = tiedWithPrevious ? rows[index - 1].rank : index + 1
    const seriesKey = seriesKeyByLower.get(entry.name.toLowerCase())
    rows.push({
      name: entry.name,
      value: entry.value,
      rank,
      share: additive && total !== 0 ? entry.value / total : null,
      province: level === 'district' ? provinceOfDistrict(entry.name) : entry.name,
      previous: !seriesKey ? null
        : base !== null ? baseObservation(seriesData[seriesKey], base)
          : previousObservation(seriesData[seriesKey], year),
    })
  })

  const values = rows.map((r) => r.value)
  const sortedAsc = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sortedAsc.length / 2)
  const median = sortedAsc.length % 2 ? sortedAsc[mid] : (sortedAsc[mid - 1] + sortedAsc[mid]) / 2

  const provinceSums = new Map<string, { sum: number; n: number }>()
  if (level === 'district') {
    for (const row of rows) {
      if (!row.province) continue
      const acc = provinceSums.get(row.province) ?? { sum: 0, n: 0 }
      acc.sum += row.value
      acc.n += 1
      provinceSums.set(row.province, acc)
    }
  }

  return {
    level,
    year,
    rows,
    byName: new Map(rows.map((r) => [r.name.toLowerCase(), r])),
    count: rows.length,
    expectedCount: level === 'district' ? DISTRICT_COUNT : PROVINCE_COUNT,
    total: additive ? total : null,
    mean: total / rows.length,
    median,
    domain: values,
    provinceMeans: new Map(Array.from(provinceSums.entries()).map(([p, { sum, n }]) => [p, sum / n])),
  }
}
