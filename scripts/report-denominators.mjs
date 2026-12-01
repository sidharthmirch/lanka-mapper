/**
 * Which mappable datasets divide by population or households, and how good
 * that denominator is: for each dataset × metric whose map decision uses a
 * population denominator, the share of its region-years by basis
 * (normalize.ts populationBasisCoverage: census, official estimate, adjusted
 * estimate, census-share estimate, straight-line interpolation, nearest
 * figure, none). Sorted by how much leans on modelled figures (everything but
 * census and official estimates). Household denominators get the same table
 * (census, ratio-interpolated, ratio-carried, …). Offline, like report:mappability.
 *
 * Usage:
 *   npm run report:denominators            # table + level summary
 *   npm run report:denominators -- --json  # machine-readable
 */
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, buildCatalog, load } from './lib/offline-catalog.mjs'

const args = new Set(process.argv.slice(2))
const normalize = await load('src/lib/normalize.ts')
const { catalog } = await buildCatalog()
const decisions = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/map-decisions.json'), 'utf8')).decisions ?? {}

const BASES = ['census', 'estimate', 'estimate-adjusted', 'share-interpolated', 'interpolated', 'nearest', 'none']
const SHORT = { census: 'cens', estimate: 'est', 'estimate-adjusted': 'adj', 'share-interpolated': 'share', interpolated: 'line', nearest: 'near', none: 'none' }
const OFFICIAL = new Set(['census', 'estimate', 'estimate-adjusted'])
const metricsOf = (e) => (e.metrics.length ? e.metrics : [e.defaultMetric || 'Value'])

const HOUSEHOLD_BASES = ['census', 'ratio-interpolated', 'ratio-carried', 'interpolated', 'nearest', 'none']
const HOUSEHOLD_SHORT = { census: 'cens', 'ratio-interpolated': 'ratio', 'ratio-carried': 'carry', interpolated: 'line', nearest: 'near', none: 'none' }
const rows = []
const householdRows = []
for (const entry of catalog.filter((e) => e.hasGeo && (e.level === 'district' || e.level === 'province'))) {
  for (const metric of metricsOf(entry)) {
    const d = normalize.resolveMapDecision(entry, metric, entry.level, decisions)
    if (d.option?.denominator === 'households') {
      const coverage = normalize.householdBasisCoverage(entry.level, entry.years)
      const modelled = Object.entries(coverage).filter(([k]) => k !== 'census').reduce((sum, [, v]) => sum + v, 0)
      householdRows.push({ id: entry.id, metric, name: entry.name, level: entry.level, years: entry.years, normalization: d.normalization, coverage, modelled })
    }
    if (!d.option || d.option.denominator !== 'population') continue
    const coverage = normalize.populationBasisCoverage(entry.level, entry.years)
    const modelled = Object.entries(coverage).filter(([k]) => !OFFICIAL.has(k)).reduce((s, [, v]) => s + v, 0)
    rows.push({ id: entry.id, metric, name: entry.name, level: entry.level, years: entry.years, normalization: d.normalization, coverage, modelled })
  }
}
rows.sort((a, b) => b.modelled - a.modelled || a.name.localeCompare(b.name))
householdRows.sort((a, b) => b.modelled - a.modelled || a.name.localeCompare(b.name))

// Every level-year from 1981 (first census on today's district boundaries) to the last stored year.
const stored = Object.values((await import('../src/data/denominators.json', { with: { type: 'json' } })).default.population.district)
const lastYear = Math.max(...stored.flatMap((s) => Object.keys(s).map(Number)))
const span = Array.from({ length: lastYear - 1981 + 1 }, (_, i) => 1981 + i)
const summary = Object.fromEntries(['district', 'province'].map((level) => [level, normalize.populationBasisCoverage(level, span)]))

if (args.has('--json')) {
  console.log(JSON.stringify({ span: [span[0], lastYear], summary, datasets: rows, households: householdRows }, null, 2))
  process.exit(0)
}

const pct = (x) => (x ? `${Math.round(x * 100)}%` : '·').padStart(5)
const yearSpan = (ys) => (ys.length ? `${ys[0]}–${ys[ys.length - 1]}` : '')
console.log(`Population denominators, ${span[0]}–${lastYear}, share of region-years by basis:`)
console.log(`  ${''.padEnd(10)}${BASES.map((b) => SHORT[b].padStart(6)).join('')}`)
for (const [level, cov] of Object.entries(summary)) console.log(`  ${level.padEnd(10)}${BASES.map((b) => ` ${pct(cov[b])}`).join('')}`)
console.log(`\nMappable dataset × metric pairs divided by population: ${rows.length}. Sorted by the share of region-years on modelled figures`)
console.log('(share = census-share estimate, line = straight-line interpolation, near = nearest figure, none = no denominator).\n')
console.log(`${'model'.padStart(5)} ${BASES.map((b) => SHORT[b].padStart(5)).join(' ')}  ${'level'.padEnd(8)} ${'years'.padEnd(9)}  name / metric`)
for (const r of rows) {
  console.log(`${pct(r.modelled)} ${BASES.map((b) => pct(r.coverage[b])).join(' ')}  ${r.level.padEnd(8)} ${yearSpan(r.years).padEnd(9)}  ${r.name.slice(0, 60)}${r.metric !== 'Value' ? ` / ${r.metric}` : ''}`)
}
const leaning = rows.filter((r) => r.modelled > 0.5)
console.log(`\n${leaning.length} of ${rows.length} lean on modelled population for more than half their region-years.`)

console.log(`\nMappable dataset × metric pairs divided by households: ${householdRows.length} (ratio = population × households per resident between censuses, carry = after the last census).\n`)
console.log(`${'model'.padStart(5)} ${HOUSEHOLD_BASES.map((b) => HOUSEHOLD_SHORT[b].padStart(5)).join(' ')}  ${'level'.padEnd(8)} ${'years'.padEnd(9)}  name / metric`)
for (const r of householdRows) {
  console.log(`${pct(r.modelled)} ${HOUSEHOLD_BASES.map((b) => pct(r.coverage[b])).join(' ')}  ${r.level.padEnd(8)} ${yearSpan(r.years).padEnd(9)}  ${r.name.slice(0, 60)}${r.metric !== 'Value' ? ` / ${r.metric}` : ''}`)
}
