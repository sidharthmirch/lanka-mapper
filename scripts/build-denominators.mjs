/**
 * Build src/data/denominators.json: the land areas and resident populations
 * that src/lib/normalize.ts divides additive totals by (digest R1.3–R1.5).
 *
 *   node scripts/build-denominators.mjs          # write the file
 *   node scripts/build-denominators.mjs --check  # exit 1 if the file is stale
 *
 * Inputs (all committed, so the output is deterministic and offline):
 *   - public/data/sri-lanka-districts.geojson / sri-lanka-provinces.geojson
 *     → geodesic area with @turf/turf `area` (never planar Web Mercator).
 *   - OFFICIAL_LAND_AREA_KM2 below → the published land area (inland water
 *     excluded). The simplified geojson includes lagoons and tanks and is
 *     generalised, so where it deviates from the official figure by more than
 *     AREA_TOLERANCE the stored value is the official one (`basis: 'official'`).
 *   - public/data/local/population-by-district-census.json → district census
 *     counts (persons), kept only for years whose district boundaries match
 *     today's 25 districts (DISTRICT_CENSUS_FROM).
 *   - public/data/snapshots/nuuuwan-all.json, CBSL "Population Statistics-
 *     Mid-Year Population by Province" ('000) → province mid-year estimates.
 *   - Province census years = sum of that year's district census counts,
 *     including pre-split parent districts (province boundaries are stable
 *     since 1889, district splits all stayed inside one province).
 *
 * The same `buildDenominators()` is imported by scripts/validate-datasets.mjs
 * to check the committed JSON is in sync with these inputs.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as turf from '@turf/turf'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
export const OUTPUT_PATH = path.join(ROOT, 'src/data/denominators.json')

/** Relative deviation of geodesic from official land area above which the official figure is stored. */
export const AREA_TOLERANCE = 0.01

/**
 * Land area (km², inland water excluded) by district. Department of Census
 * and Statistics, Statistical Abstract, Table 1.1 "Area of Sri Lanka by
 * province and district" (Survey Department figures; total 65,610 km², land
 * 62,705 km², inland water 2,905 km²).
 */
export const OFFICIAL_LAND_AREA_KM2 = {
  Colombo: 676, Gampaha: 1341, Kalutara: 1576,
  Kandy: 1917, Matale: 1952, 'Nuwara Eliya': 1706,
  Galle: 1617, Matara: 1270, Hambantota: 2496,
  Jaffna: 929, Kilinochchi: 1205, Mannar: 1880, Vavuniya: 1861, Mullaitivu: 2415,
  Batticaloa: 2610, Ampara: 4222, Trincomalee: 2529,
  Kurunegala: 4624, Puttalam: 2882,
  Anuradhapura: 6664, Polonnaruwa: 3077,
  Badulla: 2827, Moneragala: 5508,
  Ratnapura: 3236, Kegalle: 1685,
}
const OFFICIAL_AREA_SOURCE = 'Department of Census and Statistics, Statistical Abstract, Table 1.1 "Area of Sri Lanka by province and district" (land area, inland water excluded; Survey Department)'
const OFFICIAL_LAND_TOTAL_KM2 = 62705

/**
 * First census year whose district boundaries match today's. Earlier counts in
 * the census file are for the parent district before a split (Gampaha left
 * Colombo in 1978, Mullaitivu was carved from Jaffna/Mannar/Vavuniya in 1978,
 * Kilinochchi from Jaffna in 1984), so the 1981 census is the first on today's
 * boundaries for every district but Jaffna, whose 1981 count still includes
 * Kilinochchi. Earlier years still feed province sums.
 */
export const DISTRICT_CENSUS_FROM = { default: 1981, Jaffna: 2012 }
/** Before 1891 Uva, Sabaragamuwa and North Central were not yet separate provinces. */
export const PROVINCE_CENSUS_FROM = 1891

const CENSUS_FILE = 'public/data/local/population-by-district-census.json'
const SNAPSHOT_FILE = 'public/data/snapshots/nuuuwan-all.json'
const PROVINCE_ESTIMATE_CATEGORY = 'Population Statistics-Mid-Year Population by Province'

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
const round1 = (v) => Math.round(v * 10) / 10
const sortKeys = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]))

async function loadRegions() {
  try {
    return await import(pathToFileURL(path.join(ROOT, 'src/lib/regions.ts')).href)
  } catch (e) {
    throw new Error(`cannot load src/lib/regions.ts (needs Node >= 22.18 type stripping): ${e.message}`)
  }
}

function geodesicAreas(rel) {
  const out = {}
  for (const f of readJson(rel).features) out[f.properties.name] = turf.area(f) / 1e6
  return out
}

export async function buildDenominators() {
  const { DISTRICTS, PROVINCES, DISTRICT_TO_PROVINCE, resolveProvince } = await loadRegions()

  // --- Land area -----------------------------------------------------------
  const districtGeo = geodesicAreas('public/data/sri-lanka-districts.geojson')
  const provinceGeo = geodesicAreas('public/data/sri-lanka-provinces.geojson')
  const districtArea = {}
  for (const d of DISTRICTS) {
    const geodesic = districtGeo[d]
    const official = OFFICIAL_LAND_AREA_KM2[d]
    if (geodesic === undefined) throw new Error(`no geojson feature for district ${d}`)
    if (official === undefined) throw new Error(`no official land area for district ${d}`)
    const deviation = (geodesic - official) / official
    const useOfficial = Math.abs(deviation) > AREA_TOLERANCE
    districtArea[d] = {
      km2: useOfficial ? official : round1(geodesic),
      basis: useOfficial ? 'official' : 'geodesic',
      geodesicKm2: round1(geodesic),
      officialKm2: official,
      deviationPct: round1(deviation * 100),
    }
  }
  const officialSum = Object.values(OFFICIAL_LAND_AREA_KM2).reduce((a, b) => a + b, 0)
  if (officialSum !== OFFICIAL_LAND_TOTAL_KM2) throw new Error(`official district land areas sum to ${officialSum}, expected ${OFFICIAL_LAND_TOTAL_KM2}`)

  const provinceArea = {}
  for (const p of PROVINCES) {
    const members = DISTRICTS.filter((d) => DISTRICT_TO_PROVINCE[d] === p)
    const km2 = round1(members.reduce((s, d) => s + districtArea[d].km2, 0))
    const official = members.reduce((s, d) => s + OFFICIAL_LAND_AREA_KM2[d], 0)
    const geodesic = provinceGeo[p]
    if (geodesic === undefined) throw new Error(`no geojson feature for province ${p}`)
    provinceArea[p] = {
      km2,
      basis: members.every((d) => districtArea[d].basis === 'geodesic') ? 'geodesic' : 'official',
      geodesicKm2: round1(geodesic),
      officialKm2: official,
      deviationPct: round1(((geodesic - official) / official) * 100),
    }
  }

  // --- Population ----------------------------------------------------------
  const census = readJson(CENSUS_FILE).valuesByLocation
  const districtPopulation = {}
  for (const d of DISTRICTS) {
    const from = DISTRICT_CENSUS_FROM[d] ?? DISTRICT_CENSUS_FROM.default
    const years = {}
    for (const [y, cell] of Object.entries(census[d] ?? {})) {
      const v = cell?.Value
      if (Number(y) >= from && Number.isFinite(v) && v > 0) years[y] = { value: v, basis: 'census' }
    }
    districtPopulation[d] = sortKeys(years)
  }

  const provincePopulation = Object.fromEntries(PROVINCES.map((p) => [p, {}]))
  // Census-year sums: a province-year is complete when no member district that
  // was enumerated in an earlier census is missing (2001 skipped the North and
  // most of the East). Districts not yet created simply have no earlier count.
  const censusYears = [...new Set(DISTRICTS.flatMap((d) => Object.keys(census[d] ?? {})))].map(Number).sort((a, b) => a - b)
  for (const p of PROVINCES) {
    const members = DISTRICTS.filter((d) => DISTRICT_TO_PROVINCE[d] === p)
    for (const y of censusYears) {
      if (y < PROVINCE_CENSUS_FROM) continue
      let sum = 0
      let complete = true
      let any = false
      for (const d of members) {
        const v = census[d]?.[y]?.Value
        if (Number.isFinite(v) && v > 0) {
          sum += v
          any = true
        } else if (Object.keys(census[d] ?? {}).some((k) => Number(k) < y)) {
          complete = false
        }
      }
      if (any && complete) provincePopulation[p][y] = { value: sum, basis: 'census' }
    }
  }

  // Mid-year estimates ('000 → persons). Census sums win where both exist.
  const snapshot = readJson(SNAPSHOT_FILE)
  const estimateSeries = snapshot.filter((s) => s.category === PROVINCE_ESTIMATE_CATEGORY)
  for (const s of estimateSeries) {
    const p = resolveProvince(String(s.sub_category ?? '').replace(/^Mid Year Population-/i, ''))
    if (!p) throw new Error(`unresolved province in "${s.sub_category}"`)
    for (const [y, v] of Object.entries(s.cleaned_data ?? {})) {
      if (!/^\d{4}$/.test(y) || !Number.isFinite(v) || v <= 0) continue
      if (!provincePopulation[p][y]) provincePopulation[p][y] = { value: Math.round(v * 1000), basis: 'estimate' }
    }
  }
  for (const p of PROVINCES) provincePopulation[p] = sortKeys(provincePopulation[p])

  return {
    description: 'Denominators for normalising additive totals (src/lib/normalize.ts). Generated by scripts/build-denominators.mjs; do not edit by hand.',
    provenance: {
      area: {
        method: `Geodesic area (@turf/turf area, WGS84) of the app geojson, compared with the official land area; the official figure is stored where they differ by more than ${AREA_TOLERANCE * 100}%. Province area is the sum of its districts.`,
        geometry: ['public/data/sri-lanka-districts.geojson', 'public/data/sri-lanka-provinces.geojson'],
        official: OFFICIAL_AREA_SOURCE,
      },
      population: {
        districtCensus: `${CENSUS_FILE} (Department of Census and Statistics census counts). Years before today's district boundaries are dropped: from ${DISTRICT_CENSUS_FROM.default} (Jaffna from ${DISTRICT_CENSUS_FROM.Jaffna}, its 1981 count includes Kilinochchi).`,
        provinceCensus: `Sum of the census-year district counts (including parent districts before a split), from ${PROVINCE_CENSUS_FROM}; a year is skipped when a member district was not enumerated (2001 North and East).`,
        provinceEstimate: `${SNAPSHOT_FILE}, CBSL "${PROVINCE_ESTIMATE_CATEGORY}" (published in '000, stored in persons). Used where no census sum exists.`,
      },
    },
    area: { district: sortKeys(districtArea), province: sortKeys(provinceArea) },
    population: { district: sortKeys(districtPopulation), province: sortKeys(provincePopulation) },
  }
}

export function serialize(data) {
  return `${JSON.stringify(data, null, 2)}\n`
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) {
  const text = serialize(await buildDenominators())
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(OUTPUT_PATH) ? fs.readFileSync(OUTPUT_PATH, 'utf8') : ''
    if (current !== text) {
      console.error('src/data/denominators.json is out of date; run npm run build-denominators')
      process.exit(1)
    }
    console.log('denominators.json is in sync')
  } else {
    fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true })
    fs.writeFileSync(OUTPUT_PATH, text)
    const data = JSON.parse(text)
    const devs = Object.entries(data.area.district).map(([d, a]) => [d, a.deviationPct, a.basis])
    const maxDev = devs.reduce((m, x) => (Math.abs(x[1]) > Math.abs(m[1]) ? x : m))
    console.log(`wrote ${path.relative(ROOT, OUTPUT_PATH)}; max district area deviation ${maxDev[1]}% (${maxDev[0]}); official figure stored for ${devs.filter((x) => x[2] === 'official').length}/25 districts`)
  }
}
