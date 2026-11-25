/**
 * CBSL "Economic and Social Statistics of Sri Lanka", Table 3.21 "Mid Year
 * Population by Province and District" (Registrar General's Department
 * estimates, '000) -> the normalised snapshot
 * public/data/snapshots/cbsl-mid-year-population.json that
 * scripts/build-denominators.mjs reads. See docs/data/population-sources.md.
 */
import { rowsOf } from './xlsx.mjs'

export const POPULATION_SNAPSHOT_FILE = 'cbsl-mid-year-population.json'

/** CBSL publishes one workbook per table per annual edition. */
export const table321Url = (edition) => `https://www.cbsl.gov.lk/sites/default/files/cbslweb_documents/statistics/sheets/ess_${edition}_table3.21_e.xlsx`

/** Canonical names as in src/lib/regions.ts (build-denominators checks they still match). */
export const DISTRICT_PROVINCE = {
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
export const PROVINCE_NAMES = [...new Set(Object.values(DISTRICT_PROVINCE))].sort()

const squash = (s) => String(s).toLowerCase().replace(/province|district|[^a-z]/g, '')
const DISTRICT_KEYS = new Map(Object.keys(DISTRICT_PROVINCE).map((d) => [squash(d), d]))
DISTRICT_KEYS.set('monaragala', 'Moneragala')
DISTRICT_KEYS.set('nuwaraeliya', 'Nuwara Eliya')
const PROVINCE_KEYS = new Map(PROVINCE_NAMES.map((p) => [squash(p), p]))

const FLAG_WORDS = { revised: 'revised', provisional: 'provisional' }

/**
 * Parse the first worksheet of a Table 3.21 workbook (cells from readFirstSheet).
 * Throws when the layout is not recognisable; the validator judges the numbers.
 */
export function parseTable321(cells, { edition, url, modified }) {
  const rows = rowsOf(cells)
  const header = rows.find((r) => /province\s*\/\s*district/i.test(String(r.cols.B ?? '')))
  if (!header) throw new Error('table 3.21: no "Province/District" header row')
  const yearCols = []
  for (const [col, label] of Object.entries(header.cols)) {
    const m = String(label).match(/^\s*(\d{4})\s*((?:\(\s*[a-z]\s*\))*)\s*$/i)
    if (m) yearCols.push({ col, year: Number(m[1]), marks: [...m[2].matchAll(/\(\s*([a-z])\s*\)/gi)].map((x) => x[1].toLowerCase()) })
  }
  if (yearCols.length === 0) throw new Error('table 3.21: no year columns in the header row')

  // Footnotes: "(a)" | text in column A/B below the table.
  const notes = {}
  for (const r of rows.filter((x) => x.row > header.row)) {
    const mark = String(r.cols.A ?? '').match(/^\(\s*([a-z])\s*\)$/i)?.[1]?.toLowerCase()
    if (mark && typeof r.cols.B === 'string') notes[mark] = r.cols.B.replace(/�/g, '–').replace(/\s+/g, ' ').trim()
  }
  const yearFlags = {}
  for (const { year, marks } of yearCols) {
    const flags = marks.map((m) => FLAG_WORDS[String(notes[m] ?? '').toLowerCase()]).filter(Boolean)
    if (flags.length) yearFlags[year] = flags
  }
  const titleMark = rows.map((r) => String(r.cols.B ?? '')).find((t) => /mid\s+year\s+population/i.test(t))?.match(/\(\s*([a-z])\s*\)\s*$/i)?.[1]

  const districts = {}
  const provinces = {}
  let total = null
  for (const r of rows.filter((x) => x.row > header.row)) {
    const label = r.cols.B
    if (typeof label !== 'string') continue
    const values = {}
    for (const { col, year } of yearCols) if (typeof r.cols[col] === 'number') values[year] = r.cols[col]
    if (Object.keys(values).length === 0) continue
    const key = squash(label)
    if (key === 'total' || key === 'srilanka') total = values
    else if (DISTRICT_KEYS.has(key)) districts[DISTRICT_KEYS.get(key)] = values
    else if (PROVINCE_KEYS.has(key)) provinces[PROVINCE_KEYS.get(key)] = values
    else throw new Error(`table 3.21: unrecognised row "${label}"`)
  }

  // Upstream inconsistencies are recorded, not fixed: the build sums districts itself.
  const sourceIssues = []
  for (const p of PROVINCE_NAMES) {
    for (const { year } of yearCols) {
      const members = Object.keys(DISTRICT_PROVINCE).filter((d) => DISTRICT_PROVINCE[d] === p).map((d) => districts[d]?.[year])
      const row = provinces[p]?.[year]
      if (row === undefined || members.some((v) => v === undefined)) continue
      const sum = members.reduce((s, v) => s + v, 0)
      if (Math.abs(sum - row) > members.length) sourceIssues.push(`${p} ${year}: province row ${row} but its districts sum to ${sum}`)
    }
  }

  const sortObj = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]))
  return {
    source: `Central Bank of Sri Lanka, Economic and Social Statistics of Sri Lanka ${edition}, Table 3.21 "Mid Year Population by Province and District"; estimates by the Registrar General's Department`,
    edition,
    url,
    workbookModified: modified,
    unit: 'thousand persons',
    note: (titleMark && notes[titleMark.toLowerCase()]) || notes.a || null,
    years: yearCols.map((c) => c.year).sort((a, b) => a - b),
    yearFlags: sortObj(yearFlags),
    sourceIssues,
    total,
    provinces: sortObj(provinces),
    districts: sortObj(districts),
  }
}

/** District-year values in a snapshot (the manifest's record count). */
export const countPopulationRecords = (doc) => Object.values(doc?.districts ?? {}).reduce((n, v) => n + Object.keys(v).length, 0)

/** Snapshot text: stable key order, one region per line. */
export function serializePopulationSnapshot(doc) {
  const block = (obj) => `{\n${Object.entries(obj).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n  }`
  const head = ['source', 'edition', 'url', 'workbookModified', 'unit', 'note', 'years', 'yearFlags', 'sourceIssues', 'total'].map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(doc[k])}`)
  return `{\n${head.join(',\n')},\n  "provinces": ${block(doc.provinces)},\n  "districts": ${block(doc.districts)}\n}\n`
}
