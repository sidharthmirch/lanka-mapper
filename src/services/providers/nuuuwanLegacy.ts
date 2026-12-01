/** Legacy per-file CBSL series from nuuuwan (provincial council revenue), still used by the fallback manifest entry `nuuuwan:cbsl-provincial-revenue`. */
import axios from 'axios'
import type { ProvinceData } from '@/types'
import { parseNumericCell, parsePeriodKey } from '@/lib/measure'
import { getCached, normalizeProvince, setCache } from './shared'
import type { DatasetProvider, FetchOptions } from './types'

const NUUUWAN_BASE_URL = 'https://raw.githubusercontent.com/nuuuwan/lanka_data_timeseries/data/sources/cbsl'

interface NuuuwanTimeseries {
  source_id: string
  category: string
  sub_category: string
  scale: string
  unit: string
  frequency_name: string
  footnotes: Record<string, string>
  cleaned_data: Record<string, number>
}

const LEGACY_NUUUWAN_PROVINCES: string[] = [
  'Central', 'Eastern', 'North-Central', 'North-Western',
  'Northern', 'Sabaragamuwa', 'Southern', 'Uva', 'Western',
]

const LEGACY_NUUUWAN_REVENUE_CATEGORIES: string[] = [
  'Total Revenue',
  'Excise Duty on Liquor',
  'Stamp Duty',
  'Turnover Tax',
  'Licence Fee - Liquor',
  'Licence Fee - Vehicles',
  'Licence Fee - Others',
  'Profit and Dividends',
  'Other Revenue',
]

function buildLegacyNuuuwanUrl(category: string, province: string): string {
  const filename = `cbsl.Analysis of Revenue Collection of Provincial Councils-${category}-${province}.Annual.json`
  return `${NUUUWAN_BASE_URL}/${encodeURIComponent(filename)}`
}

async function fetchLegacyNuuuwanTimeseries(category: string, province: string, options: FetchOptions = {}): Promise<NuuuwanTimeseries | null> {
  const forceRefresh = Boolean(options.forceRefresh)
  const url = buildLegacyNuuuwanUrl(category, province)
  const cacheKey = `legacy-nuuuwan-${category}-${province}`
  const cached = getCached<NuuuwanTimeseries>(cacheKey, forceRefresh)
  if (cached) return cached

  try {
    const { data } = await axios.get<NuuuwanTimeseries>(url)
    setCache(cacheKey, data)
    return data
  } catch {
    return null
  }
}

async function fetchLegacyNuuuwanProvinceData(year: number, category: string, options: FetchOptions = {}): Promise<ProvinceData[]> {
  const results = await Promise.allSettled(
    LEGACY_NUUUWAN_PROVINCES.map(async (province) => {
      const timeseries = await fetchLegacyNuuuwanTimeseries(category, province, options)
      if (!timeseries) return null

      const raw = Object.entries(timeseries.cleaned_data ?? {})
        .find(([key]) => parsePeriodKey(key)?.year === year)?.[1]
      const value = parseNumericCell(raw)
      if (value === null) return null

      const normalized = normalizeProvince(province)
      return {
        name: normalized,
        province: normalized,
        value,
        originalName: province,
        originalProvince: province,
        originalValue: raw,
      } as ProvinceData
    }),
  )

  return results
    .filter((result): result is PromiseFulfilledResult<ProvinceData | null> => result.status === 'fulfilled')
    .map((result) => result.value)
    .filter((entry): entry is ProvinceData => entry !== null)
}

/** No `fetchSeries`: the series is assembled year by year from the province rows. */
export const nuuuwanLegacyProvider: DatasetProvider = {
  async fetchTable(year, _path, options) {
    const category = LEGACY_NUUUWAN_REVENUE_CATEGORIES[0]
    const provinceRows = await fetchLegacyNuuuwanProvinceData(year, category, options)
    return {
      columns: ['Province', category],
      rows: provinceRows.map((row) => [row.name, row.value]),
    }
  },

  async fetchDistrictRows() {
    return []
  },

  async fetchProvinceRows(year, _path, valueColumn, options) {
    const category = valueColumn || LEGACY_NUUUWAN_REVENUE_CATEGORIES[0]
    return fetchLegacyNuuuwanProvinceData(year, category, options)
  },

  async inferLevel() {
    return 'province'
  },
}
