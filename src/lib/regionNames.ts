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
