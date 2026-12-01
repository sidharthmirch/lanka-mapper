import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, it } from 'node:test'
import { buildCebSnapshot, slLocalToIso, unknownColumns } from '../lib/ceb.mjs'
import { CEB_PATH, SNAPSHOT_DIR, STATUS_PATH, readJson } from '../lib/files.mjs'
import { POPULATION_SNAPSHOT_FILE, parseTable321 } from '../lib/population.mjs'
import { validateCeb, validateLdflkTree, validateNuuuwanSeries, validatePopulationSnapshot, validateStatus } from '../lib/validators.mjs'

const NOW = new Date('2026-11-25T04:00:00.000Z')
const row = (time, scale = 1, extra = {}) => ({
  DateTime: `2026-11-24 ${time}`,
  BESS: -0.4,
  'SPP Biomass': 6 * scale,
  Wind: 7 * scale,
  'Major Hydro': 1000 * scale,
  'SPP Minihydro': 200 * scale,
  Solar: 0.000002,
  'Thermal-Oil': 96 * scale,
  Coal: 400 * scale,
  ...extra,
})

describe('CEB snapshot builder', () => {
  it('converts Sri Lanka local time to UTC', () => {
    assert.equal(slLocalToIso('2026-11-24 23:45:00'), '2026-11-24T18:15:00.000Z')
    assert.equal(slLocalToIso('nope'), null)
  })

  it('uses the latest complete interval and skips a trailing partial one', () => {
    const rows = [row('23:00:00'), row('23:15:00'), row('23:30:00'), row('23:45:00', 0.1)]
    const snap = buildCebSnapshot(rows, { fetchedAt: NOW.toISOString() })
    assert.equal(snap.asOf, '2026-11-24 23:30:00')
    assert.deepEqual(validateCeb(snap, { now: NOW }), [])
    assert.ok(Math.abs(snap.sources.reduce((s, x) => s + x.pct, 0) - 100) < 1)
  })

  it('refuses a curve whose fuel column disappeared instead of reading it as 0 MW', () => {
    const rows = [row('23:45:00')].map(({ Coal, ...rest }) => rest)
    assert.throws(() => buildCebSnapshot(rows), /missing or non-numeric: Coal/)
  })

  it('refuses an empty curve and flags unrecognised columns', () => {
    assert.throws(() => buildCebSnapshot([]), /no rows/)
    assert.deepEqual(unknownColumns([row('23:45:00', 1, { Nuclear: 5 })]), ['Nuclear'])
  })
})

describe('validation gate', () => {
  const good = buildCebSnapshot([row('23:30:00'), row('23:45:00')], { fetchedAt: NOW.toISOString() })

  it('rejects NaN, implausible totals, broken shares and future timestamps', () => {
    assert.match(validateCeb({ ...good, totalMW: Number.NaN }, { now: NOW }).join('\n'), /totalMW is not a finite number/)
    assert.match(validateCeb({ ...good, totalMW: 90 }, { now: NOW }).join('\n'), /outside plausible/)
    const skewed = { ...good, sources: good.sources.map((s, i) => (i === 0 ? { ...s, pct: s.pct + 20 } : s)) }
    assert.match(validateCeb(skewed, { now: NOW }).join('\n'), /shares sum to/)
    assert.match(validateCeb({ ...good, asOf: '2027-01-01 00:00:00' }, { now: NOW }).join('\n'), /in the future/)
    assert.match(validateCeb({ ...good, sources: [] }, { now: NOW }).join('\n'), /at least 5/)
  })

  it('rejects empty or shrunken catalogs and truncated trees', () => {
    assert.match(validateNuuuwanSeries([]).join('\n'), /only 0 series/)
    const series = Array.from({ length: 600 }, (_, i) => ({ category: 'c', sub_category: `s${i}`, cleaned_data: { 2020: i } }))
    assert.deepEqual(validateNuuuwanSeries(series), [])
    assert.match(validateNuuuwanSeries(series, { previousRecords: 1000 }).join('\n'), /suspicious shrink/)
    const tree = { tree: Array.from({ length: 60 }, (_, i) => ({ path: `data/statistics/2020/d${i}/data.json`, type: 'blob' })) }
    assert.deepEqual(validateLdflkTree(tree), [])
    assert.match(validateLdflkTree({ ...tree, truncated: true }).join('\n'), /truncated/)
    assert.match(validateLdflkTree({ tree: [] }).join('\n'), /only 0 data\.json/)
  })

  it('accepts the committed pipeline files', () => {
    const checks = [
      [CEB_PATH, validateCeb],
      [STATUS_PATH, validateStatus],
      [path.join(SNAPSHOT_DIR, 'nuuuwan-all.json'), validateNuuuwanSeries],
      [path.join(SNAPSHOT_DIR, 'ldflk-tree.json'), validateLdflkTree],
      [path.join(SNAPSHOT_DIR, POPULATION_SNAPSHOT_FILE), validatePopulationSnapshot],
    ]
    for (const [file, validate] of checks) {
      const doc = readJson(file)
      assert.ok(doc, `${file} is committed`)
      assert.deepEqual(validate(doc), [], file)
    }
  })

  it('rejects population tables with missing districts, broken totals, jumps or an older edition', () => {
    const good = readJson(path.join(SNAPSHOT_DIR, POPULATION_SNAPSHOT_FILE))
    assert.ok(good, 'population snapshot is committed')
    const { Colombo, ...withoutColombo } = good.districts
    const cases = [
      [{ ...good, districts: withoutColombo }, {}, /districts missing: Colombo/],
      [{ ...good, total: { ...good.total, [good.years[0]]: good.total[good.years[0]] + 500 } }, {}, /total row says/],
      [{ ...good, districts: { ...good.districts, Colombo: { ...Colombo, [good.years[1]]: Colombo[good.years[0]] * 2 } } }, {}, /more than 35%/],
      [good, { previousEdition: good.edition + 1 }, /older than the snapshot/],
    ]
    assert.deepEqual(validatePopulationSnapshot(good), [])
    for (const [doc, options, expected] of cases) assert.match(validatePopulationSnapshot(doc, options).join(' | '), expected)
  })

  it('parses table 3.21: year flags, canonical names, and province rows that disagree with their districts', () => {
    const cells = {
      B4: 'Province/District', C4: 2024, D4: '2025(c )',
      B5: 'Uva', C5: 1404, D5: 1,
      B6: 'Badulla', C6: 895, D6: 873,
      B7: 'Monaragala', C7: 509, D7: 528,
      B8: 'Total', C8: 1404, D8: 1401,
      A10: '(c)', B10: 'Provisional',
    }
    const doc = parseTable321(cells, { edition: 2026, url: 'u', modified: null })
    assert.deepEqual(doc.years, [2024, 2025])
    assert.deepEqual(doc.yearFlags, { 2025: ['provisional'] })
    assert.deepEqual(Object.keys(doc.districts), ['Badulla', 'Moneragala'])
    assert.deepEqual(doc.sourceIssues, ['Uva Province 2025: province row 1 but its districts sum to 1401'])
    assert.throws(() => parseTable321({ ...cells, B9: 'Atlantis', C9: 1 }, { edition: 2026 }), /unrecognised row "Atlantis"/)
  })

  it('requires a message on every non-ok job', () => {
    const jobs = ['ceb-generation', 'catalog-nuuuwan', 'catalog-ldflk'].map((id) => ({ id, label: id, source: 's', cadence: 'daily', status: 'failed', lastSuccessAt: null, lastAttemptAt: null, dataAsOf: null }))
    assert.match(validateStatus({ generatedAt: NOW.toISOString(), jobs }).join('\n'), /has no message/)
  })
})
