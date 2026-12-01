/**
 * Canonical Sri Lankan regions and the upstream spellings that map to them.
 * Canonical names are the `name` properties in `public/data/sri-lanka-districts.geojson`
 * (25) and `sri-lanka-provinces.geojson` (9); the choropleth joins on them.
 *
 * Import-free on purpose: `scripts/validate-datasets.mjs` loads it directly
 * (Node type stripping) to check upstream rows with the app's rules.
 */

export const DISTRICTS = [
  'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha',
  'Hambantota', 'Jaffna', 'Kalutara', 'Kandy', 'Kegalle', 'Kilinochchi', 'Kurunegala',
  'Mannar', 'Matale', 'Matara', 'Moneragala', 'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa',
  'Puttalam', 'Ratnapura', 'Trincomalee', 'Vavuniya',
] as const

export const PROVINCES = [
  'Central Province', 'Eastern Province', 'North Central Province', 'North Western Province',
  'Northern Province', 'Sabaragamuwa Province', 'Southern Province', 'Uva Province', 'Western Province',
] as const

export type DistrictName = (typeof DISTRICTS)[number]
export type ProvinceName = (typeof PROVINCES)[number]

export const DISTRICT_TO_PROVINCE: Record<DistrictName, ProvinceName> = {
  Colombo: 'Western Province', Gampaha: 'Western Province', Kalutara: 'Western Province',
  Kandy: 'Central Province', Matale: 'Central Province', 'Nuwara Eliya': 'Central Province',
  Galle: 'Southern Province', Matara: 'Southern Province', Hambantota: 'Southern Province',
  Jaffna: 'Northern Province', Kilinochchi: 'Northern Province', Mannar: 'Northern Province',
  Vavuniya: 'Northern Province', Mullaitivu: 'Northern Province',
  Batticaloa: 'Eastern Province', Ampara: 'Eastern Province', Trincomalee: 'Eastern Province',
  Kurunegala: 'North Western Province', Puttalam: 'North Western Province',
  Anuradhapura: 'North Central Province', Polonnaruwa: 'North Central Province',
  Badulla: 'Uva Province', Moneragala: 'Uva Province',
  Ratnapura: 'Sabaragamuwa Province', Kegalle: 'Sabaragamuwa Province',
}

/** Upstream spellings (lowercased, "District" suffix and punctuation removed) → canonical district. Each was seen upstream; canonical names need no entry. */
const DISTRICT_ALIASES: Record<string, DistrictName> = {
  amparai: 'Ampara',
  batticoloa: 'Batticaloa', // CBSL banking-sector series
  manner: 'Mannar', // CBSL banking-sector series
  monaragala: 'Moneragala', // LDFLK, CBSL, SLBFE
  mullative: 'Mullaitivu', // SLBFE 2020
  mullativu: 'Mullaitivu',
  mullativ: 'Mullaitivu',
  mulativu: 'Mullaitivu', // CBSL banking-sector series
  mulativ: 'Mullaitivu',
  mulllativu: 'Mullaitivu', // data.gov.lk crime 2010–2012
  'nuwaraeliya': 'Nuwara Eliya',
  puttalum: 'Puttalam', // SLBFE 2020
  puttlam: 'Puttalam',
  rathnapura: 'Ratnapura', // LDFLK accommodations, SLBFE
  hambanthota: 'Hambantota',
  kilinochchiya: 'Kilinochchi',
  vavunia: 'Vavuniya', // data.gov.lk
  kurunagala: 'Kurunegala', // data.gov.lk
  polannaruwa: 'Polonnaruwa', // data.gov.lk
  trinco: 'Trincomalee',
  // data.gov.lk crime tables label some columns by police division groups.
  'colombo mt laviniya nugegoda': 'Colombo',
  'colombo mt lavinia nugegoda': 'Colombo',
  'kegalle kegalle sithawakapura0': 'Kegalle',
  'kegalle kegalle sithawakapura': 'Kegalle',
}

const PROVINCE_ALIASES: Record<string, ProvinceName> = {
  western: 'Western Province',
  central: 'Central Province',
  southern: 'Southern Province',
  northern: 'Northern Province',
  nothern: 'Northern Province', // data.gov.lk provincial GDP
  eastern: 'Eastern Province',
  'north western': 'North Western Province',
  'north central': 'North Central Province',
  'northwestern': 'North Western Province',
  'northcentral': 'North Central Province',
  uva: 'Uva Province',
  sabaragamuwa: 'Sabaragamuwa Province',
}

/** Lowercase, drop "District"/"Province" suffixes, punctuation and extra spaces. */
export function regionKey(raw: string): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[()\[\],.]/g, ' ')
    .replace(/[-_–/]+/g, ' ')
    .replace(/\b(?:district|province|provincial council|dist)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const DISTRICT_BY_KEY = new Map<string, DistrictName>([
  ...DISTRICTS.map((d) => [regionKey(d), d] as [string, DistrictName]),
  ...Object.entries(DISTRICT_ALIASES).map(([k, d]) => [regionKey(k), d] as [string, DistrictName]),
  ...DISTRICTS.map((d) => [regionKey(d).replace(/\s+/g, ''), d] as [string, DistrictName]),
])
const PROVINCE_BY_KEY = new Map<string, ProvinceName>([
  ...PROVINCES.map((p) => [regionKey(p), p] as [string, ProvinceName]),
  ...Object.entries(PROVINCE_ALIASES).map(([k, p]) => [regionKey(k), p] as [string, ProvinceName]),
])

/** Canonical district for an upstream label, or null if it is not one of the 25. */
export function resolveDistrict(raw: string): DistrictName | null {
  const key = regionKey(raw)
  if (!key) return null
  return DISTRICT_BY_KEY.get(key) ?? DISTRICT_BY_KEY.get(key.replace(/\s+/g, '')) ?? null
}

/** Canonical province for an upstream label, or null if it is not one of the 9. */
export function resolveProvince(raw: string): ProvinceName | null {
  const key = regionKey(raw)
  if (!key) return null
  return PROVINCE_BY_KEY.get(key) ?? PROVINCE_BY_KEY.get(key.replace(/\s+/g, '')) ?? null
}

/** Every alias spelling (lowercase keys) for a level, longest first, for tail/segment matching. */
export function regionAliasKeys(level: 'district' | 'province'): Array<{ key: string; canonical: string }> {
  const source: Map<string, string> = level === 'district' ? DISTRICT_BY_KEY : PROVINCE_BY_KEY
  return Array.from(source.entries())
    .map(([key, canonical]) => ({ key, canonical: canonical as string }))
    .sort((a, b) => b.key.length - a.key.length)
}

/** Aggregate labels, never a region: national totals, "all regions", grand totals, subtotals. Province subtotals in a district table are the caller's job (they resolve as provinces). */
const TOTAL_LABEL_RE =
  /^(?:grand\s+)?total(?:\s+.*)?$|^sub[\s-]?total\b|^(?:sri\s*lanka|all\s*island|island[\s-]*wide|all(?:\s+(?:regions?|districts?|provinces?|areas?|sectors?|ports?|countries))?|national|overall|whole\s+country|country\s+total)$|\btotal$/i

export function isTotalLabel(raw: string): boolean {
  const t = String(raw ?? '').replace(/[()*:.]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return false
  return TOTAL_LABEL_RE.test(t)
}
