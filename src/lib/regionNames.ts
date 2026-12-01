import {
  DISTRICTS,
  DISTRICT_TO_PROVINCE as CANONICAL_DISTRICT_TO_PROVINCE,
  PROVINCES,
  resolveDistrict,
  resolveProvince,
} from '@/lib/regions'

/** Selection-side helpers over the canonical region table in `regions.ts`. */

/** District → province, indexable by any string (unknown names return undefined). */
export const DISTRICT_TO_PROVINCE: Readonly<Record<string, string>> = CANONICAL_DISTRICT_TO_PROVINCE

export const DISTRICT_COUNT = DISTRICTS.length
export const PROVINCE_COUNT = PROVINCES.length

/** "Western", "western province", "North-Central" → "Western Province" / "North Central Province". */
export function canonicalProvinceName(name: string): string | null {
  return resolveProvince(name)
}

export function provinceOfDistrict(district: string): string | null {
  const canonical = resolveDistrict(district)
  return canonical ? CANONICAL_DISTRICT_TO_PROVINCE[canonical] : null
}

const PROVINCE_NAMES: ReadonlySet<string> = new Set(PROVINCES)

/** One of the nine canonical province names (a `sri-lanka-provinces.geojson` feature). */
export function isProvinceName(name: string): boolean {
  return PROVINCE_NAMES.has(name)
}

/**
 * Province entries keyed by lowercased province → the same entries keyed by
 * each of the province's districts. The one place provincial values meet
 * district geometry: the map painting a province dataset on district (or city)
 * polygons. Everything else reads one row per province.
 */
export function byDistrictOfProvince<T>(byProvince: ReadonlyMap<string, T>): Map<string, T> {
  const out = new Map<string, T>()
  for (const district of DISTRICTS) {
    const entry = byProvince.get(CANONICAL_DISTRICT_TO_PROVINCE[district].toLowerCase())
    if (entry !== undefined) out.set(district.toLowerCase(), entry)
  }
  return out
}
