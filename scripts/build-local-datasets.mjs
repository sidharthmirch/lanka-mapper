/**
 * Build curated "local" datasets from data.gov.lk, CBSL and the DCS Census
 * 2024 final report into the app's LocalDataFile format under
 * public/data/local/, and assemble the manifest.
 *
 * These are district/province aggregates the LDFLK + nuuuwan parents lack
 * (census population, literacy, poverty, crime, …). data.gov.lk's TLS cert is
 * EXPIRED, so requests to that host alone skip certificate verification at
 * build time; every other host (CBSL, raw GitHub) is verified. The repo-baked
 * static files are unaffected at app runtime.
 *
 * Every dataset is written with:
 *   - canonical region names, exactly the `name`s in
 *     public/data/sri-lanka-{districts,provinces}.geojson (the choropleth join);
 *     totals rows, province subtotals and unknown labels are excluded and the
 *     build fails if a row cannot be placed;
 *   - an explicit curated `measure` (+ `metricMeasures` for multi-metric
 *     datasets) whose `sourceDecimals` is inferred from the values written;
 *   - `latestObservation` (latest year) and `fetchedAt` (build time).
 *
 * Usage:
 *   node scripts/build-local-datasets.mjs
 *   node scripts/build-local-datasets.mjs --only poverty-by-district,census-2024-religion
 *     (rebuild only those datasets and merge them into the committed manifest)
 *   LANKA_MAPPER_FETCH_CACHE=/tmp/lm-cache node scripts/build-local-datasets.mjs
 *     (download each source once into the cache dir and reuse it after that)
 */
import fs from 'node:fs'
import path from 'node:path'
import https from 'node:https'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { CENSUS_2024_TABLES } from './lib/census-2024-tables.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const OUT_DIR = path.join(ROOT, 'public/data/local')
const CACHE_DIR = process.env.LANKA_MAPPER_FETCH_CACHE || ''
const BUILT_AT = new Date().toISOString()
fs.mkdirSync(OUT_DIR, { recursive: true })
if (CACHE_DIR) fs.mkdirSync(CACHE_DIR, { recursive: true })

// ---------------------------------------------------------------------------
// Fetching (with an optional on-disk cache so sources are downloaded once)
// ---------------------------------------------------------------------------

function cachePath(url) {
  return path.join(CACHE_DIR, crypto.createHash('sha1').update(url).digest('hex'))
}

// CBSL answers 403 to a bare client name; the inventory refresh's generic agent is accepted.
const USER_AGENT = 'Mozilla/5.0 (compatible; open-data-inventory/1.0)'
/** Only data.gov.lk (expired certificate) is fetched without verifying TLS. */
const verifiesTls = (url) => !/(^|\.)data\.gov\.lk$/i.test(new URL(url).hostname)

function fetchBuffer(url) {
  if (CACHE_DIR && fs.existsSync(cachePath(url))) return Promise.resolve(fs.readFileSync(cachePath(url)))
  // A refusal (404/403) is cached too, so re-runs do not keep asking.
  if (CACHE_DIR && fs.existsSync(`${cachePath(url)}.status`)) {
    return Promise.reject(new Error(`HTTP ${fs.readFileSync(`${cachePath(url)}.status`, 'utf8')} for ${url} (cached)`))
  }
  return new Promise((resolve, reject) => {
    const request = https
      .get(url, { headers: { 'User-Agent': USER_AGENT }, rejectUnauthorized: verifiesTls(url), timeout: 60_000 }, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return resolve(fetchBuffer(new URL(res.headers.location, url).toString()))
        }
        if (res.statusCode !== 200) {
          if (CACHE_DIR && res.statusCode >= 400 && res.statusCode < 500) fs.writeFileSync(`${cachePath(url)}.status`, String(res.statusCode))
          res.resume()
          return reject(new Error(`HTTP ${res.statusCode} for ${url}`))
        }
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const buf = Buffer.concat(chunks)
          if (CACHE_DIR) fs.writeFileSync(cachePath(url), buf)
          resolve(buf)
        })
      })
      .on('timeout', () => request.destroy(new Error(`timed out fetching ${url}`)))
      .on('error', reject)
  })
}

const fetchText = async (url) => (await fetchBuffer(url)).toString('utf8')
const fetchJson = async (url) => JSON.parse(await fetchText(url))

/** Minimal CSV line splitter (handles double-quoted fields with commas). */
function splitCsvLine(line) {
  const out = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (q && line[i + 1] === '"') { cur += '"'; i++ } else q = !q
    } else if (ch === ',' && !q) {
      out.push(cur); cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

/** Published cell → number, or null for "-", "n.a.", blanks and footnote-only cells. */
const num = (v) => {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const t = String(v).replace(/[ \s]+/g, ' ').trim()
  if (!t || /^(?:-+|–|—|\.{2,}|…|n\.?\s*a\.?|n\/a|na)$/i.test(t)) return null
  const cleaned = t.replace(/,/g, '').replace(/[*†‡]+$/, '').replace(/\((?:[a-z]|\d)\)$/i, '').trim()
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

const round = (n, dp) => Math.round(n * 10 ** dp) / 10 ** dp

// ---------------------------------------------------------------------------
// Canonical regions (the geojson feature names are the single source of truth)
// ---------------------------------------------------------------------------

const geojsonNames = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data', file), 'utf8'))
  .features.map((f) => f.properties.name)
const DISTRICTS = geojsonNames('sri-lanka-districts.geojson')
const PROVINCES = geojsonNames('sri-lanka-provinces.geojson')

const regionKey = (s) => String(s ?? '')
  .toLowerCase()
  .replace(/[()[\],.]/g, ' ')
  .replace(/[-_–/]+/g, ' ')
  .replace(/\b(?:district|province)\b/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

// Spellings seen in data.gov.lk / CBSL / DCS sources.
const DISTRICT_SPELLING = {
  amparai: 'Ampara',
  hambanthota: 'Hambantota',
  puttlam: 'Puttalam',
  mulativ: 'Mullaitivu',
  mullativ: 'Mullaitivu',
  mullativu: 'Mullaitivu',
  mulllativu: 'Mullaitivu',
  mullative: 'Mullaitivu',
  monaragala: 'Moneragala',
  kilinochchiya: 'Kilinochchi',
  vavunia: 'Vavuniya',
  kurunagala: 'Kurunegala',
  polannaruwa: 'Polonnaruwa',
  rathnapura: 'Ratnapura',
  // Police tables (crime, road accidents) label some areas by police
  // division; these divisions lie wholly inside one district.
  'colombo mt laviniya nugegoda': 'Colombo',
  tangalle: 'Hambantota',
  // Chilaw: a police division today, and a census district 1891–1953 that
  // was merged into Puttalam — both now lie in Puttalam district.
  chilaw: 'Puttalam',
}
const PROVINCE_SPELLING = { nothern: 'Northern Province' }

const DISTRICT_BY_KEY = new Map([
  ...DISTRICTS.map((d) => [regionKey(d), d]),
  ...Object.entries(DISTRICT_SPELLING).map(([k, d]) => [regionKey(k), d]),
])
const PROVINCE_BY_KEY = new Map([
  ...PROVINCES.map((p) => [regionKey(p), p]),
  ...Object.entries(PROVINCE_SPELLING).map(([k, p]) => [regionKey(k), p]),
])

const canonicalDistrict = (raw) => DISTRICT_BY_KEY.get(regionKey(raw)) ?? null
const canonicalProvince = (raw) => PROVINCE_BY_KEY.get(regionKey(raw)) ?? null
const TOTAL_RE = /^(?:grand\s+)?total\b|^sri\s*lanka$|^all\s*island$|^island\s*wide$/i

/**
 * Place a row label at `level`, or explain why it is excluded. Province
 * subtotals in district tables and totals rows are expected exclusions;
 * anything else unknown fails the build rather than vanish.
 */
function placeRow(label, level, datasetId) {
  const raw = String(label ?? '').trim()
  // Blank, header ("District") and totals rows are not regions.
  if (!raw || !regionKey(raw) || TOTAL_RE.test(raw)) return null
  const canonical = level === 'district' ? canonicalDistrict(raw) : canonicalProvince(raw)
  if (canonical) return canonical
  if (level === 'district' && canonicalProvince(raw)) return null
  throw new Error(`${datasetId}: cannot place ${level} row ${JSON.stringify(raw)}`)
}

// ---------------------------------------------------------------------------
// Minimal zero-dependency XLSX reader (ZIP + sharedStrings + sheet XML)
// ---------------------------------------------------------------------------

function unzip(buf) {
  let i = buf.length - 22
  while (i >= 0 && buf.readUInt32LE(i) !== 0x06054b50) i--
  if (i < 0) throw new Error('not a zip')
  const count = buf.readUInt16LE(i + 10)
  let p = buf.readUInt32LE(i + 16)
  const files = {}
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break
    const method = buf.readUInt16LE(p + 10)
    const compSize = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const lho = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    const lNameLen = buf.readUInt16LE(lho + 26)
    const lExtraLen = buf.readUInt16LE(lho + 28)
    const dataStart = lho + 30 + lNameLen + lExtraLen
    const raw = buf.subarray(dataStart, dataStart + compSize)
    files[name] = method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw)
    p += 46 + nameLen + extraLen + commentLen
  }
  return files
}

const decodeXml = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')

function parseSharedStrings(xml) {
  const out = []
  const re = /<si>([\s\S]*?)<\/si>/g
  let m
  while ((m = re.exec(xml))) {
    const ts = [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => decodeXml(x[1]))
    out.push(ts.join(''))
  }
  return out
}

function colIndex(ref) {
  const letters = ref.match(/^[A-Z]+/)[0]
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

function parseSheet(xml, shared) {
  const rows = []
  const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g
  let rm
  while ((rm = rowRe.exec(xml))) {
    const cells = []
    const cellRe = /<c\s+r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
    let cm
    while ((cm = cellRe.exec(rm[1]))) {
      const ci = colIndex(cm[1])
      const attrs = cm[2] || ''
      const body = cm[3] || ''
      const t = (attrs.match(/t="([^"]+)"/) || [])[1]
      const v = body.match(/<v>([\s\S]*?)<\/v>/)
      const is = body.match(/<t[^>]*>([\s\S]*?)<\/t>/)
      let val = ''
      if (t === 's' && v) val = shared[Number(v[1])] ?? ''
      else if (t === 'inlineStr' && is) val = decodeXml(is[1])
      else if (v) val = decodeXml(v[1])
      cells[ci] = val
    }
    rows.push(cells)
  }
  return rows
}

/** Read the first worksheet of an XLSX buffer into an array of row arrays. */
function readXlsx(buf) {
  const files = unzip(buf)
  const shared = files['xl/sharedStrings.xml'] ? parseSharedStrings(files['xl/sharedStrings.xml'].toString('utf8')) : []
  const sheetName =
    Object.keys(files).find((n) => /xl\/worksheets\/sheet1\.xml$/.test(n)) ||
    Object.keys(files).find((n) => /xl\/worksheets\/.*\.xml$/.test(n))
  return parseSheet(files[sheetName].toString('utf8'), shared)
}

/**
 * Clean a data.gov.lk district label before placing it: "Nuwara - Eliya",
 * footnotes "Matale (a)", and police-division notes "Badulla (Badulla &
 * Bandarawela Divisions)" / the unclosed "Kegalle (Kegalle, Sithawakapura0".
 */
const tidyLabel = (name) => String(name ?? '')
  .replace(/\s*-\s*/g, ' ')
  .replace(/\s*\([^)]*\)?/g, '')
  .replace(/\s+/g, ' ')
  .trim()

/**
 * Some sources now refuse scripted downloads (CBSL answers 403). Rather than
 * drop a dataset, rebuild it from the values committed earlier from the same
 * source, migrated to the current conventions, and say so loudly.
 */
function committedValues(id, migrate = (v) => v) {
  const file = path.join(OUT_DIR, `${id}.json`)
  if (!fs.existsSync(file)) throw new Error(`${id}: source unavailable and no committed copy to rebuild from`)
  console.warn(`  ${id}: source unavailable — rebuilding from the committed ${path.relative(ROOT, file)}`)
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  return migrate(data)
}

// ---------------------------------------------------------------------------
// Measures (curated: we know what each table measures)
// ---------------------------------------------------------------------------

const COUNT = (unit, annualRollup = 'sum') => ({ kind: 'count', unit, scale: 1, additive: true, annualRollup })
const PERCENT = (annualRollup = 'mean') => ({ kind: 'percent', unit: '%', scale: 1, additive: false, annualRollup })

function inferSourceDecimals(values) {
  let max = 0
  for (const v of values) {
    if (!Number.isFinite(v)) continue
    const s = String(Number(v.toPrecision(12)))
    max = Math.max(max, (s.split('.')[1] ?? '').length)
  }
  return Math.min(max, 4)
}

function legacyUnit(measure) {
  if (measure.kind === 'percent') return '%'
  if (measure.kind === 'index') return 'index'
  const parts = []
  if (measure.currency) parts.push(measure.currency === 'Rs' ? 'Rs.' : 'US$')
  const scale = { 1: '', 1000: "'000", 1000000: 'Mn', 1000000000: 'Bn' }[measure.scale]
  if (scale) parts.push(scale)
  let label = parts.join(' ')
  if (measure.unit) label = measure.unit.startsWith('/') ? `${label}${measure.unit}` : [label, measure.unit].filter(Boolean).join(' ')
  return label.trim()
}

// ---------------------------------------------------------------------------
// Datasets
// ---------------------------------------------------------------------------

const datasets = []

// ---- Census sources --------------------------------------------------------
//
// Census of Population and Housing 2024, DCS Final Report Table 3.3
// ("Population and Average Annual Growth Rate by District, Census Years
// 1981–2024"), as structured by nuuuwan/lk_census_2024 (MIT). Pinned to a
// commit so the build is reproducible. `data.json` has exact integers but
// writes the report's "-" (2001: no census in the North and East) as 0, so
// the raw table is read alongside it and those cells stay unpublished.
const CENSUS_2024_COMMIT = '19d83f177252f9b256b125e30130b5bb5f733480'
const CENSUS_2024_TABLE = 'data/final-report-tables/chapter-3/3.3-Population-and-Average-Annual-Growth-Rate-by-District-Census-Years-1981-2024'
const censusUrl = (file) => `https://raw.githubusercontent.com/nuuuwan/lk_census_2024/${CENSUS_2024_COMMIT}/${CENSUS_2024_TABLE}/${file}`
const CENSUS_2024_CITATION = 'Department of Census and Statistics, Census of Population and Housing 2024 — Final Report, Table 3.3 (structured by nuuuwan/lk_census_2024)'
const CENSUS_2024_URL = `https://github.com/nuuuwan/lk_census_2024/tree/${CENSUS_2024_COMMIT}/${CENSUS_2024_TABLE}`
// Published national totals (Table 3.3 "Sri Lanka" row) the districts must sum to.
const CENSUS_TOTALS = { 2012: 20359439, 2024: 21781800 }

let censusTablePromise = null
function loadCensusTable() {
  censusTablePromise ||= (async () => {
    const [data, raw] = await Promise.all([fetchJson(censusUrl('data.json')), fetchJson(censusUrl('raw_data.json'))])
    // Raw rows spell some names differently ("Moneragala" vs "Monaragala") and
    // one merges two cells ("Polonnaruwa      253,411"); match on the district.
    const rawByName = new Map(raw.map((row) => [canonicalDistrict(String(row[0]).replace(/\s{2,}.*$/, '')), row]))
    const rows = {}
    for (const entry of data) {
      if (entry.region_ent_type !== 'district') continue
      const district = placeRow(entry.region_name, 'district', 'census-2024')
      if (!district) continue
      const rawRow = rawByName.get(district)
      if (!rawRow) throw new Error(`census-2024: no raw row for ${entry.region_name}`)
      const published = (year, col) => {
        const v = entry.values[`population_${year}`]
        // The raw report cell is "-" where data.json stores 0.
        return rawRow[col] !== undefined && num(rawRow[col]) === null && v === 0 ? null : v
      }
      rows[district] = {
        1981: published(1981, 1),
        2001: published(2001, 2),
        2012: published(2012, 3),
        2024: published(2024, 4),
        growth2012to2024: num(rawRow[8]),
      }
    }
    for (const [year, total] of Object.entries(CENSUS_TOTALS)) {
      const sum = Object.values(rows).reduce((acc, r) => acc + (r[year] ?? 0), 0)
      if (sum !== total) throw new Error(`census-2024: ${year} districts sum to ${sum}, report total is ${total}`)
    }
    return rows
  })()
  return censusTablePromise
}

// Census 2001, DCS table "Population by district, 5 year age groups and sex"
// (the 2001 census report's own district counts), as structured by
// nuuuwan/lk_census_2001 (MIT), pinned. Only the 18 enumerated districts.
const CENSUS_2001_COMMIT = '887875ec031e6c55539b5e48b7397f996e7af5c5'
const CENSUS_2001_URL = `https://raw.githubusercontent.com/nuuuwan/lk_census_2001/${CENSUS_2001_COMMIT}/data/district-age-distribution/data.tsv`
const CENSUS_2001_SOURCE = 'https://www.statistics.gov.lk/Resource/en/Population/PopHouStat/PDF/Population/p9p4Populationbydistrict5yearagegroupsandsex.pdf'
const CENSUS_2001_ENUMERATED_TOTAL = 16929689

async function loadCensus2001() {
  const lines = (await fetchText(CENSUS_2001_URL)).split(/\r?\n/).filter((l) => l.trim())
  const header = lines[0].split('\t')
  const nameCol = header.indexOf('region_name')
  const totalCol = header.indexOf('total')
  const rows = {}
  let reportTotal = null
  for (const line of lines.slice(1)) {
    const cells = line.split('\t')
    if (/^district-total$/i.test(cells[nameCol])) { reportTotal = num(cells[totalCol]); continue }
    const district = placeRow(cells[nameCol], 'district', 'census-2001')
    if (district) rows[district] = num(cells[totalCol])
  }
  const sum = Object.values(rows).reduce((a, b) => a + b, 0)
  if (Object.keys(rows).length !== 18 || sum !== CENSUS_2001_ENUMERATED_TOTAL || reportTotal !== CENSUS_2001_ENUMERATED_TOTAL) {
    throw new Error(`census-2001: expected 18 enumerated districts summing to ${CENSUS_2001_ENUMERATED_TOTAL}, got ${Object.keys(rows).length} summing to ${sum} (table total ${reportTotal})`)
  }
  return rows
}

// 1) Population by District, census years 1871–2024 — one canonical series.
//    Each census year comes from its best published district counts:
//      1871–1981  data.gov.lk historical census table (DCS), in thousands
//      2001       2001 census report, enumerated districts only
//      2012, 2024 Census 2024 Final Report, Table 3.3 (final counts)
const POPULATION_YEAR_SOURCES = {
  historical: 'data.gov.lk (DCS) "Population by district in census years"',
  2001: 'DCS Census 2001, Population by district, 5 year age groups and sex (via nuuuwan/lk_census_2001)',
  final: 'DCS Census 2024 Final Report, Table 3.3 (via nuuuwan/lk_census_2024)',
}
datasets.push({
  manifest: {
    id: 'population-by-district-census',
    name: 'Population by District (Census)',
    description:
      'Enumerated population by district for every census, 1871–2024, each year in that census\'s district boundaries. '
      + 'Sources by year: 1871–1981 from the DCS historical census table on data.gov.lk (published in thousands to one decimal, i.e. '
      + 'to the nearest 100 persons); 2001 from the 2001 census report\'s district counts; '
      + '2012 and 2024 from the Census 2024 Final Report (Table 3.3), whose 2012 column is the final count that replaced the '
      + 'preliminary figures. Gaps are real: the former Chilaw district (1891–1953) is counted in Puttalam, which absorbed it; '
      + 'Gampaha, Mullaitivu, Kilinochchi, Ampara, Polonnaruwa and Moneragala appear from their first census as districts '
      + '(Kilinochchi, created 1984, is inside Jaffna in 1981); the 2001 census was not taken in Jaffna, Mannar, Vavuniya, '
      + 'Mullaitivu, Kilinochchi, Batticaloa and Trincomalee, so those districts have no 2001 value (the national 2001 total '
      + 'of 18,797,257 includes DCS estimates for them; the 18 enumerated districts sum to 16,929,689).',
    secondarySource: 'Dept. of Census & Statistics',
    level: 'district',
    metrics: ['Value'],
    measure: COUNT('persons', 'last'),
    citation: `Department of Census and Statistics, Sri Lanka. 1871–1981: ${POPULATION_YEAR_SOURCES.historical}; 2001: ${POPULATION_YEAR_SOURCES[2001]}; 2012, 2024: ${POPULATION_YEAR_SOURCES.final}`,
    citationUrl: CENSUS_2024_URL,
    tags: ['local', 'census', 'population', 'district'],
  },
  async parse() {
    const csv = await fetchText('https://data.gov.lk/sites/default/files/population_by_district_in_census_years.csv')
    const lines = csv.split(/\r?\n/).filter((l) => l.trim())
    const header = splitCsvLine(lines[0])
    const years = header.slice(1).map((y) => y.trim()).filter((y) => /^\d{4}$/.test(y))
    const historicalYears = years.filter((y) => Number(y) <= 1981)
    const valuesByLocation = {}
    const add = (district, year, value) => {
      valuesByLocation[district] ||= {}
      const cur = valuesByLocation[district][year]?.Value ?? 0
      valuesByLocation[district][year] = { Value: cur + value }
    }
    const legacy2001 = {}
    for (const line of lines.slice(1)) {
      const cols = splitCsvLine(line)
      // Chilaw (1891–1953) resolves to Puttalam and adds to it: same land, today's boundary.
      const district = placeRow(tidyLabel(cols[0]), 'district', 'population-by-district-census')
      if (!district) continue
      years.forEach((year, i) => {
        const v = num(cols[i + 1])
        if (v === null || v <= 0) return // 0 marks "district did not exist"
        const persons = Math.round(v * 1000) // thousands -> persons
        if (historicalYears.includes(year)) add(district, year, persons)
        else if (year === '2001') legacy2001[district] = persons
      })
    }

    // 1981 and 2001 deliberately do NOT come from Table 3.3. Its 1981 and 2001
    // columns are DCS re-tabulations for the 2024 report: lower than the
    // censuses' own district counts in every district (1981 by 0.2–4.3%,
    // 2001 by up to 0.5%), and its 1981 districts sum to 14,629,224 — 217,050
    // short of the 14,846,274 national total printed in the same row. The
    // report's footnote only says Jaffna/Kilinochchi are re-cut to current
    // boundaries, which moves people between two districts but cannot change
    // the sum. The historical table's 1981 counts do add up to the total.
    // 1981: the district counts must add up to the 1981 census total
    // (14,846,274) within the table's rounding to 100 persons.
    const sum1981 = Object.values(valuesByLocation).reduce((a, b) => a + (b[1981]?.Value ?? 0), 0)
    if (Math.abs(sum1981 - 14846274) > 25 * 50) throw new Error(`population: 1981 districts sum to ${sum1981}, census total is 14,846,274`)

    // 2001: the census report's exact counts. data.gov.lk carries the same
    // counts rounded to 100 (plus DCS estimates for the 7 districts not
    // enumerated, which are not census counts and are left out).
    const census2001 = await loadCensus2001()
    for (const [district, persons] of Object.entries(census2001)) {
      if (Math.abs((legacy2001[district] ?? NaN) - persons) > 50) {
        throw new Error(`population: 2001 ${district} is ${persons} in the census report but ${legacy2001[district]} on data.gov.lk`)
      }
      add(district, '2001', persons)
    }

    // 2012 and 2024: final counts.
    const finalCounts = await loadCensusTable()
    for (const [district, row] of Object.entries(finalCounts)) {
      add(district, '2012', row[2012])
      add(district, '2024', row[2024])
    }
    return { level: 'district', metrics: ['Value'], valuesByLocation }
  },
})

// 2) Literacy rate (age 15+) by district, 2012. CSV: province,district,value.
datasets.push({
  manifest: {
    id: 'literacy-rate-by-district',
    name: 'Literacy Rate by District',
    description: 'Adult (age 15 and above) literacy rate by district, Census 2012. The source carries computed 8-decimal ratios; shown to 1 decimal.',
    secondarySource: 'Dept. of Census & Statistics',
    level: 'district',
    metrics: ['Value'],
    measure: PERCENT(),
    citation: 'Department of Census and Statistics, Sri Lanka (via data.gov.lk)',
    citationUrl: 'https://data.gov.lk/dataset/literacy-rate-age-15-above',
    tags: ['local', 'literacy', 'education', 'district'],
  },
  async parse() {
    const csv = await fetchText('https://data.gov.lk/sites/default/files/literacy_rate_by_age_15_%26_above.csv')
    const lines = csv.split(/\r?\n/).filter((l) => l.trim())
    const valuesByLocation = {}
    for (const line of lines) {
      const c = splitCsvLine(line)
      const district = placeRow(tidyLabel(c[1]), 'district', 'literacy-rate-by-district')
      if (!district) continue
      const v = num(c[2])
      if (v !== null) valuesByLocation[district] = { 2012: { Value: round(v, 1) } }
    }
    return { level: 'district', metrics: ['Value'], valuesByLocation }
  },
})

// 3) Provincial GDP by industrial origin (Rs. Mn), 2006-2011. Sector = metric.
datasets.push({
  manifest: {
    id: 'province-gdp-by-sector',
    name: 'Provincial GDP by Sector',
    description: "Provincial gross domestic product by industrial origin at current prices (Rs. Mn), 2006–2011. Total is the sum of the three sectors. Southern Province 2006 is withheld: the source repeats Central Province's 2006 row for it.",
    secondarySource: 'Dept. of Census & Statistics',
    level: 'province',
    metrics: ['Total', 'Agriculture', 'Industry', 'Services'],
    measure: { kind: 'currency', unit: '', currency: 'Rs', scale: 1e6, additive: true, annualRollup: 'sum' },
    citation: 'Department of Census and Statistics, Sri Lanka (via data.gov.lk)',
    citationUrl: 'https://data.gov.lk/dataset/province-wise-gross-domestic-production-2006-2012',
    tags: ['local', 'gdp', 'economy', 'province'],
  },
  async parse() {
    const csv = await fetchText('https://data.gov.lk/sites/default/files/gdp.csv')
    const lines = csv.split(/\r?\n/).filter((l) => l.trim())
    const header = splitCsvLine(lines[0])
    const years = header.slice(1).filter((y) => /^\d{4}$/.test(y))
    const valuesByLocation = {}
    for (const line of lines.slice(1)) {
      const c = splitCsvLine(line)
      const m = c[0].match(/^(.+?)\s+Province\s+(Agriculture|Industry|Services)/i)
      if (!m) continue
      const province = placeRow(m[1], 'province', 'province-gdp-by-sector')
      if (!province) continue
      const sector = m[2][0].toUpperCase() + m[2].slice(1).toLowerCase()
      valuesByLocation[province] ||= {}
      years.forEach((yr, i) => {
        const v = num(c[i + 1])
        if (v === null) return
        valuesByLocation[province][yr] ||= {}
        valuesByLocation[province][yr][sector] = Math.round(v)
      })
    }
    // gdp.csv repeats Central Province's 2006 row verbatim as Southern's (the
    // province sum then exceeds the published all-island sector totals). A
    // row identical to an earlier province's in every sector is a copy, not
    // data: withhold it rather than paint a wrong number.
    for (const yr of years) {
      const seen = new Map()
      for (const [province, byYear] of Object.entries(valuesByLocation)) {
        const cell = byYear[yr]
        if (!cell) continue
        const key = JSON.stringify(['Agriculture', 'Industry', 'Services'].map((s) => cell[s]))
        if (seen.has(key)) {
          console.warn(`  province-gdp-by-sector: ${yr} ${province} duplicates ${seen.get(key)}; withheld`)
          delete byYear[yr]
        } else seen.set(key, province)
      }
    }
    for (const byYear of Object.values(valuesByLocation)) {
      for (const yr of Object.values(byYear)) {
        if (['Agriculture', 'Industry', 'Services'].every((s) => typeof yr[s] === 'number')) {
          yr.Total = yr.Agriculture + yr.Industry + yr.Services
        }
      }
    }
    return { level: 'province', metrics: ['Total', 'Agriculture', 'Industry', 'Services'], valuesByLocation }
  },
})

// 4) Crime by district, 2010-2012. TRANSPOSED (districts as columns) -> pivot.
//    Crime category = metric; 'Total' = sum of categories.
datasets.push({
  manifest: {
    id: 'crime-by-district',
    name: 'Crime by District',
    description: 'Reported grave crimes by category and district, 2010–2012. Source columns are police-division groups, mapped to their district.',
    secondarySource: 'Sri Lanka Police via Dept. of Census & Statistics',
    level: 'district',
    metrics: ['Total'],
    measure: COUNT('incidents'),
    citation: 'Sri Lanka Police (via data.gov.lk)',
    citationUrl: 'https://data.gov.lk/dataset/crime-data-2010-2012',
    tags: ['local', 'crime', 'police', 'district'],
  },
  async parse() {
    const base = 'https://data.gov.lk/sites/default/files/Crime_data_'
    const valuesByLocation = {}
    const categories = new Set()
    for (const year of ['2010', '2011', '2012']) {
      const csv = await fetchText(`${base}${year}.csv`)
      const lines = csv.split(/\r?\n/).filter((l) => l.trim())
      const districts = splitCsvLine(lines[0]).slice(1).map((d) => (d ? placeRow(tidyLabel(d), 'district', 'crime-by-district') : null))
      for (const line of lines.slice(1)) {
        const c = splitCsvLine(line)
        const cat = (c[0] || '').replace(/\s+/g, ' ').trim()
        if (!cat || /^total/i.test(cat)) continue
        categories.add(cat)
        districts.forEach((d, i) => {
          const v = num(c[i + 1])
          if (v === null || !d) return
          valuesByLocation[d] ||= {}
          valuesByLocation[d][year] ||= {}
          valuesByLocation[d][year][cat] = (valuesByLocation[d][year][cat] || 0) + v
        })
      }
    }
    for (const byYear of Object.values(valuesByLocation)) {
      for (const yr of Object.values(byYear)) {
        yr.Total = Object.values(yr).reduce((a, b) => a + b, 0)
      }
    }
    const metrics = ['Total', ...[...categories].sort()]
    return { level: 'district', metrics, valuesByLocation }
  },
})

// 5) Road-accident casualties by district + severity (merge siblings).
datasets.push({
  manifest: {
    id: 'road-accidents-by-district',
    name: 'Road Accident Casualties by District',
    description: 'Road-accident casualties by severity and district, 2011–2012 (data.gov.lk publishes no 2010 file).',
    secondarySource: 'Sri Lanka Police via Dept. of Census & Statistics',
    level: 'district',
    metrics: ['Total', 'Deaths', 'Grievous Injury', 'Non Grievous Injury'],
    measure: COUNT('casualties'),
    citation: 'Sri Lanka Police (via data.gov.lk)',
    citationUrl: 'https://data.gov.lk/dataset/road-accident-data-severity-injuries-2012',
    tags: ['local', 'road', 'accidents', 'safety', 'district'],
  },
  async parse() {
    const base = 'https://data.gov.lk/sites/default/files/road_accident_data_by_severity_of_injuries_'
    const valuesByLocation = {}
    for (const year of ['2010', '2011', '2012']) {
      let csv
      try { csv = await fetchText(`${base}${year}.csv`) } catch (e) { console.warn(`  road-accidents ${year}: ${e.message}`); continue }
      const lines = csv.split(/\r?\n/).filter((l) => l.trim())
      for (const line of lines.slice(1)) {
        const c = splitCsvLine(line)
        // Police areas: "Chilaw (Chilaw & Puttalam Divisions)" is Puttalam district.
        const d = placeRow(tidyLabel(c[0]), 'district', 'road-accidents-by-district')
        if (!d) continue
        const deaths = (num(c[1]) || 0) + (num(c[2]) || 0)
        const grievous = (num(c[3]) || 0) + (num(c[4]) || 0)
        const nonGrievous = (num(c[5]) || 0) + (num(c[6]) || 0)
        const total = num(c[7]) ?? deaths + grievous + nonGrievous
        valuesByLocation[d] ||= {}
        const cur = valuesByLocation[d][year] || { Total: 0, Deaths: 0, 'Grievous Injury': 0, 'Non Grievous Injury': 0 }
        cur.Total += total
        cur.Deaths += deaths
        cur['Grievous Injury'] += grievous
        cur['Non Grievous Injury'] += nonGrievous
        valuesByLocation[d][year] = cur
      }
    }
    return { level: 'district', metrics: ['Total', 'Deaths', 'Grievous Injury', 'Non Grievous Injury'], valuesByLocation }
  },
})

// 6) Unemployment rate by district, 2009-2014 (XLSX; the .csv sibling is corrupt).
datasets.push({
  manifest: {
    id: 'unemployment-by-district',
    name: 'Unemployment Rate by District',
    description: 'Unemployment rate (%) by district, 2009–2014. The Labour Force Survey covered Northern Province districts from 2011.',
    secondarySource: 'Dept. of Census & Statistics — Labour Force Survey',
    level: 'district',
    metrics: ['Value'],
    measure: PERCENT(),
    citation: 'Department of Census and Statistics, Sri Lanka (via data.gov.lk)',
    citationUrl: 'https://data.gov.lk/dataset/unemployment-rate-province-and-district-2009-2014',
    tags: ['local', 'unemployment', 'labour', 'district'],
  },
  async parse() {
    const rows = readXlsx(await fetchBuffer('https://data.gov.lk/sites/default/files/Unemployment%20rate%20%28%25%29%20by%20province%20and%20district%202009%20-%202014.xlsx'))
    const years = ['2009', '2010', '2011', '2012', '2013', '2014']
    const valuesByLocation = {}
    for (const r of rows) {
      const district = canonicalDistrict(tidyLabel(r[0]))
      if (!district) continue
      const byYear = {}
      years.forEach((y, i) => {
        const v = num(r[i + 1])
        if (v !== null) byYear[y] = { Value: round(v, 2) }
      })
      if (Object.keys(byYear).length) valuesByLocation[district] = byYear
    }
    return { level: 'district', metrics: ['Value'], valuesByLocation }
  },
})

// 7) Labour-force participation by district, 2010-2014 (XLSX; multi-metric).
//    Columns: [name, 2010_count, 2010_rate, 2011_count, 2011_rate, ...].
datasets.push({
  manifest: {
    id: 'labour-force-participation-by-district',
    name: 'Labour Force Participation by District',
    description: 'Labour-force participation rate (%) and participant count by district, 2010–2014. Northern Province districts are covered from 2011.',
    secondarySource: 'Dept. of Census & Statistics — Labour Force Survey',
    level: 'district',
    metrics: ['Rate', 'Participants'],
    measure: PERCENT(),
    metricMeasures: { Rate: PERCENT(), Participants: COUNT('persons', 'last') },
    citation: 'Department of Census and Statistics, Sri Lanka (via data.gov.lk)',
    citationUrl: 'https://data.gov.lk/dataset/labour-force-participation-province-and-district-2010-2014',
    tags: ['local', 'labour', 'employment', 'district'],
  },
  async parse() {
    const rows = readXlsx(await fetchBuffer('https://data.gov.lk/sites/default/files/Labour%20force%20participation%20by%20province%20and%20district%202010-2014.xlsx'))
    const years = ['2010', '2011', '2012', '2013', '2014']
    const valuesByLocation = {}
    for (const r of rows) {
      const district = canonicalDistrict(tidyLabel(r[0]))
      if (!district) continue
      const byYear = {}
      years.forEach((y, j) => {
        const count = num(r[1 + j * 2])
        const rate = num(r[2 + j * 2])
        const cell = {}
        if (rate !== null) cell.Rate = round(rate, 2)
        if (count !== null) cell.Participants = Math.round(count)
        if (Object.keys(cell).length) byYear[y] = cell
      })
      if (Object.keys(byYear).length) valuesByLocation[district] = byYear
    }
    return { level: 'district', metrics: ['Rate', 'Participants'], valuesByLocation }
  },
})

// 8) Household expenditure by district, 2012/13 HIES (XLSX; multi-metric, Rs./month).
const MONTHLY_RS = { kind: 'currency', unit: '/month', currency: 'Rs', scale: 1, additive: false, annualRollup: 'mean' }
datasets.push({
  manifest: {
    id: 'household-expenditure-by-district',
    name: 'Household Expenditure by District',
    description: 'Average monthly household expenditure (Rs.) by district from HIES 2012/13 (published as 2013) — total, food & drink, non-food, and food ratio (%). Averages: not summable across districts.',
    secondarySource: 'Dept. of Census & Statistics — HIES',
    level: 'district',
    metrics: ['Total', 'Food and Drink', 'Non-food', 'Food ratio'],
    measure: MONTHLY_RS,
    metricMeasures: { Total: MONTHLY_RS, 'Food and Drink': MONTHLY_RS, 'Non-food': MONTHLY_RS, 'Food ratio': PERCENT() },
    citation: 'Department of Census and Statistics, Sri Lanka (via data.gov.lk)',
    citationUrl: 'https://data.gov.lk/dataset/household-expenditure-province-and-district-2013',
    tags: ['local', 'expenditure', 'hies', 'district'],
  },
  async parse() {
    const rows = readXlsx(await fetchBuffer('https://data.gov.lk/sites/default/files/Household%20expenditure%20%28Rs.%20average%20monthly%29%20on%20Food%20and%20drink%2C%20Non-food%20and%20Food%20ratio%2A%20by%20Province%20and%20District%20-%202013.xlsx'))
    const cols = ['Total', 'Food and Drink', 'Non-food', 'Food ratio']
    const valuesByLocation = {}
    for (const r of rows) {
      const district = canonicalDistrict(tidyLabel(r[0]))
      if (!district) continue
      const cell = {}
      cols.forEach((c, i) => {
        const v = num(r[i + 1])
        if (v !== null) cell[c] = c === 'Food ratio' ? round(v, 2) : Math.round(v)
      })
      if (Object.keys(cell).length) valuesByLocation[district] = { 2013: cell }
    }
    return { level: 'district', metrics: cols, valuesByLocation }
  },
})

// 9) Poverty indicators by district, HIES 2012/13–2019 (CBSL ESS 2026 table 2.13).
//    Survey rounds are keyed by their starting year (HIES 2012/13 → 2012),
//    the World Bank WDI convention, so they line up with Census 2012.
//    The table carries two poverty lines: the old one (2002 CCPI based) for
//    every round, and the updated one (2012/13 NCPI based) for 2019 only. The
//    old-line metrics keep their names so the rounds compare; the updated line
//    adds "(updated line)" metrics for 2019. The 2026 edition repeats the 2025
//    figures exactly.
const POVERTY_TABLE_URL = 'https://www.cbsl.gov.lk/sites/default/files/cbslweb_documents/statistics/sheets/ess_2026_table2.13_e.xlsx'
const POVERTY_CITATION = 'Central Bank of Sri Lanka, Economic & Social Statistics 2026 (Table 2.13), from DCS HIES'
const POVERTY_METRICS = ['Head Count Index', 'Poor Household %', 'Poverty Gap']
// Column of each (indicator, survey period) in the sheet; the header row is checked before use.
const POVERTY_HEADER = ['2012/13', '2016', '2019(a)', '2019(b)', '2012/13', '2016', '2019(a)', '2019(b)', '2012/13', '2016', '2019(a)', '2019(b)']
const povertyCols = (period) => ({ head: 2 + period, poor: 6 + period, gap: 10 + period })

let povertyRowsPromise = null
function loadPovertyRows() {
  povertyRowsPromise ||= (async () => {
    const rows = readXlsx(await fetchBuffer(POVERTY_TABLE_URL))
    const header = rows.find((r) => String(r[2] ?? '').trim() === '2012/13')
    const got = (header ?? []).slice(2, 14).map((c) => String(c ?? '').trim())
    if (got.join('|') !== POVERTY_HEADER.join('|')) throw new Error(`ESS table 2.13 columns changed: ${JSON.stringify(got)}`)
    return rows
  })()
  return povertyRowsPromise
}

/** One poverty line's indicators by district for the given (year, period column) pairs. */
function povertyByDistrict(rows, periods) {
  const valuesByLocation = {}
  for (const r of rows) {
    const district = canonicalDistrict(tidyLabel(r[1]))
    if (!district) continue
    const byYear = {}
    for (const { year, period } of periods) {
      const { head, poor, gap } = povertyCols(period)
      const cell = {}
      const h = num(r[head])
      const p = num(r[poor])
      const g = num(r[gap])
      if (h !== null) cell['Head Count Index'] = round(h, 2)
      if (p !== null) cell['Poor Household %'] = round(p, 2)
      if (g !== null) cell['Poverty Gap'] = round(g, 2)
      if (Object.keys(cell).length) byYear[year] = cell
    }
    if (Object.keys(byYear).length) valuesByLocation[district] = byYear
  }
  return { level: 'district', metrics: POVERTY_METRICS, valuesByLocation }
}

const UPDATED_LINE = (metric) => `${metric} (updated line)`
const POVERTY_ALL_METRICS = [...POVERTY_METRICS, ...POVERTY_METRICS.map(UPDATED_LINE)]

datasets.push({
  manifest: {
    id: 'poverty-by-district',
    name: 'Poverty Indicators by District',
    description: 'District poverty headcount index, poor-household share, and poverty gap index (all %) from the HIES. The first three metrics use the older official poverty line (2002 CCPI based) for the rounds 2012/13 (shown as 2012), 2016 and 2019, so the rounds compare. The "(updated line)" metrics use the updated official line (2012/13 NCPI based), published for 2019 only; it sits well above the older line (14.3% of Sri Lankans poor in 2019 against 3.2%), so the two lines are not comparable.',
    secondarySource: 'Central Bank of Sri Lanka — ESS 2026',
    level: 'district',
    metrics: POVERTY_ALL_METRICS,
    measure: PERCENT(),
    metricMeasures: Object.fromEntries(POVERTY_ALL_METRICS.map((m) => [m, PERCENT()])),
    citation: POVERTY_CITATION,
    citationUrl: 'https://www.cbsl.gov.lk/en/statistics/economic-and-social-statistics/chapter-2',
    tags: ['local', 'poverty', 'hies', 'district'],
  },
  async parse() {
    let rows
    try {
      rows = await loadPovertyRows()
    } catch (e) {
      console.warn(`  poverty-by-district: ${e.message}`)
      // Earlier builds keyed HIES 2012/13 as 2013; migrate to the start-year key.
      return committedValues('poverty-by-district', (data) => {
        const valuesByLocation = {}
        for (const [loc, byYear] of Object.entries(data.valuesByLocation)) {
          const district = placeRow(loc, 'district', 'poverty-by-district')
          if (!district) continue
          valuesByLocation[district] = Object.fromEntries(Object.entries(byYear).map(([y, cell]) => [y === '2013' ? '2012' : y, cell]))
        }
        return { level: 'district', metrics: data.metrics, valuesByLocation }
      })
    }
    const old = povertyByDistrict(rows, [{ year: '2012', period: 0 }, { year: '2016', period: 1 }, { year: '2019', period: 2 }])
    const updated = povertyByDistrict(rows, [{ year: '2019', period: 3 }])
    for (const [district, byYear] of Object.entries(updated.valuesByLocation)) {
      const cell = ((old.valuesByLocation[district] ??= {})[2019] ??= {})
      for (const [metric, value] of Object.entries(byYear[2019])) cell[UPDATED_LINE(metric)] = value
    }
    return { level: 'district', metrics: POVERTY_ALL_METRICS, valuesByLocation: old.valuesByLocation }
  },
})

// 10) Population change 2012–2024, from the same Table 3.3 final counts as the
//     canonical population series (validate-datasets checks they agree).
datasets.push({
  manifest: {
    id: 'population-change-by-district-2012-2024',
    name: 'Population Change by District, 2012–2024',
    description:
      'Change in enumerated population between the 2012 and 2024 censuses: absolute change (persons), percentage change '
      + '(computed from the two counts) and the average annual growth rate DCS publishes (%).',
    secondarySource: 'Dept. of Census & Statistics — Census 2024',
    level: 'district',
    metrics: ['Change', 'Change %', 'Average annual growth rate'],
    measure: { ...COUNT('persons', 'sum') },
    metricMeasures: {
      Change: COUNT('persons', 'sum'),
      'Change %': PERCENT('last'),
      'Average annual growth rate': PERCENT('last'),
    },
    citation: CENSUS_2024_CITATION,
    citationUrl: CENSUS_2024_URL,
    tags: ['local', 'census', 'population', 'district', '2024', 'change'],
  },
  async parse() {
    const table = await loadCensusTable()
    const valuesByLocation = {}
    for (const [district, row] of Object.entries(table)) {
      const cell = {
        Change: row[2024] - row[2012],
        'Change %': round(((row[2024] - row[2012]) / row[2012]) * 100, 2),
      }
      if (row.growth2012to2024 !== null) cell['Average annual growth rate'] = row.growth2012to2024
      valuesByLocation[district] = { 2024: cell }
    }
    return { level: 'district', metrics: ['Change', 'Change %', 'Average annual growth rate'], valuesByLocation }
  },
})

// ---- Census 2024 district tables ------------------------------------------
//
// District tables of the DCS Census of Population and Housing 2024 Final
// Report, as structured by nuuuwan/lk_census_2024 (MIT), pinned to the commit
// the source inventory lists (scripts/source-inventory/upstream-listings.json).
// Each table's data.json gives one row per region with category `values` and
// often a `total_value`. Where DCS publishes a percentage distribution, the
// structured counts are back-calculated from the one-decimal percentages
// (Colombo: 0.7% of 661,822 households = 4,633), so those tables ship the
// percentage DCS printed, recovered as count / total to one decimal, and only
// the totals as counts. Tables whose counts DCS published ship them as well.
// Every table must place all 25 districts; repeated identical rows are
// dropped, conflicting ones fail the build.
const CENSUS_TABLES_SHA = 'e5d766e4caa90631a38019c793f607ee35742ddd'
const CENSUS_TABLES_ROOT = 'data/final-report-tables'
const censusTableUrl = (folder) => `https://raw.githubusercontent.com/nuuuwan/lk_census_2024/${CENSUS_TABLES_SHA}/${CENSUS_TABLES_ROOT}/${folder}/data.json`
const censusTableCitation = (tables) => `Department of Census and Statistics, Census of Population and Housing 2024 — Final Report, ${tables.length > 1 ? 'Tables' : 'Table'} ${tables.join(' and ')} (structured by nuuuwan/lk_census_2024)`
const censusTableLink = (folder) => `https://github.com/nuuuwan/lk_census_2024/tree/${CENSUS_TABLES_SHA}/${CENSUS_TABLES_ROOT}/${folder}`
const CENSUS_SOURCE = 'Dept. of Census & Statistics — Census 2024'

/** district → { values, total } for one structured census table. */
async function loadCensusDistricts(folder, id) {
  const rows = (await fetchJson(censusTableUrl(folder))).filter((r) => r.region_ent_type === 'district')
  const byDistrict = {}
  const seen = new Map()
  for (const r of rows) {
    const district = placeRow(r.region_name, 'district', id)
    if (!district) continue
    const signature = JSON.stringify([r.values, r.total_value ?? null])
    if (seen.has(district)) {
      if (seen.get(district) !== signature) throw new Error(`${id}: two different rows for ${district}`)
      continue
    }
    seen.set(district, signature)
    byDistrict[district] = { values: r.values ?? {}, total: r.total_value ?? null }
  }
  const missing = DISTRICTS.filter((d) => !(d in byDistrict))
  if (missing.length) throw new Error(`${id}: no row for ${missing.join(', ')}`)
  return byDistrict
}

const YEARS_LAST = (unit) => ({ kind: 'rate', unit, scale: 1, additive: false, annualRollup: 'last' })
const STOCK = (unit) => COUNT(unit, 'last')
/** A published one-decimal percentage, recovered from a structured count and its base. */
const share = (count, base) => (Number.isFinite(count) && Number.isFinite(base) && base > 0 ? round((count / base) * 100, 1) : null)
/** A structured fraction (0.411) as the published percentage (41.1). */
const pct = (fraction) => (Number.isFinite(fraction) ? round(fraction * 100, 1) : null)
const int = (v) => (Number.isFinite(v) ? Math.round(v) : null)

/** Fail when a district's category shares do not add up to the whole. */
function sharesAddUp(id, district, year, cell, names, tolerance = 0.6) {
  const sum = names.reduce((s, n) => s + (cell[n] ?? 0), 0)
  if (Math.abs(sum - 100) > tolerance) throw new Error(`${id}: ${district} ${year} shares sum to ${round(sum, 1)}`)
}

const PERCENTS = (names) => Object.fromEntries(names.map((n) => [n, PERCENT('last')]))

/**
 * One census dataset. `tables` are { number, folder } (several when one
 * dataset joins tables on the same base); `cell(rows, district, year)` returns
 * the metric → value object for a district-year, where rows[i] is table i's
 * { values, total } for that district.
 */
function censusDataset({ id, name, description, tables, years = [2024], metrics, metricMeasures, tags, cell, check }) {
  datasets.push({
    manifest: {
      id,
      name,
      description,
      secondarySource: CENSUS_SOURCE,
      level: 'district',
      metrics,
      measure: metricMeasures[metrics[0]],
      metricMeasures,
      citation: censusTableCitation(tables.map((t) => t.number)),
      citationUrl: censusTableLink(tables[0].folder),
      tags: ['local', 'census', 'district', ...years.map(String), ...tags],
    },
    async parse() {
      const loaded = await Promise.all(tables.map((t) => loadCensusDistricts(t.folder, id)))
      const valuesByLocation = {}
      for (const district of DISTRICTS) {
        const rows = loaded.map((byDistrict) => byDistrict[district])
        for (const year of years) {
          const raw = cell(rows, district, year)
          const out = Object.fromEntries(Object.entries(raw).filter(([, v]) => Number.isFinite(v)))
          if (Object.keys(out).length === 0) continue
          check?.(district, year, out, rows)
          ;(valuesByLocation[district] ??= {})[year] = out
        }
      }
      return { level: 'district', metrics, valuesByLocation }
    },
  })
}

// 11) Labour force and unemployment (Table 8.10: published counts).
censusDataset({
  id: 'census-2024-labour-force',
  name: 'Labour Force and Unemployment by District (Census 2024)',
  description: 'Unemployment rate (% of the labour force), labour force and unemployed persons by district, from the 2024 census. The rate is computed from the published counts and matches the published one-decimal rate.',
  tables: [{ number: '8.10', folder: CENSUS_2024_TABLES['8.10'] }],
  metrics: ['Unemployment rate', 'Labour force', 'Unemployed'],
  metricMeasures: { 'Unemployment rate': PERCENT('last'), 'Labour force': STOCK('persons'), Unemployed: STOCK('persons') },
  tags: ['labour', 'employment'],
  cell: ([t]) => ({ 'Unemployment rate': share(t.values.unemployed, t.total), 'Labour force': int(t.total), Unemployed: int(t.values.unemployed) }),
  check: (district, _year, _cell, [t]) => {
    if (t.values.employed + t.values.unemployed !== t.total) throw new Error(`census-2024-labour-force: ${district} employed + unemployed ≠ labour force`)
  },
})

// 12) Drinking water (Table 11.10: percentage distribution of households).
const WATER = ['Within the housing unit', 'Within the premises', 'Outside the premises']
censusDataset({
  id: 'census-2024-drinking-water',
  name: 'Drinking Water Access by District (Census 2024)',
  description: 'Share of households by where their drinking water is available (within the housing unit, within the premises, outside the premises), and the number of households, from the 2024 census.',
  tables: [{ number: '11.10', folder: CENSUS_2024_TABLES['11.10'] }],
  metrics: [...WATER, 'Households'],
  metricMeasures: { ...PERCENTS(WATER), Households: STOCK('households') },
  tags: ['housing', 'water'],
  cell: ([t]) => ({
    'Within the housing unit': share(t.values.within_housing_unit, t.total),
    'Within the premises': share(t.values.within_premises, t.total),
    'Outside the premises': share(t.values.outside_premises, t.total),
    Households: int(t.total),
  }),
  check: (district, year, cell) => sharesAddUp('census-2024-drinking-water', district, year, cell, WATER),
})

// 13) Cooking fuel, 2012 and 2024 (Table 11.12: percentages).
censusDataset({
  id: 'census-2024-cooking-fuel',
  name: 'Firewood and Gas for Cooking by District (Census 2012 and 2024)',
  description: 'Share of households using firewood, and using gas, as the main source of energy for cooking, in the 2012 and 2024 censuses.',
  tables: [{ number: '11.12', folder: CENSUS_2024_TABLES['11.12'] }],
  years: [2012, 2024],
  metrics: ['Firewood', 'Gas'],
  metricMeasures: PERCENTS(['Firewood', 'Gas']),
  tags: ['housing', 'energy'],
  cell: ([t], _d, year) => ({ Firewood: pct(t.values[`p_firewood_${year}`]), Gas: pct(t.values[`p_gas_${year}`]) }),
})

// 14) Toilets (Table 11.16: percentages).
const TOILETS = ['Water-sealed', 'Not water-sealed', 'Other']
censusDataset({
  id: 'census-2024-toilets',
  name: 'Toilet Type Used by Households by District (Census 2024)',
  description: 'Share of households by the type of toilet they use (water-sealed, not water-sealed, other), from the 2024 census.',
  tables: [{ number: '11.16', folder: CENSUS_2024_TABLES['11.16'] }],
  metrics: TOILETS,
  metricMeasures: PERCENTS(TOILETS),
  tags: ['housing', 'sanitation'],
  cell: ([t]) => ({ 'Water-sealed': pct(t.values.p_water_sealed), 'Not water-sealed': pct(t.values.p_not_water_sealed), Other: pct(t.values.p_other) }),
  check: (district, year, cell) => sharesAddUp('census-2024-toilets', district, year, cell, TOILETS),
})

// 15) Housing tenure (Table 11.4: percentages).
const TENURE = ['Owned by a household member', 'Rented from government', 'Rented privately', 'Rent-free', 'Encroached', 'Other']
censusDataset({
  id: 'census-2024-housing-tenure',
  name: 'Housing Tenure by District (Census 2024)',
  description: 'Share of occupied housing units by tenure: owned by a household member, rented or leased from government, rented or leased privately, occupied free of rent, encroached, or other, from the 2024 census.',
  tables: [{ number: '11.4', folder: CENSUS_2024_TABLES['11.4'] }],
  metrics: TENURE,
  metricMeasures: PERCENTS(TENURE),
  tags: ['housing', 'tenure'],
  cell: ([t]) => ({
    'Owned by a household member': pct(t.values.p_owned_by_a_household_member),
    'Rented from government': pct(t.values.p_rent_or_lease_government_owned),
    'Rented privately': pct(t.values.p_rent_or_lease_privately_owned),
    'Rent-free': pct(t.values.p_rent_or_lease_free_of_rent),
    Encroached: pct(t.values.p_encroached),
    Other: pct(t.values.p_other),
  }),
  check: (district, year, cell) => sharesAddUp('census-2024-housing-tenure', district, year, cell, TENURE),
})

// 16) Housing units, 2012 and 2024 (Table 11.2: published counts).
censusDataset({
  id: 'census-2024-housing-units',
  name: 'Occupied and Vacant Housing Units by District (Census 2012 and 2024)',
  description: 'Occupied housing units, and units permanently closed or vacant, with the closed or vacant share of all units, in the 2012 and 2024 censuses.',
  tables: [{ number: '11.2', folder: CENSUS_2024_TABLES['11.2'] }],
  years: [2012, 2024],
  metrics: ['Closed or vacant %', 'Occupied units', 'Closed or vacant units'],
  metricMeasures: { 'Closed or vacant %': PERCENT('last'), 'Occupied units': STOCK('housing units'), 'Closed or vacant units': STOCK('housing units') },
  tags: ['housing'],
  cell: ([t], _d, year) => {
    const occupied = t.values[`occupied_${year}`]
    const vacant = t.values[`permanently_closed_or_vacant_${year}`]
    return { 'Closed or vacant %': share(vacant, occupied + vacant), 'Occupied units': int(occupied), 'Closed or vacant units': int(vacant) }
  },
})

// 17) Household type (Table 10.2: percentage distribution of households).
const HOUSEHOLD_TYPES = ['One person', 'Nuclear', 'Extended', 'Composite']
censusDataset({
  id: 'census-2024-household-type',
  name: 'Households by Type by District (Census 2024)',
  description: 'Share of households that are one-person, nuclear, extended or composite, and the number of households, from the 2024 census.',
  tables: [{ number: '10.2', folder: CENSUS_2024_TABLES['10.2'] }],
  metrics: [...HOUSEHOLD_TYPES, 'Households'],
  metricMeasures: { ...PERCENTS(HOUSEHOLD_TYPES), Households: STOCK('households') },
  tags: ['households'],
  cell: ([t]) => ({
    'One person': share(t.values.one_person, t.total),
    Nuclear: share(t.values.nuclear, t.total),
    Extended: share(t.values.extended, t.total),
    Composite: share(t.values.composite, t.total),
    Households: int(t.total),
  }),
  check: (district, year, cell) => sharesAddUp('census-2024-household-type', district, year, cell, HOUSEHOLD_TYPES),
})

// 18) Heads of household (Tables 10.5 sex and age, 10.9 education).
const HEAD_EDUCATION = ['Never attended school', 'Passed grade 1–5', 'Passed grade 6–10', 'G.C.E. (O/L) or equivalent', 'G.C.E. (A/L) and over']
censusDataset({
  id: 'census-2024-household-heads',
  name: 'Heads of Household by District (Census 2024)',
  description: 'Share of households headed by a woman and by someone aged 65 or over, and household heads by highest educational qualification, from the 2024 census.',
  tables: [
    { number: '10.5', folder: CENSUS_2024_TABLES['10.5'] },
    { number: '10.9', folder: CENSUS_2024_TABLES['10.9'] },
  ],
  metrics: ['Female-headed', 'Head aged 65 and over', ...HEAD_EDUCATION],
  metricMeasures: PERCENTS(['Female-headed', 'Head aged 65 and over', ...HEAD_EDUCATION]),
  tags: ['households', 'gender', 'education'],
  cell: ([sexAge, edu]) => ({
    'Female-headed': share(sexAge.values.female, sexAge.values.total_households),
    'Head aged 65 and over': share(sexAge.values.age_65_above, sexAge.values.total_households),
    'Never attended school': share(edu.values.no_schooling, edu.total),
    'Passed grade 1–5': share(edu.values.passed_1_5_years, edu.total),
    'Passed grade 6–10': share(edu.values.passed_6_10_years, edu.total),
    'G.C.E. (O/L) or equivalent': share(edu.values.gce_ol, edu.total),
    'G.C.E. (A/L) and over': share(edu.values.gce_al, edu.total),
  }),
  check: (district, year, cell, [sexAge, edu]) => {
    if (sexAge.values.total_households !== edu.total) throw new Error(`census-2024-household-heads: ${district} tables 10.5 and 10.9 count different households`)
    if (sexAge.values.male + sexAge.values.female !== sexAge.values.total_households) throw new Error(`census-2024-household-heads: ${district} male + female heads ≠ households`)
    sharesAddUp('census-2024-household-heads', district, year, cell, HEAD_EDUCATION)
  },
})

// 19) Urban, rural and estate sectors (Table 3.6: published counts).
const SECTORS = ['Urban', 'Estate (urban)', 'Rural', 'Estate (rural)']
censusDataset({
  id: 'census-2024-sector',
  name: 'Population by Sector by District (Census 2024)',
  description: 'Share of each district’s population living in the urban, estate (urban), rural and estate (rural) sectors, from the 2024 census.',
  tables: [{ number: '3.6', folder: CENSUS_2024_TABLES['3.6'] }],
  metrics: SECTORS,
  metricMeasures: PERCENTS(SECTORS),
  tags: ['urbanisation', 'sector'],
  cell: ([t]) => ({
    Urban: share(t.values.urban, t.total),
    'Estate (urban)': share(t.values.estate_urban, t.total),
    Rural: share(t.values.rural, t.total),
    'Estate (rural)': share(t.values.estate_rural, t.total),
  }),
  check: (district, year, cell) => sharesAddUp('census-2024-sector', district, year, cell, SECTORS),
})

// 20) Religion, 2012 and 2024 (Tables 6.1.14 and 6.1.15: published counts).
const RELIGIONS = ['Buddhist', 'Hindu', 'Islam', 'Roman Catholic', 'Other Christian', 'Other']
censusDataset({
  id: 'census-2024-religion',
  name: 'Population by Religion by District (Census 2012 and 2024)',
  description: 'Share of each district’s population by religion in the 2012 and 2024 censuses.',
  tables: [
    { number: '6.1.14', folder: CENSUS_2024_TABLES['6.1.14'] },
    { number: '6.1.15', folder: CENSUS_2024_TABLES['6.1.15'] },
  ],
  years: [2012, 2024],
  metrics: RELIGIONS,
  metricMeasures: PERCENTS(RELIGIONS),
  tags: ['religion'],
  cell: ([y2012, y2024], _d, year) => {
    const t = year === 2012 ? y2012 : y2024
    return {
      Buddhist: share(t.values.buddhist, t.total),
      Hindu: share(t.values.hindu, t.total),
      Islam: share(t.values.islam, t.total),
      'Roman Catholic': share(t.values.roman_catholic, t.total),
      'Other Christian': share(t.values.other_christian, t.total),
      Other: share(t.values.other, t.total),
    }
  },
  check: (district, year, cell) => sharesAddUp('census-2024-religion', district, year, cell, RELIGIONS),
})

// 21) Ethnic group, 2012 and 2024 (Table 6.1.11: published counts).
const ETHNIC = ['Sinhalese', 'Sri Lankan Tamil', 'Indian Tamil', 'Sri Lankan Moor', 'Burgher', 'Malay', 'Other']
censusDataset({
  id: 'census-2024-ethnicity',
  name: 'Population by Ethnic Group by District (Census 2012 and 2024)',
  description: 'Share of each district’s population by ethnic group in the 2012 and 2024 censuses. "Indian Tamil" is the census’s Indian and Malaiyaga Tamil group.',
  tables: [{ number: '6.1.11', folder: CENSUS_2024_TABLES['6.1.11'] }],
  years: [2012, 2024],
  metrics: ETHNIC,
  metricMeasures: PERCENTS(ETHNIC),
  tags: ['ethnicity'],
  cell: ([t], _d, year) => {
    const v = (k) => t.values[`${k}_${year}`]
    const total = v('total')
    return {
      Sinhalese: share(v('sinhalese'), total),
      'Sri Lankan Tamil': share(v('sl_tamil'), total),
      'Indian Tamil': share(v('ind_and_malaiyaga_tamil'), total),
      'Sri Lankan Moor': share(v('sl_moor'), total),
      Burgher: share(v('burgher'), total),
      Malay: share(v('malay'), total),
      Other: share(v('other'), total),
    }
  },
  check: (district, year, cell) => sharesAddUp('census-2024-ethnicity', district, year, cell, ETHNIC),
})

// 22) Education of adults, 2012 and 2024 (Table 7.7: percentages).
const ADULT_EDUCATION = ['No schooling', 'Passed grade 1–5', 'Passed grade 6–10', 'G.C.E. (O/L) or equivalent', 'G.C.E. (A/L) or over']
censusDataset({
  id: 'census-2024-adult-education',
  name: 'Educational Attainment of Adults by District (Census 2012 and 2024)',
  description: 'Share of the population aged 25 and over by highest level of education, in the 2012 and 2024 censuses, with the number of people aged 25 and over.',
  tables: [{ number: '7.7', folder: CENSUS_2024_TABLES['7.7'] }],
  years: [2012, 2024],
  metrics: [...ADULT_EDUCATION, 'Population aged 25 and over'],
  metricMeasures: { ...PERCENTS(ADULT_EDUCATION), 'Population aged 25 and over': STOCK('persons') },
  tags: ['education'],
  cell: ([t], _d, year) => {
    const v = (k) => t.values[`${k}_${year}`]
    return {
      'No schooling': pct(v('p_no_schooling')),
      'Passed grade 1–5': pct(v('p_passed_1_5_years')),
      'Passed grade 6–10': pct(v('p_passed_6_10_years')),
      'G.C.E. (O/L) or equivalent': pct(v('p_gce_ol')),
      'G.C.E. (A/L) or over': pct(v('p_gce_al')),
      'Population aged 25 and over': int(v('total_value')),
    }
  },
  check: (district, year, cell) => sharesAddUp('census-2024-adult-education', district, year, cell, ADULT_EDUCATION),
})

// 23) Literacy (Tables 7.10 language literacy, aged 10+; 7.13 computer and digital literacy, aged 5+).
const LANGUAGES = ['At least one language', 'Sinhala', 'Tamil', 'English']
censusDataset({
  id: 'census-2024-literacy',
  name: 'Language, Computer and Digital Literacy by District (Census 2024)',
  description: 'Literacy rates from the 2024 census: in at least one language, in Sinhala, in Tamil and in English (population aged 10 and over), and computer and digital literacy (population aged 5 and over). Not comparable with Literacy Rate by District, which is the 2012 rate for people aged 15 and over.',
  tables: [
    { number: '7.10', folder: CENSUS_2024_TABLES['7.10'] },
    { number: '7.13', folder: CENSUS_2024_TABLES['7.13'] },
  ],
  metrics: [...LANGUAGES, 'Computer literacy', 'Digital literacy'],
  metricMeasures: PERCENTS([...LANGUAGES, 'Computer literacy', 'Digital literacy']),
  tags: ['education', 'language-literacy', 'digital'],
  cell: ([lang, digital]) => ({
    'At least one language': share(lang.values.at_least_one_language, lang.total),
    Sinhala: share(lang.values.sinhala, lang.total),
    Tamil: share(lang.values.tamil, lang.total),
    English: share(lang.values.english, lang.total),
    'Computer literacy': Number.isFinite(digital.values.computer_literacy_rate) ? round(digital.values.computer_literacy_rate, 1) : null,
    'Digital literacy': Number.isFinite(digital.values.digital_literacy_rate) ? round(digital.values.digital_literacy_rate, 1) : null,
  }),
})

// 24) Preschool attendance (Table 7.4: percentages).
const PRESCHOOL = ['Age 3', 'Age 4', 'Age 5']
censusDataset({
  id: 'census-2024-preschool',
  name: 'Children in Preschool by District (Census 2024)',
  description: 'Share of children aged 3, 4 and 5 receiving preschool education, from the 2024 census.',
  tables: [{ number: '7.4', folder: CENSUS_2024_TABLES['7.4'] }],
  metrics: PRESCHOOL,
  metricMeasures: PERCENTS(PRESCHOOL),
  tags: ['education', 'children'],
  cell: ([t]) => ({ 'Age 3': pct(t.values.p_3_years), 'Age 4': pct(t.values.p_4_years), 'Age 5': pct(t.values.p_5_years) }),
})

// 25) Non-communicable diseases (Table 6.3.4: prevalence, % of the population).
const NCD = ['Diabetes', 'High cholesterol', 'High blood pressure', 'Heart disease', 'Kidney disease', 'Thalassemia', 'Cancer', 'Stroke', 'Asthma', 'Epilepsy']
const NCD_KEYS = ['diabetes', 'high_cholesterol', 'high_blood_pressure', 'heart_disease', 'kidney_disease', 'thalassemia', 'cancer', 'stroke', 'asthma', 'epilepsy']
censusDataset({
  id: 'census-2024-ncd',
  name: 'Non-Communicable Disease Prevalence by District (Census 2024)',
  description: 'Share of the population reporting each non-communicable disease in the 2024 census. The figures are self-reported, so undiagnosed cases are not counted.',
  tables: [{ number: '6.3.4', folder: CENSUS_2024_TABLES['6.3.4'] }],
  metrics: NCD,
  metricMeasures: PERCENTS(NCD),
  tags: ['health'],
  cell: ([t]) => Object.fromEntries(NCD.map((n, i) => [n, share(t.values[NCD_KEYS[i]], t.total)])),
})

// 26) Lifetime and recent migration (Tables 5.1.2 and 5.1.5: published counts).
const MIGRATION = ['Net lifetime migration', 'Lifetime in-migrants', 'Lifetime out-migrants', 'Net migration', 'In-migration', 'Out-migration']
censusDataset({
  id: 'census-2024-migration',
  name: 'Internal Migration by District (Census 2024)',
  description: 'People born elsewhere who live in the district (lifetime in-migrants), people born in the district who live elsewhere (lifetime out-migrants) and the net of the two; and in-, out- and net migration by previous district of residence, from the 2024 census.',
  tables: [
    { number: '5.1.2', folder: CENSUS_2024_TABLES['5.1.2'] },
    { number: '5.1.5', folder: CENSUS_2024_TABLES['5.1.5'] },
  ],
  metrics: MIGRATION,
  metricMeasures: Object.fromEntries(MIGRATION.map((m) => [m, STOCK('persons')])),
  tags: ['migration'],
  cell: ([life, recent]) => ({
    'Net lifetime migration': int(life.values.in_migrants - life.values.out_migrants),
    'Lifetime in-migrants': int(life.values.in_migrants),
    'Lifetime out-migrants': int(life.values.out_migrants),
    'Net migration': int(recent.values.in_migrants - recent.values.out_migrants),
    'In-migration': int(recent.values.in_migrants),
    'Out-migration': int(recent.values.out_migrants),
  }),
})

// 27) People temporarily abroad (Tables 5.2.1 by sex: published counts; 5.2.3 by reason).
const ABROAD_REASONS = ['For employment', 'For education', 'Accompanying family', 'Other reason']
censusDataset({
  id: 'census-2024-living-abroad',
  name: 'Population Temporarily Living Abroad by District (Census 2024)',
  description: 'Usual residents temporarily living abroad at the 2024 census, in total and by sex, and the share abroad for employment, for education, accompanying a family member, or for another reason.',
  tables: [
    { number: '5.2.1', folder: CENSUS_2024_TABLES['5.2.1'] },
    { number: '5.2.3', folder: CENSUS_2024_TABLES['5.2.3'] },
  ],
  metrics: ['Living abroad', 'Men', 'Women', ...ABROAD_REASONS],
  metricMeasures: { 'Living abroad': STOCK('persons'), Men: STOCK('persons'), Women: STOCK('persons'), ...PERCENTS(ABROAD_REASONS) },
  tags: ['migration', 'abroad'],
  cell: ([bySex, byReason]) => ({
    'Living abroad': int(bySex.total),
    Men: int(bySex.values.male),
    Women: int(bySex.values.female),
    'For employment': share(byReason.values.employment, byReason.total),
    'For education': share(byReason.values.education, byReason.total),
    'Accompanying family': share(byReason.values.accompanying_family_member_in_need, byReason.total),
    'Other reason': share(byReason.values.other, byReason.total),
  }),
  check: (district, year, cell, [bySex, byReason]) => {
    if (bySex.total !== byReason.total) throw new Error(`census-2024-living-abroad: ${district} tables 5.2.1 and 5.2.3 count different people`)
    if (bySex.values.male + bySex.values.female !== bySex.total) throw new Error(`census-2024-living-abroad: ${district} men + women ≠ total`)
    sharesAddUp('census-2024-living-abroad', district, year, cell, ABROAD_REASONS)
  },
})

// 28) Mean age at marriage, 2012 and 2024 (Table 9.10).
censusDataset({
  id: 'census-2024-age-at-marriage',
  name: 'Mean Age at Marriage by District (Census 2012 and 2024)',
  description: 'Mean age at marriage of women and of men, by district of usual residence, in the 2012 and 2024 censuses.',
  tables: [{ number: '9.10', folder: CENSUS_2024_TABLES['9.10'] }],
  years: [2012, 2024],
  metrics: ['Women', 'Men'],
  metricMeasures: { Women: YEARS_LAST('years'), Men: YEARS_LAST('years') },
  tags: ['marriage'],
  cell: ([t], _d, year) => ({ Women: t.values[`avg_age_female_${year}`], Men: t.values[`avg_age_male_${year}`] }),
})

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

function withDecimals(measure, values) {
  return { ...measure, sourceDecimals: inferSourceDecimals(values) }
}

// --only a,b (or --only=a,b) rebuilds just those datasets and keeps every other committed entry.
const onlyAt = process.argv.findIndex((a) => a === '--only' || a.startsWith('--only='))
const only = onlyAt === -1
  ? null
  : new Set((process.argv[onlyAt].includes('=') ? process.argv[onlyAt].split('=')[1] : process.argv[onlyAt + 1] ?? '').split(',').map((x) => x.trim()).filter(Boolean))
if (only) {
  const unknown = [...only].filter((id) => !datasets.some((ds) => ds.manifest.id === id))
  if (only.size === 0 || unknown.length) throw new Error(`--only: give known dataset ids (unknown: ${JSON.stringify(unknown)})`)
}

const manifest = []
let failures = 0
for (const ds of only ? datasets.filter((d) => only.has(d.manifest.id)) : datasets) {
  try {
    const parsed = await ds.parse()
    const locations = Object.keys(parsed.valuesByLocation)
    if (locations.length === 0) throw new Error('no locations parsed')
    const canonical = parsed.level === 'district' ? DISTRICTS : PROVINCES
    const stray = locations.filter((l) => !canonical.includes(l))
    if (stray.length) throw new Error(`non-canonical locations ${JSON.stringify(stray)}`)

    const years = [...new Set(Object.values(parsed.valuesByLocation).flatMap((b) => Object.keys(b)))]
      .map(Number).filter(Number.isFinite).sort((a, b) => a - b)
    const valuesFor = (metric) => Object.values(parsed.valuesByLocation)
      .flatMap((byYear) => Object.values(byYear).map((cell) => cell[metric]))
      .filter((v) => typeof v === 'number')

    const { measure: baseMeasure, metricMeasures: baseMetricMeasures, ...manifestFields } = ds.manifest
    const measure = withDecimals(baseMeasure, valuesFor(parsed.metrics[0]))
    const metricMeasures = baseMetricMeasures
      ? Object.fromEntries(Object.entries(baseMetricMeasures).map(([m, spec]) => [m, withDecimals(spec, valuesFor(m))]))
      : undefined
    const dataFile = {
      level: parsed.level,
      unit: legacyUnit(measure),
      metrics: parsed.metrics,
      valuesByLocation: parsed.valuesByLocation,
    }
    fs.writeFileSync(path.join(OUT_DIR, `${ds.manifest.id}.json`), JSON.stringify(dataFile))
    manifest.push({
      ...manifestFields,
      source: 'local',
      unit: legacyUnit(measure),
      measure,
      ...(metricMeasures ? {
        metricMeasures,
        metricUnits: Object.fromEntries(Object.entries(metricMeasures).map(([m, spec]) => [m, legacyUnit(spec)])),
      } : {}),
      path: `local:${ds.manifest.id}`,
      years,
      metrics: parsed.metrics,
      defaultMetric: parsed.metrics[0],
      hasGeo: parsed.level !== 'national',
      hasTime: years.length > 1,
      latestObservation: String(years[years.length - 1]),
      fetchedAt: BUILT_AT,
    })
    console.log(`✓ ${ds.manifest.id}: ${locations.length} locations, years ${years[0]}–${years[years.length - 1]}`)
  } catch (e) {
    failures++
    console.error(`✗ ${ds.manifest.id}: ${e.message}`)
  }
}

if (failures > 0) {
  console.error(`\n${failures} dataset(s) failed; manifest NOT written.`)
  process.exit(1)
}
if (only) {
  // Every dataset not rebuilt keeps its committed entry, in build order.
  const committed = new Map(JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'manifest.json'), 'utf8')).map((entry) => [entry.id, entry]))
  const rebuilt = new Map(manifest.map((entry) => [entry.id, entry]))
  const merged = datasets.map((ds) => rebuilt.get(ds.manifest.id) ?? committed.get(ds.manifest.id)).filter(Boolean)
  manifest.splice(0, manifest.length, ...merged)
}
fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log(`\nwrote manifest with ${manifest.length} local dataset(s) -> public/data/local/manifest.json`)

// Data files of datasets that are no longer built (merged or retired) would
// otherwise linger and be served; remove them.
const built = new Set(manifest.map((entry) => `${entry.id}.json`))
for (const file of fs.readdirSync(OUT_DIR)) {
  if (file.endsWith('.json') && file !== 'manifest.json' && !built.has(file)) {
    fs.rmSync(path.join(OUT_DIR, file))
    console.log(`removed stale ${file}`)
  }
}
