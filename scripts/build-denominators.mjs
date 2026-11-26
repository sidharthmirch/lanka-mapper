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
 *   - public/data/snapshots/cbsl-mid-year-population.json (pipeline job
 *     population-cbsl) → CBSL Table 3.21 district mid-year estimates ('000).
 *   - public/data/snapshots/nuuuwan-all.json, CBSL "Population Statistics-
 *     Mid-Year Population by Province" and "Mid Year Population-Sri Lanka"
 *     ('000) → older province estimates and the national control total.
 *   - Province census years = sum of that year's district census counts,
 *     including pre-split parent districts (province boundaries are stable
 *     since 1889, district splits all stayed inside one province).
 *
 * From 1981 every year gets a figure, by src/lib/populationSeries.ts:
 * census > official estimate (adjusted to the censuses around it) > share of
 * the parent interpolated between censuses times the parent's yearly total
 * (docs/data/population-sources.md has the method and the precedence).
 *
 * The same `buildDenominators()` is imported by scripts/validate-datasets.mjs
 * to check the committed JSON is in sync with these inputs.
 */
import crypto from 'node:crypto'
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
const CBSL_TABLE_FILE = 'public/data/snapshots/cbsl-mid-year-population.json'
const PROVINCE_ESTIMATE_CATEGORY = 'Population Statistics-Mid-Year Population by Province'
const NATIONAL_ESTIMATE = { category: 'Population Statistics-Mid Year Population', sub_category: 'Mid Year Population-Sri Lanka' }
const NATIONAL_CENSUS = { category: 'Population Statistics-Population as per Census', sub_category: 'Population(Census)-Sri Lanka' }

/** First year with a figure for every district-year (the first census on today's boundaries). */
export const SERIES_FROM = 1981
/**
 * Census rounds, and which census each run of CBSL mid-year estimates was made
 * from: DCS/RGD rebase the estimates after every census, so each run is
 * adjusted to the census it starts from and the next one. The CBSL series
 * show the rebasing steps (national 2000 → 2001: 19,102 → 18,797 thousand;
 * 2011 → 2012: 20,892 → 20,425 thousand).
 */
export const CENSUS_ROUNDS = [1981, 2001, 2012, 2024]
const roundFor = (year) => CENSUS_ROUNDS.filter((c) => c < year).pop()
/** Kilinochchi left Jaffna in 1984; neither has a census of its own before 2012. */
const COMPOSITES = [{ id: 'Jaffna+Kilinochchi', members: ['Jaffna', 'Kilinochchi'], before: 2012 }]
/** Table 3.21's note must still say which census each run of years is based on. */
const TABLE_BASIS = [
  { from: 2014, to: 2024, census: 2012 },
  { from: 2025, to: 2025, census: 2024 },
]

/**
 * Households by district, census counts: Department of Census and Statistics,
 * Statistical Abstract 2025, Table 2.16 "Number of housing units, households
 * and average household size by district, Census 1981, 2001, 2012, 2024"
 * (the 2024 edition's Table 2.16 has the same 1981–2012 columns). Transcribed
 * from the PDF; the build checks the district sums against the published
 * Sri Lanka totals. 1981 Jaffna includes Kilinochchi (created 1984), so it is
 * dropped like the 1981 Jaffna population (DISTRICT_CENSUS_FROM). 2001 covers
 * the 18 districts the census enumerated; Vavuniya's 2001 count (32,025) is
 * marked incomplete and is left out, as its 2001 population is.
 */
export const CENSUS_HOUSEHOLDS = {
  1981: {
    Colombo: 309765, Gampaha: 289652, Kalutara: 175458,
    Kandy: 197161, Matale: 73713, 'Nuwara Eliya': 136602,
    Galle: 154531, Matara: 129544, Hambantota: 84050,
    Jaffna: 176893, Mannar: 20770, Vavuniya: 19719, Mullaitivu: 14906,
    Batticaloa: 74375, Ampara: 84407, Trincomalee: 51837,
    Kurunegala: 275718, Puttalam: 111177,
    Anuradhapura: 117329, Polonnaruwa: 51481,
    Badulla: 129020, Moneragala: 53911,
    Ratnapura: 169277, Kegalle: 147302,
  },
  2001: {
    Colombo: 493085, Gampaha: 487184, Kalutara: 250939,
    Kandy: 299870, Matale: 110886, 'Nuwara Eliya': 169540,
    Galle: 233027, Matara: 177613, Hambantota: 128008,
    Ampara: 137741,
    Kurunegala: 380213, Puttalam: 176544,
    Anuradhapura: 189699, Polonnaruwa: 91718,
    Badulla: 189924, Moneragala: 96598,
    Ratnapura: 245743, Kegalle: 195853,
  },
  2012: {
    Colombo: 572475, Gampaha: 604009, Kalutara: 305737,
    Kandy: 348019, Matale: 129710, 'Nuwara Eliya': 181182,
    Galle: 273140, Matara: 206790, Hambantota: 156476,
    Jaffna: 140323, Mannar: 23975, Vavuniya: 41908, Mullaitivu: 24896, Kilinochchi: 28369,
    Batticaloa: 134966, Ampara: 165166, Trincomalee: 96951,
    Kurunegala: 443349, Puttalam: 202796,
    Anuradhapura: 231356, Polonnaruwa: 111010,
    Badulla: 214900, Moneragala: 120137,
    Ratnapura: 285893, Kegalle: 220749,
  },
  2024: {
    Colombo: 661822, Gampaha: 688635, Kalutara: 352963,
    Kandy: 397626, Matale: 151132, 'Nuwara Eliya': 200261,
    Galle: 307704, Matara: 231946, Hambantota: 188638,
    Jaffna: 159753, Mannar: 32330, Vavuniya: 48399, Mullaitivu: 34786, Kilinochchi: 36734,
    Batticaloa: 170262, Ampara: 207007, Trincomalee: 121948,
    Kurunegala: 511166, Puttalam: 234027,
    Anuradhapura: 275084, Polonnaruwa: 127385,
    Badulla: 248262, Moneragala: 151763,
    Ratnapura: 327645, Kegalle: 244037,
  },
}
/** Published Sri Lanka totals of Table 2.16 (2001 has none: the North and East were not enumerated). */
export const CENSUS_HOUSEHOLD_TOTALS = { 1981: 3048598, 2012: 5264282, 2024: 6111315 }
const HOUSEHOLD_SOURCE = 'Department of Census and Statistics, Statistical Abstract 2025, Table 2.16 "Number of housing units, households and average household size by district, Census 1981, 2001, 2012, 2024" (https://www.statistics.gov.lk/abstract2025/CHAP2/2.16.pdf)'
/** Weakest last: a province summed from its districts takes its weakest member's basis. */
const HOUSEHOLD_BASIS_ORDER = ['census', 'ratio-interpolated', 'ratio-carried']

export const POPULATION_SOURCES = {
  'dcs-census': `${CENSUS_FILE}: Department of Census and Statistics census counts (persons).`,
  'cbsl-3.21': `${CBSL_TABLE_FILE}: CBSL Economic and Social Statistics of Sri Lanka, Table 3.21 "Mid Year Population by Province and District" (Registrar General's Department estimates, '000). Province values are the sum of their districts; the published province rows are not used (see sourceIssues in the snapshot).`,
  'cbsl-province': `${SNAPSHOT_FILE}: CBSL "${PROVINCE_ESTIMATE_CATEGORY}" ('000), an older edition; used only for years Table 3.21 does not cover.`,
  'cbsl-national': `${SNAPSHOT_FILE}: CBSL "${NATIONAL_ESTIMATE.sub_category}" ('000), the national control total for share interpolation.`,
}

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
const round1 = (v) => Math.round(v * 10) / 10
const sortKeys = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]))

async function loadTs(rel) {
  try {
    return await import(pathToFileURL(path.join(ROOT, rel)).href)
  } catch (e) {
    throw new Error(`cannot load ${rel} (needs Node >= 22.18 type stripping): ${e.message}`)
  }
}
const loadRegions = () => loadTs('src/lib/regions.ts')

/** '000 → persons, numeric year keys. */
const thousands = (obj) =>
  Object.fromEntries(
    Object.entries(obj ?? {})
      .filter(([y, v]) => /^\d{4}$/.test(y) && Number.isFinite(v) && v > 0)
      .map(([y, v]) => [Number(y), Math.round(v * 1000)]),
  )

/** Split a year → value map into estimate runs by the census each year was based on (census years themselves dropped). */
function runsByRound(values, source, roundOf) {
  const runs = new Map()
  for (const [y, v] of Object.entries(values)) {
    const census = roundOf(Number(y))
    if (census === undefined) continue
    if (!runs.has(census)) runs.set(census, { census, source, values: {} })
    runs.get(census).values[y] = v
  }
  return [...runs.values()].sort((a, b) => a.census - b.census)
}
/** CBSL national / province series: a census year's own figure is already on the new basis. */
const cbslRound = (year) => (CENSUS_ROUNDS.includes(year) ? undefined : roundFor(year))

/**
 * Short SHA-256 of exactly what the population block was built from, so the
 * validator can tell "an input snapshot moved on" (rebuild needed: warn) from
 * "the file was edited or the code changed" (fail).
 */
const digest = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)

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
  const { buildPopulationSeries } = await loadTs('src/lib/populationSeries.ts')
  const census = readJson(CENSUS_FILE).valuesByLocation
  const districtCensus = {}
  for (const d of DISTRICTS) {
    const from = DISTRICT_CENSUS_FROM[d] ?? DISTRICT_CENSUS_FROM.default
    const years = {}
    for (const [y, cell] of Object.entries(census[d] ?? {})) {
      const v = cell?.Value
      if (Number(y) >= from && Number.isFinite(v) && v > 0) years[y] = v
    }
    districtCensus[d] = years
  }

  const provinceCensus = Object.fromEntries(PROVINCES.map((p) => [p, {}]))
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
      if (any && complete) provinceCensus[p][y] = sum
    }
  }

  // National census totals: the district sum where every province is complete;
  // 2001 is DCS's published total, which includes its estimates for the
  // districts it could not enumerate.
  const snapshot = readJson(SNAPSHOT_FILE)
  const series = (sel) => snapshot.find((s) => s.category === sel.category && s.sub_category === sel.sub_category)
  const nationalCensus = {}
  const publishedCensus = thousands(series(NATIONAL_CENSUS)?.cleaned_data)
  for (const y of CENSUS_ROUNDS) {
    if (PROVINCES.every((p) => provinceCensus[p][y] !== undefined)) nationalCensus[y] = PROVINCES.reduce((s, p) => s + provinceCensus[p][y], 0)
    else if (publishedCensus[y]) nationalCensus[y] = publishedCensus[y]
    else throw new Error(`no national census total for ${y}`)
  }

  // CBSL Table 3.21: district estimates, split by the census each year was based on.
  const table = readJson(CBSL_TABLE_FILE)
  for (const { from, to, census: c } of TABLE_BASIS) {
    const span = from === to ? `${from}` : `${from}\\D+${to}`
    if (!new RegExp(`${span}[^.]*Census of Population and Housing\\D+${c}`).test(table.note ?? '')) {
      throw new Error(`${CBSL_TABLE_FILE}: the note no longer says ${from}–${to} are based on the ${c} census; update TABLE_BASIS`)
    }
  }
  const tableRound = (y) => TABLE_BASIS.find((t) => y >= t.from && y <= t.to)?.census
  const unbased = table.years.filter((y) => tableRound(y) === undefined)
  if (unbased.length) throw new Error(`${CBSL_TABLE_FILE}: no census basis known for ${unbased.join(', ')}; update TABLE_BASIS`)
  const unknownDistricts = Object.keys(table.districts).filter((d) => !DISTRICTS.includes(d))
  if (unknownDistricts.length) throw new Error(`${CBSL_TABLE_FILE}: districts not in regions.ts: ${unknownDistricts.join(', ')}`)
  // A census-year estimate (2024, on the 2012 basis) stays in its run: it closes the adjustment.
  const districtRuns = Object.fromEntries(DISTRICTS.map((d) => [d, runsByRound(thousands(table.districts[d]), 'cbsl-3.21', tableRound)]))

  // Older CBSL province estimates (2009–2021): only years Table 3.21 lacks matter.
  const provinceRuns = Object.fromEntries(PROVINCES.map((p) => [p, []]))
  const provinceEstimates = {}
  for (const s of snapshot.filter((x) => x.category === PROVINCE_ESTIMATE_CATEGORY)) {
    const p = resolveProvince(String(s.sub_category ?? '').replace(/^Mid Year Population-/i, ''))
    if (!p) throw new Error(`unresolved province in "${s.sub_category}"`)
    provinceEstimates[p] = thousands(s.cleaned_data)
    provinceRuns[p] = runsByRound(provinceEstimates[p], 'cbsl-province', cbslRound)
  }
  const nationalEstimates = thousands(series(NATIONAL_ESTIMATE)?.cleaned_data)

  const built = buildPopulationSeries({
    from: SERIES_FROM,
    to: Math.max(...table.years),
    districts: DISTRICTS,
    provinces: PROVINCES,
    districtToProvince: DISTRICT_TO_PROVINCE,
    census: { district: districtCensus, province: provinceCensus, national: nationalCensus },
    estimates: { district: districtRuns, province: provinceRuns, national: runsByRound(nationalEstimates, 'cbsl-national', cbslRound) },
    composites: COMPOSITES.map((c) => ({
      ...c,
      anchors: Object.fromEntries(
        CENSUS_ROUNDS.map((y) => [y, c.members.reduce((s, d) => s + (census[d]?.[y]?.Value ?? 0), 0)]).filter(([, v]) => v > 0),
      ),
    })),
  })
  const districtPopulation = built.district
  const provincePopulation = built.province
  const populationInputs = {
    [CENSUS_FILE]: digest(census),
    [CBSL_TABLE_FILE]: digest({ note: table.note, districts: table.districts }),
    [`${SNAPSHOT_FILE}#population`]: digest({ provinceEstimates, nationalEstimates, publishedCensus }),
  }

  // --- Households ----------------------------------------------------------
  const { district: districtHouseholds, province: provinceHouseholds } = buildHouseholds({
    DISTRICTS, PROVINCES, DISTRICT_TO_PROVINCE, districtPopulation, provincePopulation,
  })

  return {
    description: 'Denominators for normalising additive totals (src/lib/normalize.ts). Generated by scripts/build-denominators.mjs; do not edit by hand.',
    provenance: {
      area: {
        method: `Geodesic area (@turf/turf area, WGS84) of the app geojson, compared with the official land area; the official figure is stored where they differ by more than ${AREA_TOLERANCE * 100}%. Province area is the sum of its districts.`,
        geometry: ['public/data/sri-lanka-districts.geojson', 'public/data/sri-lanka-provinces.geojson'],
        official: OFFICIAL_AREA_SOURCE,
      },
      population: {
        method: 'docs/data/population-sources.md',
        sources: POPULATION_SOURCES,
        inputs: populationInputs,
        precedence: 'census > estimate / estimate-adjusted (cbsl-3.21, then cbsl-province) > share-interpolated. src/lib/normalize.ts adds interpolated / nearest at runtime for years with no stored figure.',
        districtCensus: `Years before today's district boundaries are dropped: from ${DISTRICT_CENSUS_FROM.default} (Jaffna from ${DISTRICT_CENSUS_FROM.Jaffna}, its 1981 count includes Kilinochchi). Jaffna and Kilinochchi get no stored figures before 2012: they take part in share interpolation as one unit, which is not split.`,
        provinceCensus: `Sum of the census-year district counts (including parent districts before a split), from ${PROVINCE_CENSUS_FROM}; a year is skipped when a member district was not enumerated (2001 North and East).`,
        nationalCensus: `District sums for complete censuses; 2001 is DCS's published total (${SNAPSHOT_FILE}, "${NATIONAL_CENSUS.sub_category}"), which includes its estimates for the districts it could not enumerate.`,
        estimate: 'An official mid-year estimate as published (no later census to reconcile it with yet).',
        estimateAdjusted: `An official mid-year estimate times a factor running linearly from 1 at the census it was based on to (next census count / the run's estimate for that census year, extrapolated one step if the run stops earlier) at the next census (rounds ${CENSUS_ROUNDS.join(', ')}). bracket = those two censuses.`,
        shareInterpolated: `From ${SERIES_FROM}: the region's share of its parent (province of the nation, district of its province), interpolated linearly between its two nearest censuses (bracket), times the parent's figure that year; regions without a figure that year split what the others leave of the parent, so districts add up to their province.`,
      },
      households: {
        method: 'docs/data/household-sources.md',
        source: HOUSEHOLD_SOURCE,
        census: `Census household counts (${Object.keys(CENSUS_HOUSEHOLDS).join(', ')}), dropped where the population census is (Jaffna before ${DISTRICT_CENSUS_FROM.Jaffna}; 2001 outside the 18 enumerated districts). A province census year is the sum of its districts and is skipped when a member district was not enumerated.`,
        ratioInterpolated: 'Between two household censuses: the population that year (the population block) times the households-per-resident ratio, interpolated linearly between the two censuses (bracket).',
        ratioCarried: 'After the last household census: the population that year times that census\'s households-per-resident ratio (bracket = [census, census]).',
        province: 'The sum of its districts when every district has a figure (basis: the weakest member\'s); otherwise the province\'s own census ratios (Northern before 2012).',
      },
    },
    area: { district: sortKeys(districtArea), province: sortKeys(provinceArea) },
    population: { district: sortKeys(districtPopulation), province: sortKeys(provincePopulation) },
    households: { district: sortKeys(districtHouseholds), province: sortKeys(provinceHouseholds) },
  }
}

/**
 * Yearly households per region from SERIES_FROM: census years exact; other
 * years are that year's population times the households-per-resident ratio,
 * interpolated between the censuses around it or carried from the last one.
 * Years before a region's first household census get no figure. Provinces
 * are the sum of their districts whenever every district has a figure.
 */
function buildHouseholds({ DISTRICTS, PROVINCES, DISTRICT_TO_PROVINCE, districtPopulation, provincePopulation }) {
  const censusYears = Object.keys(CENSUS_HOUSEHOLDS).map(Number).sort((a, b) => a - b)
  for (const y of censusYears) {
    const unknown = Object.keys(CENSUS_HOUSEHOLDS[y]).filter((d) => !DISTRICTS.includes(d))
    if (unknown.length) throw new Error(`CENSUS_HOUSEHOLDS ${y}: districts not in regions.ts: ${unknown.join(', ')}`)
  }
  for (const [y, total] of Object.entries(CENSUS_HOUSEHOLD_TOTALS)) {
    const sum = Object.values(CENSUS_HOUSEHOLDS[y]).reduce((a, b) => a + b, 0)
    if (sum !== total) throw new Error(`CENSUS_HOUSEHOLDS ${y} districts sum to ${sum}, Table 2.16 total is ${total}`)
  }

  const districtCensus = {}
  for (const d of DISTRICTS) {
    const from = DISTRICT_CENSUS_FROM[d] ?? DISTRICT_CENSUS_FROM.default
    districtCensus[d] = Object.fromEntries(censusYears.filter((y) => y >= from && CENSUS_HOUSEHOLDS[y][d] > 0).map((y) => [y, CENSUS_HOUSEHOLDS[y][d]]))
  }
  const provinceCensus = {}
  for (const p of PROVINCES) {
    const members = DISTRICTS.filter((d) => DISTRICT_TO_PROVINCE[d] === p)
    provinceCensus[p] = {}
    for (const y of censusYears) {
      // Complete unless a member counted in an earlier census is missing (2001 North and East).
      const missing = members.filter((d) => !(CENSUS_HOUSEHOLDS[y][d] > 0))
      if (missing.some((d) => censusYears.some((c) => c < y && CENSUS_HOUSEHOLDS[c][d] > 0)) || missing.length === members.length) continue
      provinceCensus[p][y] = members.reduce((s, d) => s + (CENSUS_HOUSEHOLDS[y][d] ?? 0), 0)
    }
  }

  const fromRatios = (label, cens, pop) => {
    const anchors = Object.entries(cens).map(([y, households]) => {
      const p = pop?.[y]
      if (!p || p.basis !== 'census') throw new Error(`${label}: no census population for the ${y} household census`)
      return { year: Number(y), households, ratio: households / p.value }
    }).sort((a, b) => a.year - b.year)
    const series = {}
    if (anchors.length === 0) return series
    for (const [y, p] of Object.entries(pop ?? {})) {
      const year = Number(y)
      if (year < SERIES_FROM || year < anchors[0].year) continue
      const exact = anchors.find((a) => a.year === year)
      if (exact) {
        series[y] = { value: exact.households, basis: 'census' }
        continue
      }
      const before = anchors.filter((a) => a.year < year).pop()
      const after = anchors.find((a) => a.year > year)
      if (after) {
        const ratio = before.ratio + ((after.ratio - before.ratio) * (year - before.year)) / (after.year - before.year)
        series[y] = { value: Math.round(p.value * ratio), basis: 'ratio-interpolated', bracket: [before.year, after.year] }
      } else {
        series[y] = { value: Math.round(p.value * before.ratio), basis: 'ratio-carried', bracket: [before.year, before.year] }
      }
    }
    return series
  }

  const district = Object.fromEntries(DISTRICTS.map((d) => [d, fromRatios(`district ${d}`, districtCensus[d], districtPopulation[d])]))
  const province = {}
  for (const p of PROVINCES) {
    const members = DISTRICTS.filter((d) => DISTRICT_TO_PROVINCE[d] === p)
    const own = fromRatios(`province ${p}`, provinceCensus[p], provincePopulation[p])
    for (const y of Object.keys(own)) {
      const parts = members.map((d) => district[d][y])
      if (parts.some((x) => !x)) continue
      const weakest = parts.reduce((w, x) => (HOUSEHOLD_BASIS_ORDER.indexOf(x.basis) > HOUSEHOLD_BASIS_ORDER.indexOf(w.basis) ? x : w))
      const brackets = parts.filter((x) => x.basis === weakest.basis && x.bracket).map((x) => x.bracket)
      own[y] = {
        value: parts.reduce((s, x) => s + x.value, 0),
        basis: weakest.basis,
        ...(brackets.length ? { bracket: [Math.min(...brackets.map((b) => b[0])), Math.max(...brackets.map((b) => b[1]))] } : {}),
      }
    }
    province[p] = own
  }
  return { district, province }
}

/** Pretty JSON with each population year on one line (about 1,500 of them). */
export function serialize(data) {
  const text = JSON.stringify(data, null, 2).replace(/\{\n\s+"value": [^{}]*?\n\s+\}/g, (m) => m.replace(/\n\s*/g, ' ').replace(/\[ /g, '[').replace(/ \]/g, ']'))
  return `${text}\n`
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
