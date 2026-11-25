import { PROVINCE_TO_DISTRICTS } from '@/lib/mapInterpolation'

/** District → province, derived from the one province table the map already uses. */
export const DISTRICT_TO_PROVINCE: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(PROVINCE_TO_DISTRICTS).flatMap(([province, districts]) => districts.map((d) => [d, province])),
)

const PROVINCE_BY_LOWER = new Map(Object.keys(PROVINCE_TO_DISTRICTS).map((p) => [p.toLowerCase(), p]))
const PROVINCE_BY_SHORT = new Map(
  Object.keys(PROVINCE_TO_DISTRICTS).map((p) => [p.replace(/\s+province$/i, '').replace(/-/g, ' ').toLowerCase(), p]),
)
const DISTRICT_BY_LOWER = new Map(Object.keys(DISTRICT_TO_PROVINCE).map((d) => [d.toLowerCase(), d]))

export const DISTRICT_COUNT = DISTRICT_BY_LOWER.size
export const PROVINCE_COUNT = PROVINCE_BY_LOWER.size

/** "Western", "western province", "North-Central" → "Western Province" / "North Central Province". */
export function canonicalProvinceName(name: string): string | null {
  const lowered = name.trim().toLowerCase()
  return PROVINCE_BY_LOWER.get(lowered)
    ?? PROVINCE_BY_SHORT.get(lowered.replace(/\s+province$/, '').replace(/-/g, ' '))
    ?? null
}

export function provinceOfDistrict(district: string): string | null {
  const canonical = DISTRICT_BY_LOWER.get(district.trim().toLowerCase())
  return canonical ? DISTRICT_TO_PROVINCE[canonical] : null
}

export function sameRegion(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase())
}
