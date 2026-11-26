/**
 * Validate every dataset the app ships, and spot-check the live upstream
 * catalogs it parses at runtime. Exits non-zero on any failure.
 *
 * Curated (public/data/local/*.json + manifest.json):
 *   - manifest entries are complete; years sorted and unique; unit and a
 *     well-formed measure present for every metric; unit agrees with measure;
 *     latestObservation matches the data
 *   - every location is exactly a geojson district (25) / province (9) name,
 *     never a totals row; the dataset covers all 25 / 9; per-year gaps only
 *     where a documented reason exists (KNOWN_GAPS)
 *   - every value is a finite number in a plausible range for its measure;
 *     declared sourceDecimals match the values
 * Geo: district/province geojson have exactly 25 / 9 unique named features.
 * NADA: catalog snapshot ids unique, years valid.
 * Map decisions (warning only, never fails): mappable dataset×metric pairs
 *   with no reviewed decision in src/data/map-decisions.json, or a stale /
 *   rejected one (scripts/review-datasets.mjs --offline). They fall back to
 *   the rule table until reviewed.
 * Data quality (src/data/data-quality.json; scripts/audit-data-quality.mjs
 *   --json, offline): the suspect-value detector over every series. New
 *   unreviewed candidates and stale entries warn; a malformed register entry
 *   fails.
 * Source inventory (scripts/build-source-inventory.mjs --check): every
 *   catalogue dataset is in exactly one source's pulled list, every
 *   data-quality purge / withhold is in the inventory, and the committed files
 *   match their inputs. Fails, except when only a pipeline snapshot refresh
 *   (nuuuwan, LDFLK, CBSL) made it stale, which warns: the unattended pipeline
 *   cannot rebuild it.
 * Upstream (skipped with --offline): the LDFLK district/province tables
 *   (latest year each) and nuuuwan all.json parse, and their region labels
 *   resolve with the app's own rules (src/lib/regions.ts and
 *   src/lib/measure.ts, loaded via Node type stripping when available).
 *
 * Usage:
 *   node scripts/validate-datasets.mjs            # curated + upstream spot-check
 *   node scripts/validate-datasets.mjs --offline  # curated only
 *   LANKA_MAPPER_FETCH_CACHE=dir  reuse downloaded upstream files between runs
 *   GITHUB_TOKEN / GH_TOKEN       authenticate the GitHub tree request
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DISTRICT_PROVINCE } from './pipeline/lib/population.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = new Set(process.argv.slice(2))
const OFFLINE = args.has('--offline')
const CACHE_DIR = process.env.LANKA_MAPPER_FETCH_CACHE || ''

const errors = []
const warnings = []
const fail = (scope, msg) => errors.push(`${scope}: ${msg}`)
const warn = (scope, msg) => warnings.push(`${scope}: ${msg}`)
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))

// ---------------------------------------------------------------------------
// Shared rules from the app (when this Node can load TypeScript)
// ---------------------------------------------------------------------------

async function loadAppModule(rel) {
  try {
    return await import(pathToFileURL(path.join(ROOT, rel)).href)
  } catch (e) {
    return null
  }
}
const regions = await loadAppModule('src/lib/regions.ts')
const measureLib = await loadAppModule('src/lib/measure.ts')
if (!regions || !measureLib) {
  warn('setup', `this Node (${process.version}) cannot load src/lib/*.ts; upstream region checks fall back to exact geojson names (use Node >= 22.18)`)
}

// ---------------------------------------------------------------------------
// Geo
// ---------------------------------------------------------------------------

function geoNames(file, expected) {
  const scope = `geo/${file}`
  const geo = readJson(`public/data/${file}`)
  const names = geo.features.map((f) => f.properties?.name)
  if (names.length !== expected) fail(scope, `expected ${expected} features, found ${names.length}`)
  if (new Set(names).size !== names.length) fail(scope, 'duplicate feature names')
  geo.features.forEach((f) => {
    if (!['Polygon', 'MultiPolygon'].includes(f.geometry?.type)) fail(scope, `${f.properties?.name}: geometry ${f.geometry?.type}`)
    const flat = JSON.stringify(f.geometry?.coordinates ?? [])
    if (/null|NaN/.test(flat)) fail(scope, `${f.properties?.name}: non-numeric coordinates`)
  })
  return names
}
const DISTRICTS = geoNames('sri-lanka-districts.geojson', 25)
const PROVINCES = geoNames('sri-lanka-provinces.geojson', 9)
// Overlay layers: every feature drawable; LG areas carry a real parent district/province.
for (const file of ['sri-lanka-cities.geojson', 'sri-lanka-basins.geojson', 'sri-lanka-rivers.geojson', 'sri-lanka-grid.geojson', 'sri-lanka-power-plants.geojson']) {
  const scope = `geo/${file}`
  const geo = readJson(`public/data/${file}`)
  const empty = geo.features.filter((f) => !f.geometry || !Array.isArray(f.geometry.coordinates) || f.geometry.coordinates.length === 0)
  if (empty.length) fail(scope, `${empty.length} feature(s) without geometry`)
  if (file === 'sri-lanka-cities.geojson') {
    for (const f of geo.features) {
      const { name, district, province } = f.properties ?? {}
      if (!DISTRICTS.includes(district)) fail(scope, `${name}: district ${JSON.stringify(district)}`)
      if (!PROVINCES.includes(province)) fail(scope, `${name}: province ${JSON.stringify(province)}`)
      if (regions && regions.DISTRICT_TO_PROVINCE[district] && regions.DISTRICT_TO_PROVINCE[district] !== province) {
        fail(scope, `${name}: ${district} is in ${regions.DISTRICT_TO_PROVINCE[district]}, not ${province}`)
      }
    }
  }
}

if (regions) {
  const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
  if (!same(regions.DISTRICTS, DISTRICTS)) fail('geo', 'src/lib/regions.ts DISTRICTS differ from the district geojson names')
  if (!same(regions.PROVINCES, PROVINCES)) fail('geo', 'src/lib/regions.ts PROVINCES differ from the province geojson names')
  const provincesOfDistricts = new Set(Object.values(regions.DISTRICT_TO_PROVINCE))
  if (!same([...provincesOfDistricts], PROVINCES)) fail('geo', 'DISTRICT_TO_PROVINCE does not cover exactly the 9 provinces')
}

// ---------------------------------------------------------------------------
// Measures
// ---------------------------------------------------------------------------

const KINDS = new Set(['count', 'currency', 'quantity', 'percent', 'rate', 'index'])
const SCALES = new Set([1, 1e3, 1e6, 1e9])
const ROLLUPS = new Set(['sum', 'mean', 'last'])

function legacyUnit(m) {
  if (m.kind === 'percent') return '%'
  if (m.kind === 'index') return 'index'
  const parts = []
  if (m.currency) parts.push(m.currency === 'Rs' ? 'Rs.' : 'US$')
  const scale = { 1: '', 1000: "'000", 1000000: 'Mn', 1000000000: 'Bn' }[m.scale]
  if (scale) parts.push(scale)
  let label = parts.join(' ')
  if (m.unit) label = m.unit.startsWith('/') ? `${label}${m.unit}` : [label, m.unit].filter(Boolean).join(' ')
  return label.trim()
}

function inferDecimals(values) {
  let max = 0
  for (const v of values) {
    const s = String(Number(v.toPrecision(12)))
    max = Math.max(max, (s.split('.')[1] ?? '').length)
  }
  return Math.min(max, 4)
}

function checkMeasure(scope, m) {
  if (!m || typeof m !== 'object') return fail(scope, 'measure missing')
  if (!KINDS.has(m.kind)) fail(scope, `measure.kind ${JSON.stringify(m.kind)}`)
  if (typeof m.unit !== 'string') fail(scope, 'measure.unit must be a string')
  if (!SCALES.has(m.scale)) fail(scope, `measure.scale ${m.scale}`)
  if (typeof m.additive !== 'boolean') fail(scope, 'measure.additive must be boolean')
  if (['percent', 'rate', 'index'].includes(m.kind) && m.additive) fail(scope, `${m.kind} measure marked additive`)
  if (m.currency !== undefined && (m.kind !== 'currency' || !['Rs', 'US$'].includes(m.currency))) fail(scope, `measure.currency ${m.currency} on ${m.kind}`)
  if (m.sourceDecimals !== undefined && !(Number.isInteger(m.sourceDecimals) && m.sourceDecimals >= 0 && m.sourceDecimals <= 4)) fail(scope, `measure.sourceDecimals ${m.sourceDecimals}`)
  if (m.annualRollup !== undefined && !ROLLUPS.has(m.annualRollup)) fail(scope, `measure.annualRollup ${m.annualRollup}`)
  if (!m.additive && m.annualRollup === 'sum') fail(scope, 'non-additive measure rolls up by sum')
  if (m.kind === 'percent' && m.unit !== '%') fail(scope, 'percent measure unit must be %')
}

// ---------------------------------------------------------------------------
// Curated datasets
// ---------------------------------------------------------------------------

/**
 * Per-year coverage gaps that are facts about the source, not parsing bugs.
 * `missing(year)` names exactly which regions have no value that year; a
 * region missing beyond that, or present where a gap is expected, fails.
 */
const NORTH_EAST_NOT_ENUMERATED_2001 = ['Jaffna', 'Mannar', 'Vavuniya', 'Mullaitivu', 'Kilinochchi', 'Batticaloa', 'Trincomalee']
const LFS_NORTHERN_FROM_2011 = ['Jaffna', 'Mannar', 'Vavuniya', 'Mullaitivu', 'Kilinochchi']
const KNOWN_GAPS = {
  'population-by-district-census': {
    reason: 'districts appear from their first census as districts (Ampara, Polonnaruwa, Moneragala 1963; Gampaha, Mullaitivu 1981; '
      + 'Kilinochchi 2012, inside Jaffna in 1981), and the 2001 census was not taken in seven Northern/Eastern districts',
    missing: (year) => {
      if (year === 2001) return NORTH_EAST_NOT_ENUMERATED_2001
      const firstCensus = { Ampara: 1963, Polonnaruwa: 1963, Moneragala: 1963, Gampaha: 1981, Mullaitivu: 1981, Kilinochchi: 2012 }
      return Object.entries(firstCensus).filter(([, first]) => year < first).map(([district]) => district)
    },
  },
  'unemployment-by-district': { reason: 'the Labour Force Survey covered Northern Province districts from 2011', missing: (y) => (y < 2011 ? LFS_NORTHERN_FROM_2011 : []) },
  'labour-force-participation-by-district': { reason: 'the Labour Force Survey covered Northern Province districts from 2011', missing: (y) => (y < 2011 ? LFS_NORTHERN_FROM_2011 : []) },
  'province-gdp-by-sector': { reason: "Southern 2006 withheld: data.gov.lk repeats Central's 2006 row for it", missing: (y) => (y === 2006 ? ['Southern Province'] : []) },
}

/**
 * Published national totals a dataset's regions must sum to, per year, with
 * the tolerance its rounding allows (1981: 24 districts rounded to 100).
 */
const PUBLISHED_TOTALS = {
  'population-by-district-census': {
    1981: { total: 14846274, tolerance: 24 * 50, source: 'Census 1981 total (Census 2024 Final Report, Table 3.3)' },
    2001: { total: 16929689, tolerance: 0, source: 'Census 2001, 18 enumerated districts (district table total)' },
    2012: { total: 20359439, tolerance: 0, source: 'Census 2012 final count (Census 2024 Final Report, Table 3.3)' },
    2024: { total: 21781800, tolerance: 0, source: 'Census 2024 (Final Report, Table 3.3)' },
  },
}

/** Metrics allowed to go negative (changes) and their plausible percent range. */
const SIGNED_METRIC = /\bchange\b|\bgrowth\b|\bnet\b/i

function checkLocalDatasets() {
  const manifest = readJson('public/data/local/manifest.json')
  const loaded = new Map()
  if (!Array.isArray(manifest) || manifest.length === 0) return fail('manifest', 'empty or not an array')
  const ids = manifest.map((e) => e.id)
  if (new Set(ids).size !== ids.length) fail('manifest', 'duplicate ids')
  const files = fs.readdirSync(path.join(ROOT, 'public/data/local')).filter((f) => f.endsWith('.json') && f !== 'manifest.json')
  files.filter((f) => !ids.includes(f.replace(/\.json$/, ''))).forEach((f) => fail('manifest', `orphan data file ${f}`))

  for (const entry of manifest) {
    const scope = `local/${entry.id}`
    for (const field of ['id', 'name', 'description', 'level', 'path', 'unit', 'citation', 'citationUrl', 'defaultMetric', 'latestObservation', 'fetchedAt']) {
      if (typeof entry[field] !== 'string' || (field !== 'unit' && !entry[field])) fail(scope, `manifest.${field} missing`)
    }
    if (entry.source !== 'local') fail(scope, `source ${entry.source}`)
    if (entry.path !== `local:${entry.id}`) fail(scope, `path ${entry.path}`)
    if (!['district', 'province'].includes(entry.level)) fail(scope, `level ${entry.level}`)
    if (Number.isNaN(Date.parse(entry.fetchedAt))) fail(scope, 'fetchedAt is not an ISO timestamp')
    if (!Array.isArray(entry.metrics) || entry.metrics.length === 0) fail(scope, 'metrics missing')
    if (!entry.metrics?.includes(entry.defaultMetric)) fail(scope, 'defaultMetric not in metrics')
    const years = entry.years ?? []
    if (!years.every((y) => Number.isInteger(y))) fail(scope, 'years must be integers')
    if (years.some((y, i) => i > 0 && y <= years[i - 1])) fail(scope, `years not strictly ascending: ${years.join(',')}`)
    if (entry.hasTime !== years.length > 1) fail(scope, 'hasTime disagrees with years')

    checkMeasure(`${scope}.measure`, entry.measure)
    if (entry.measure && entry.unit !== legacyUnit(entry.measure)) fail(scope, `unit ${JSON.stringify(entry.unit)} disagrees with measure (${JSON.stringify(legacyUnit(entry.measure))})`)
    for (const [metric, spec] of Object.entries(entry.metricMeasures ?? {})) {
      if (!entry.metrics.includes(metric)) fail(scope, `metricMeasures.${metric} is not a metric`)
      checkMeasure(`${scope}.metricMeasures.${metric}`, spec)
      if (entry.metricUnits?.[metric] !== legacyUnit(spec)) fail(scope, `metricUnits.${metric} disagrees with its measure`)
    }
    const measureFor = (metric) => entry.metricMeasures?.[metric] ?? entry.measure

    const file = `public/data/local/${entry.id}.json`
    if (!fs.existsSync(path.join(ROOT, file))) { fail(scope, `missing ${file}`); continue }
    const data = readJson(file)
    if (data.level !== entry.level) fail(scope, `data level ${data.level} ≠ manifest ${entry.level}`)
    if (JSON.stringify(data.metrics) !== JSON.stringify(entry.metrics)) fail(scope, 'data metrics ≠ manifest metrics')

    const canonical = entry.level === 'district' ? DISTRICTS : PROVINCES
    const locations = Object.keys(data.valuesByLocation ?? {})
    locations.filter((l) => !canonical.includes(l)).forEach((l) => fail(scope, `location ${JSON.stringify(l)} is not a geojson ${entry.level}`))
    if (regions) locations.filter((l) => regions.isTotalLabel(l)).forEach((l) => fail(scope, `totals row ${JSON.stringify(l)}`))
    const missing = canonical.filter((name) => !locations.includes(name))
    if (missing.length) fail(scope, `coverage ${canonical.length - missing.length}/${canonical.length}: missing ${missing.join(', ')}`)

    const dataYears = new Set()
    const valuesByMetric = new Map(entry.metrics.map((m) => [m, []]))
    for (const [loc, byYear] of Object.entries(data.valuesByLocation ?? {})) {
      for (const [yearKey, cell] of Object.entries(byYear)) {
        if (!/^\d{4}$/.test(yearKey)) { fail(scope, `${loc}: year key ${JSON.stringify(yearKey)}`); continue }
        dataYears.add(Number(yearKey))
        for (const [metric, value] of Object.entries(cell)) {
          if (!valuesByMetric.has(metric)) { fail(scope, `${loc}/${yearKey}: unknown metric ${metric}`); continue }
          if (typeof value !== 'number' || !Number.isFinite(value)) { fail(scope, `${loc}/${yearKey}/${metric}: ${JSON.stringify(value)} is not a finite number`); continue }
          valuesByMetric.get(metric).push(value)
          const m = measureFor(metric)
          const signed = SIGNED_METRIC.test(metric)
          if (!signed && value < 0) fail(scope, `${loc}/${yearKey}/${metric}: negative ${value}`)
          if (m?.kind === 'percent' && !signed && value > 100) fail(scope, `${loc}/${yearKey}/${metric}: ${value}% > 100`)
          if (m?.kind === 'count' && !Number.isInteger(value)) fail(scope, `${loc}/${yearKey}/${metric}: count ${value} is not an integer`)
        }
      }
    }
    const sortedDataYears = [...dataYears].sort((a, b) => a - b)
    if (JSON.stringify(sortedDataYears) !== JSON.stringify(years)) fail(scope, `manifest years ${years.join(',')} ≠ data years ${sortedDataYears.join(',')}`)
    if (entry.latestObservation !== String(years[years.length - 1])) fail(scope, `latestObservation ${entry.latestObservation} ≠ latest year ${years[years.length - 1]}`)

    for (const [metric, values] of valuesByMetric) {
      if (values.length === 0) { fail(scope, `metric ${metric} has no values`); continue }
      const declared = measureFor(metric)?.sourceDecimals
      const inferred = measureLib ? measureLib.inferSourceDecimals(values) : inferDecimals(values)
      if (declared !== undefined && declared !== inferred) fail(scope, `${metric}: sourceDecimals ${declared} but values publish ${inferred}`)
    }

    // A multi-metric row identical to another region's in the same year is a
    // copy-paste in the source (data.gov.lk gdp.csv 2006), not data. Only
    // rows with enough digits to make a coincidence implausible count:
    // two districts can both publish poverty rates of 2.9 / 2.3 / 0.4.
    const significantDigits = (v) => String(Math.abs(v)).replace('.', '').replace(/^0+/, '').length
    if (entry.metrics.length >= 3) {
      for (const year of years) {
        const seen = new Map()
        for (const loc of locations) {
          const cell = data.valuesByLocation[loc]?.[year]
          if (!cell || Object.keys(cell).length < 3) continue
          if (!Object.values(cell).some((v) => significantDigits(v) >= 4)) continue
          const key = JSON.stringify(entry.metrics.map((m) => cell[m]))
          if (seen.has(key)) fail(scope, `${year}: ${loc} repeats ${seen.get(key)} in every metric`)
          else seen.set(key, loc)
        }
      }
    }

    // Per-year coverage of the default metric: exactly the documented gaps.
    const gaps = KNOWN_GAPS[entry.id]
    for (const year of years) {
      const absent = canonical.filter((l) => typeof data.valuesByLocation[l]?.[year]?.[entry.defaultMetric] !== 'number')
      const expected = gaps ? gaps.missing(year) : []
      const unexpected = absent.filter((l) => !expected.includes(l))
      const filled = expected.filter((l) => !absent.includes(l))
      if (unexpected.length) fail(scope, `${year}: ${entry.defaultMetric} missing for ${unexpected.join(', ')}`)
      if (filled.length) fail(scope, `${year}: ${filled.join(', ')} should have no value (${gaps.reason})`)
    }

    for (const [year, { total, tolerance, source }] of Object.entries(PUBLISHED_TOTALS[entry.id] ?? {})) {
      const sum = locations.reduce((acc, l) => acc + (data.valuesByLocation[l]?.[year]?.[entry.defaultMetric] ?? 0), 0)
      if (Math.abs(sum - total) > tolerance) fail(scope, `${year}: regions sum to ${sum}, ${source} is ${total}`)
    }
    loaded.set(entry.id, { entry, data })
  }
  checkAcrossDatasets(loaded)
  return manifest.length
}

/**
 * Quantities a curated dataset family may publish only once. A second
 * dataset with the same quantity tag, level and default-metric measure is a
 * parallel series that will disagree with the first (as Census 2012
 * preliminary vs final did). Change/derived datasets are exempt; they are
 * checked against their base below.
 *
 * Not a generic "same measure + same year must agree" rule: a shared measure
 * is not a shared quantity (labour-force Participants and population are
 * both persons by district in 2012).
 */
const QUANTITY_TAGS = ['population', 'literacy', 'unemployment', 'poverty', 'gdp', 'crime', 'expenditure', 'accidents']

/** Datasets derived from another curated dataset, and how each cell follows from it. */
const DERIVED = [
  {
    id: 'population-change-by-district-2012-2024',
    base: 'population-by-district-census',
    cells: (base, district) => {
      const p2012 = base[district]?.[2012]?.Value
      const p2024 = base[district]?.[2024]?.Value
      if (typeof p2012 !== 'number' || typeof p2024 !== 'number') return null
      return { year: 2024, expected: { Change: p2024 - p2012, 'Change %': Math.round(((p2024 - p2012) / p2012) * 10000) / 100 } }
    },
  },
]

function checkAcrossDatasets(loaded) {
  const signature = (m) => (m ? [m.kind, m.currency ?? '', m.scale, m.unit].join('|') : '')
  const byQuantity = new Map()
  for (const { entry } of loaded.values()) {
    if (entry.tags?.includes('change')) continue
    for (const tag of QUANTITY_TAGS.filter((t) => entry.tags?.includes(t))) {
      const key = [tag, entry.level, signature(entry.metricMeasures?.[entry.defaultMetric] ?? entry.measure)].join('::')
      const list = byQuantity.get(key) ?? []
      list.push(entry.id)
      byQuantity.set(key, list)
    }
  }
  for (const [key, ids] of byQuantity) {
    if (ids.length > 1) fail('manifest', `${ids.join(' and ')} publish the same quantity (${key.split('::')[0]}, ${key.split('::')[1]}); keep one canonical dataset`)
  }

  for (const rule of DERIVED) {
    const derived = loaded.get(rule.id)
    const base = loaded.get(rule.base)
    if (!derived || !base) { fail(`local/${rule.id}`, `derived dataset or its base ${rule.base} is missing`); continue }
    for (const [district, byYear] of Object.entries(derived.data.valuesByLocation)) {
      const cells = rule.cells(base.data.valuesByLocation, district)
      if (!cells) { fail(`local/${rule.id}`, `${district}: base ${rule.base} has no value to derive from`); continue }
      for (const [metric, expected] of Object.entries(cells.expected)) {
        const actual = byYear[cells.year]?.[metric]
        if (actual !== expected) fail(`local/${rule.id}`, `${district} ${metric} is ${actual}, but ${rule.base} gives ${expected}`)
      }
    }
  }
}

// ---------------------------------------------------------------------------
// NADA catalog snapshot
// ---------------------------------------------------------------------------

function checkNada() {
  const scope = 'nada-catalog'
  const nada = readJson('public/data/nada-catalog.json')
  const studies = nada.studies ?? []
  if (studies.length !== nada.total) fail(scope, `total ${nada.total} ≠ ${studies.length} studies`)
  if (new Set(studies.map((s) => s.id)).size !== studies.length) fail(scope, 'duplicate study ids')
  const thisYear = new Date().getFullYear()
  for (const s of studies) {
    for (const key of ['year_start', 'year_end']) {
      const v = s[key]
      if (v === null) continue
      const y = Number(v)
      if (!Number.isInteger(y) || y < 1800 || y > thisYear + 1) fail(scope, `study ${s.id} ${key} ${JSON.stringify(v)}`)
    }
    if (s.year_start !== null && s.year_end !== null && Number(s.year_start) > Number(s.year_end)) fail(scope, `study ${s.id} year_start > year_end`)
    if (!s.title) fail(scope, `study ${s.id} has no title`)
  }
  return studies.length
}

// ---------------------------------------------------------------------------
// Upstream spot-checks
// ---------------------------------------------------------------------------

async function getJson(url, headers = {}) {
  const key = CACHE_DIR ? path.join(CACHE_DIR, crypto.createHash('sha1').update(url).digest('hex')) : ''
  if (key && fs.existsSync(key)) return JSON.parse(fs.readFileSync(key, 'utf8'))
  const res = await fetch(url, { headers: { 'User-Agent': 'lanka-mapper-validate/1.0', ...headers } })
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} for ${url}`), { status: res.status })
  const text = await res.text()
  if (key) { fs.mkdirSync(CACHE_DIR, { recursive: true }); fs.writeFileSync(key, text) }
  return JSON.parse(text)
}

const exactRegion = (label, level) => {
  const t = String(label).trim()
  return (level === 'district' ? DISTRICTS : PROVINCES).find((n) => n.toLowerCase() === t.toLowerCase()) ?? null
}
const resolveRegion = (label, level) => regions
  ? (level === 'district' ? regions.resolveDistrict(label) : regions.resolveProvince(label))
  : exactRegion(label, level)
const isTotal = (label) => regions ? regions.isTotalLabel(label) : /^(total|sri lanka|all island|all regions?)$/i.test(String(label).trim())
const parseCell = (v) => measureLib ? measureLib.parseNumericCell(v) : (typeof v === 'number' && Number.isFinite(v) ? v : null)

async function checkLdflk() {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  const tree = await getJson('https://api.github.com/repos/LDFLK/datasets/git/trees/main?recursive=1', token ? { Authorization: `Bearer ${token}` } : {})
  const latest = new Map()
  for (const { path: p } of tree.tree ?? []) {
    const m = p.match(/^data\/statistics\/(\d{4})\/(.+)\/data\.json$/)
    if (!m || !/district|province/i.test(m[2])) continue
    const key = m[2].toLowerCase()
    if (!latest.has(key) || latest.get(key).year < Number(m[1])) latest.set(key, { year: Number(m[1]), path: m[2] })
  }
  if (latest.size === 0) fail('upstream/ldflk', 'no district/province datasets found in the tree')
  let checked = 0
  // Sequential and bounded: one file per dataset (its latest year).
  for (const { year, path: p } of latest.values()) {
    const scope = `upstream/ldflk/${year}/${p}`
    const level = /district/i.test(p) ? 'district' : 'province'
    let table
    try {
      table = await getJson(`https://raw.githubusercontent.com/LDFLK/datasets/main/data/statistics/${year}/${encodeURI(p)}/data.json`)
    } catch (e) { warn(scope, e.message); continue }
    checked++
    if (!Array.isArray(table.columns) || !Array.isArray(table.rows)) { fail(scope, 'not a {columns, rows} table'); continue }
    const col = table.columns.findIndex((c) => String(c).toLowerCase().includes(level))
    if (col === -1) { warn(scope, `no ${level} column; the app treats it as national`); continue }
    const unresolved = table.rows.map((r) => r[col]).filter((l) => typeof l === 'string' && l.trim() && !isTotal(l) && !resolveRegion(l, level))
    // A province column of SLTDA resort regions is expected to fall back to
    // national. Without the app's alias rules (old Node) a miss is only a hint.
    if (unresolved.length > 0 && unresolved.length < table.rows.length / 2) {
      (regions ? fail : warn)(scope, `region labels the app cannot place: ${JSON.stringify(unresolved)}`)
    }
    const numericCells = table.rows.flatMap((r) => r.filter((_, i) => i !== col))
    const unparsed = numericCells.filter((v) => v !== null && v !== '' && parseCell(v) === null)
    if (unparsed.length) fail(scope, `cells the app cannot parse as numbers: ${JSON.stringify(unparsed.slice(0, 5))}`)
  }
  return checked
}

async function checkNuuuwan() {
  const scope = 'upstream/nuuuwan'
  const all = await getJson('https://raw.githubusercontent.com/nuuuwan/lanka_data_timeseries/data/all.json')
  if (!Array.isArray(all) || all.length === 0) { fail(scope, 'all.json is not a non-empty array'); return 0 }
  let badKeys = 0
  let badValues = 0
  let geographic = 0
  let placeholderRuns = 0
  for (const s of all) {
    for (const [k, v] of Object.entries(s.cleaned_data ?? {})) {
      if (!/^\d{4}(?:-\d{2})?$/.test(k)) badKeys++
      if (typeof v !== 'number' || !Number.isFinite(v)) badValues++
    }
    if (measureLib) {
      const m = measureLib.resolveMeasure(s.scale, s.sub_category ?? '', Object.values(s.cleaned_data ?? {}), { category: s.category })
      if (!KINDS.has(m.kind) || !SCALES.has(m.scale)) fail(scope, `unresolvable measure for ${s.sub_category}`)
      // Shape only (siblings/step tests aside): opens with zeros, none after the data starts.
      const ordered = Object.entries(s.cleaned_data ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v)
      if (ordered[0] === 0 && !measureLib.hasMeaningfulZero(ordered)) placeholderRuns++
      const { kept, dropped } = measureLib.dropLeadingZeroRun(Object.entries(s.cleaned_data ?? {}))
      if (dropped.length && (kept.length === 0 || kept[0][1] === 0)) fail(scope, `placeholder-zero rule left ${s.sub_category} starting at zero`)
    }
    if (regions && /[-\s](?:[A-Z]{4,}|North[- ](?:Western|Central)|Western|Central|Southern|Northern|Eastern|Uva|Sabaragamuwa)$/.test(s.sub_category ?? '')) geographic++
  }
  if (badKeys) fail(scope, `${badKeys} period keys are neither YYYY nor YYYY-MM`)
  if (badValues) fail(scope, `${badValues} values are not finite numbers`)
  if (regions && geographic < 100) warn(scope, `only ${geographic} region-suffixed series; upstream layout may have changed`)
  // ~120 series zero-fill the years before they start (CBSL education, provincial
  // councils before 2007, ...). A jump means upstream changed how it fills gaps.
  if (measureLib && placeholderRuns > 250) warn(scope, `${placeholderRuns} series start with a zero-filled run (about 120 expected); check upstream gap filling`)
  return all.length
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Denominators (src/data/denominators.json, used by src/lib/normalize.ts)
// ---------------------------------------------------------------------------

async function checkDenominators() {
  const scope = 'denominators'
  const rel = 'src/data/denominators.json'
  if (!fs.existsSync(path.join(ROOT, rel))) return fail(scope, `${rel} missing; run npm run build-denominators`)
  const data = readJson(rel)
  const geo = (f) => readJson(`public/data/sri-lanka-${f}.geojson`).features.map((x) => x.properties.name)
  for (const [level, names] of [['district', geo('districts')], ['province', geo('provinces')]]) {
    const expected = level === 'district' ? 25 : 9
    if (names.length !== expected) fail(scope, `${level} geojson has ${names.length} names`)
    for (const n of names) {
      const a = data.area?.[level]?.[n]
      if (!a || !(a.km2 > 0)) fail(scope, `no land area for ${level} ${n}`)
      else if (a.basis === 'geodesic' && Math.abs(a.deviationPct) > 1) fail(scope, `${level} ${n}: geodesic area ${a.deviationPct}% from official but stored as geodesic`)
      const years = Object.entries(data.population?.[level]?.[n] ?? {})
      if (years.length === 0) fail(scope, `no population for ${level} ${n}`)
      for (const [y, p] of years) checkPopulationEntry(scope, data, level, n, Number(y), p)
    }
    const extra = Object.keys(data.area?.[level] ?? {}).filter((n) => !names.includes(n))
    if (extra.length) fail(scope, `${level} names not in geojson: ${extra.join(', ')}`)
  }
  checkPopulationConsistency(scope, data)
  await checkHouseholds(scope, data)
  // In sync with its inputs (geojson, census file, snapshots, official table). When only the
  // population inputs moved on (a pipeline refreshed a snapshot), warn: the committed file is
  // still consistent with the inputs it records, and the pipeline cannot rebuild it.
  try {
    const builder = await import(pathToFileURL(path.join(ROOT, 'scripts/build-denominators.mjs')).href)
    const built = await builder.buildDenominators()
    if (builder.serialize(built) !== fs.readFileSync(path.join(ROOT, rel), 'utf8')) {
      const before = data.provenance?.population?.inputs ?? {}
      const moved = Object.keys(built.provenance.population.inputs).filter((k) => before[k] !== built.provenance.population.inputs[k])
      if (moved.length) warn(scope, `population inputs changed since ${rel} was built (${moved.join(', ')}); run npm run build-denominators`)
      else fail(scope, `${rel} is out of date with its inputs; run npm run build-denominators`)
    }
  } catch (e) {
    warn(scope, `could not rebuild to check sync: ${e.message}`)
  }
}

const POPULATION_BASES = ['census', 'estimate', 'estimate-adjusted', 'share-interpolated']

/** One stored population figure: a known basis, a source for estimates, a bracket around its year, census years equal to the census file. */
function checkPopulationEntry(scope, data, level, region, year, p) {
  const tag = `${level} ${region} ${year}`
  if (!(p.value > 0) || !POPULATION_BASES.includes(p.basis)) return fail(scope, `${tag}: bad population ${JSON.stringify(p)}`)
  if (p.basis.startsWith('estimate') && !data.provenance?.population?.sources?.[p.source]) fail(scope, `${tag}: estimate without a known source (${p.source})`)
  if (p.basis === 'estimate-adjusted' || p.basis === 'share-interpolated') {
    const [c0, c1] = p.bracket ?? []
    if (!(c0 < year && year < c1)) return fail(scope, `${tag}: ${p.basis} needs a bracket around its year (${JSON.stringify(p.bracket)})`)
    const series = data.population[level][region]
    if (p.basis === 'share-interpolated' && (series[c0]?.basis !== 'census' || series[c1]?.basis !== 'census')) fail(scope, `${tag}: share bracket ${c0}–${c1} is not two census years of ${region}`)
  }
  if (level === 'district' && p.basis === 'census') {
    const count = readJson('public/data/local/population-by-district-census.json').valuesByLocation[region]?.[year]?.Value
    if (count !== p.value) fail(scope, `${tag}: census figure ${p.value} differs from the census file (${count})`)
  }
}

const HOUSEHOLD_BASES = ['census', 'ratio-interpolated', 'ratio-carried']
/** Persons per household outside this range is a transcription slip, not a district. */
const HOUSEHOLD_SIZE_RANGE = [2.5, 6.5]

/**
 * Household figures: every region of the level has some; each a known basis with a bracket of
 * census years around (or, carried, at) its year; census years equal the transcribed census
 * table; districts add up to their province; average household size plausible.
 */
async function checkHouseholds(scope, data) {
  const { CENSUS_HOUSEHOLDS } = await import(pathToFileURL(path.join(ROOT, 'scripts/build-denominators.mjs')).href)
  for (const level of ['district', 'province']) {
    for (const region of Object.keys(data.area?.[level] ?? {})) {
      const series = data.households?.[level]?.[region] ?? {}
      if (Object.keys(series).length === 0) {
        fail(scope, `no households for ${level} ${region}`)
        continue
      }
      for (const [y, h] of Object.entries(series)) {
        const tag = `households ${level} ${region} ${y}`
        const year = Number(y)
        if (!(h.value > 0) || !HOUSEHOLD_BASES.includes(h.basis)) {
          fail(scope, `${tag}: bad entry ${JSON.stringify(h)}`)
          continue
        }
        const [c0, c1] = h.bracket ?? []
        if (h.basis === 'ratio-interpolated' && !(c0 < year && year < c1)) fail(scope, `${tag}: needs a bracket of censuses around its year (${JSON.stringify(h.bracket)})`)
        if (h.basis === 'ratio-carried' && !(c0 === c1 && c0 < year)) fail(scope, `${tag}: needs the census it is carried from (${JSON.stringify(h.bracket)})`)
        if (level === 'district' && h.basis === 'census' && CENSUS_HOUSEHOLDS[y]?.[region] !== h.value) fail(scope, `${tag}: census figure ${h.value} differs from CENSUS_HOUSEHOLDS (${CENSUS_HOUSEHOLDS[y]?.[region]})`)
        const persons = data.population?.[level]?.[region]?.[y]?.value
        const size = persons / h.value
        if (!(size >= HOUSEHOLD_SIZE_RANGE[0] && size <= HOUSEHOLD_SIZE_RANGE[1])) fail(scope, `${tag}: ${size.toFixed(2)} persons per household is outside ${HOUSEHOLD_SIZE_RANGE.join('–')}`)
      }
    }
  }
  const byProvince = {}
  for (const [d, p] of Object.entries(DISTRICT_PROVINCE)) (byProvince[p] ??= []).push(d)
  for (const [p, members] of Object.entries(byProvince)) {
    for (const [y, entry] of Object.entries(data.households?.province?.[p] ?? {})) {
      const parts = members.map((d) => data.households.district[d]?.[y]?.value)
      if (parts.some((v) => v === undefined)) continue
      const sum = parts.reduce((a, b) => a + b, 0)
      if (sum !== entry.value) fail(scope, `households ${p} ${y}: districts sum to ${sum}, province figure is ${entry.value}`)
    }
  }
}

/** Districts add up to their province in every year all of them have a figure; no district figure before its first census. */
function checkPopulationConsistency(scope, data) {
  const district = data.population?.district ?? {}
  const province = data.population?.province ?? {}
  const census = readJson('public/data/local/population-by-district-census.json').valuesByLocation
  for (const [d, series] of Object.entries(district)) {
    const own = Object.keys(census[d] ?? {}).map(Number).filter((y) => series[y]?.basis === 'census')
    const first = Math.min(...own)
    const early = Object.keys(series).map(Number).filter((y) => y < first)
    if (early.length) fail(scope, `district ${d}: figures before its first census on today's boundaries (${first}): ${early.slice(0, 3).join(', ')}`)
  }
  const byProvince = {}
  for (const [d, p] of Object.entries(DISTRICT_PROVINCE)) (byProvince[p] ??= []).push(d)
  for (const [p, members] of Object.entries(byProvince)) {
    if (!province[p]) {
      fail(scope, `no population for province ${p}`)
      continue
    }
    for (const [y, entry] of Object.entries(province[p])) {
      const parts = members.map((d) => district[d]?.[y]?.value)
      if (parts.some((v) => v === undefined)) continue
      const sum = parts.reduce((a, b) => a + b, 0)
      if (Math.abs(sum - entry.value) > members.length) fail(scope, `${p} ${y}: districts sum to ${sum}, province figure is ${entry.value}`)
    }
  }
}

// ---------------------------------------------------------------------------
// Map decisions (src/data/map-decisions.json): pending reviews warn, never fail
// ---------------------------------------------------------------------------

function checkMapDecisions() {
  const scope = 'map-decisions'
  let report
  try {
    const out = execFileSync(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts/review-datasets.mjs'), '--json', '--offline'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    report = JSON.parse(out)
  } catch (e) {
    warn(scope, `could not run the review queue: ${String(e.message).split('\n')[0]}`)
    return 'map decisions (not checked)'
  }
  if (report.pending.length) {
    const ids = report.pending.map((p) => `${p.key} [${p.status}]`)
    warn(scope, `${report.pending.length} dataset×metric pair(s) pending review (rule-table fallback until reviewed; run npm run review:datasets): ${ids.join('; ')}`)
  }
  if (report.orphaned.length) warn(scope, `${report.orphaned.length} orphaned decision(s): ${report.orphaned.join('; ')}`)
  return `map decisions ${report.reviewed}/${report.pairs}`
}

const localCount = checkLocalDatasets()
const nadaCount = checkNada()
await checkDenominators()
// ---------------------------------------------------------------------------
// Data quality (src/data/data-quality.json): new candidates warn, malformed entries fail
// ---------------------------------------------------------------------------

function checkDataQuality() {
  const scope = 'data-quality'
  let report
  try {
    // The audit exits 1 when candidates are unreviewed; its JSON report is on stdout either way.
    let out
    try {
      out = execFileSync(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts/audit-data-quality.mjs'), '--json'], {
        cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (e) {
      if (!e.stdout) throw e
      out = e.stdout
    }
    report = JSON.parse(out)
  } catch (e) {
    warn(scope, `could not run the audit: ${String(e.message).split('\n')[0]}`)
    return 'data quality (not checked)'
  }
  for (const m of report.malformed) fail(scope, `malformed register entry ${m}`)
  if (report.unreviewed.length) {
    const ids = report.unreviewed.map((c) => `${c.datasetId}${c.region ? ` ${c.region}` : ''}${c.year ? ` ${c.year}` : ''} [${c.kind}]`)
    warn(scope, `${report.unreviewed.length} unreviewed suspect-value candidate(s) (run npm run audit:data, then review src/data/data-quality.json): ${ids.join('; ')}`)
  }
  if (report.noLongerFound.length) warn(scope, `${report.noLongerFound.length} reviewed entries the detector no longer finds (upstream fixed?): ${report.noLongerFound.join('; ')}`)
  if (report.unknownDatasets.length) warn(scope, `${report.unknownDatasets.length} entries for datasets no longer in the catalog: ${report.unknownDatasets.join('; ')}`)
  return `data quality ${report.reviewed} reviewed, ${report.unreviewed.length} unreviewed`
}

// ---------------------------------------------------------------------------
// Source inventory (src/data/source-inventory.json + public/data/source-inventory/):
// every catalogue dataset in exactly one source's pulled list, every purge /
// withhold in the inventory, files in step with their inputs
// ---------------------------------------------------------------------------

function checkSourceInventory() {
  const scope = 'source-inventory'
  let report
  try {
    let out
    try {
      out = execFileSync(process.execPath, ['--no-warnings', path.join(ROOT, 'scripts/build-source-inventory.mjs'), '--check', '--json'], {
        cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (e) {
      if (!e.stdout) throw e
      out = e.stdout
    }
    report = JSON.parse(out)
  } catch (e) {
    // Not able to build the catalogue here (old Node): the check cannot vouch for the inventory.
    fail(scope, `could not run the inventory check: ${String(e.message).split('\n')[0]}`)
    return 'source inventory (not checked)'
  }
  for (const e of report.errors) fail(scope, e)
  for (const w of report.warnings) warn(scope, w)
  return `source inventory ${report.sources.length} sources`
}

const summary = [`${localCount} curated datasets`, `${nadaCount} NADA studies`, 'geo 25/9', 'denominators 25/9', checkMapDecisions(), checkDataQuality(), checkSourceInventory()]
if (!OFFLINE) {
  for (const [label, check] of [['LDFLK tables', checkLdflk], ['nuuuwan series', checkNuuuwan]]) {
    try {
      summary.push(`${await check()} ${label}`)
    } catch (e) {
      // Network trouble is not a data bug; report it without failing.
      warn(`upstream/${label}`, `skipped: ${e.message}`)
    }
  }
}

warnings.forEach((w) => console.warn(`warn  ${w}`))
errors.forEach((e) => console.error(`FAIL  ${e}`))
console.log(`\n${errors.length === 0 ? 'OK' : `${errors.length} failure(s)`} — checked ${summary.join(', ')}${OFFLINE ? ' (offline)' : ''}`)
process.exit(errors.length === 0 ? 0 : 1)
