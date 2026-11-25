/**
 * Plot-lens survey: for every dataset × metric the Plots tab can reach
 * (`hasTime` entries), the shape of the series it would hold in memory and the
 * lenses src/lib/plotLens.ts offers and opens on. Reproduces the numbers in
 * docs/design/plot-lenses.md.
 *
 * Series come from the app's own fetchDatasetSeries with region names
 * canonicalised the way the store does (src/store/index.ts loadDataset). The
 * measure is the stored one (as published); when the reader picks a rate in
 * "Show as", the Plots tab receives a rate measure and stacks are withheld.
 *
 * Offline by default: the catalog and nuuuwan/local series come from public/
 * (scripts/lib/offline-catalog.mjs); LDFLK per-year tables are not in public/,
 * so those entries are reported as unavailable. `--network` fetches them
 * (cached under node_modules/.cache/lanka-mapper-review).
 *
 * Usage:
 *   npm run report:lenses                     # summary + one row per pair
 *   npm run report:lenses -- --network        # include LDFLK series
 *   npm run report:lenses -- --json           # machine-readable
 *   npm run report:lenses -- --summary        # summary only
 */
import { buildCatalog, load } from './lib/offline-catalog.mjs'

const args = new Set(process.argv.slice(2))
const { catalog, dataService } = await buildCatalog({ network: args.has('--network') })
const lens = await load('src/lib/plotLens.ts')
const { plotDecisionFor } = await load('src/lib/plotDecisions.ts')
const { resolveMeasure } = await load('src/lib/formatDataValue.ts')

const metricsOf = (e) => (e.metrics.length ? e.metrics : [e.defaultMetric || 'Value'])

/** Same reduction as the store: canonical region keys, first spelling wins. */
function toSeriesData(entry, points) {
  const canonical = entry.level === 'district' ? dataService.normalizeDistrict
    : entry.level === 'province' ? dataService.normalizeProvince
      : (n) => n
  const out = {}
  for (const p of points) {
    const name = canonical(p.name)
    if (!(name in out)) out[name] = p.values
  }
  return out
}

const rows = []
const unavailable = []
for (const entry of catalog.filter((e) => e.hasTime)) {
  for (const metric of metricsOf(entry)) {
    let points
    try {
      points = await dataService.fetchDatasetSeries(entry.id, metric)
    } catch (err) {
      unavailable.push({ id: entry.id, metric, why: String(err.message).slice(0, 80) })
      continue
    }
    const seriesData = toSeriesData(entry, points)
    const measure = resolveMeasure(entry, metric)
    const decision = plotDecisionFor(entry.id, metric, Object.keys(seriesData).length)
    const profile = lens.profilePlotData({ seriesData, level: entry.level, decision })
    if (profile.seriesCount === 0) {
      unavailable.push({ id: entry.id, metric, why: 'no series values' })
      continue
    }
    const options = lens.lensOptions(profile, measure)
    const def = lens.defaultLensDecision(profile, measure)
    rows.push({
      id: entry.id,
      metric,
      name: entry.name,
      level: entry.level,
      source: entry.source,
      measure: `${measure.kind}${measure.additive ? '+' : '-'}${measure.unit ? ` ${measure.unit}` : ''}`,
      timePoints: profile.timePoints,
      firstYear: profile.years[0],
      lastYear: profile.years[profile.years.length - 1],
      series: profile.seriesCount,
      seriesKind: profile.seriesKind,
      coverage: Number(profile.coverage.toFixed(2)),
      spanDecades: Number(profile.spanDecades.toFixed(1)),
      hasNegative: profile.hasNegative,
      totalSeries: profile.totalSeries,
      partsOfWhole: profile.partsOfWhole,
      sumsToHundred: profile.sumsToHundred,
      reviewed: Boolean(decision),
      defaultLens: def.lens,
      defaultReason: def.reason,
      available: options.filter((o) => o.available).map((o) => o.id),
      withheld: Object.fromEntries(options.filter((o) => !o.available).map((o) => [o.id, o.reason])),
    })
  }
}

if (args.has('--json')) {
  console.log(JSON.stringify({ pairs: rows.length, unavailable, rows }, null, 2))
  process.exit(0)
}

const bucket = (v, edges) => edges.find(([lo, hi]) => v >= lo && v <= hi)?.[2] ?? '?'
const tally = (f) => rows.reduce((acc, r) => ((acc[f(r)] = (acc[f(r)] ?? 0) + 1), acc), {})
const show = (label, obj, order) => {
  const keys = order ?? Object.keys(obj).sort((a, b) => obj[b] - obj[a])
  console.log(`${label.padEnd(22)} ${keys.filter((k) => obj[k]).map((k) => `${k}: ${obj[k]}`).join(', ')}`)
}
const TP = [[0, 1, '1'], [2, 2, '2'], [3, 5, '3-5'], [6, 10, '6-10'], [11, 20, '11-20'], [21, 1e6, '21+']]
const NS = [[1, 1, '1'], [2, 5, '2-5'], [6, 12, '6-12'], [13, 25, '13-25'], [26, 1e6, '26+']]
const SPAN = [[0, 0.999, '<1'], [1, 1.999, '1-2'], [2, 2.999, '2-3'], [3, 1e6, '3+']]

console.log(`Plot lenses: ${rows.length} dataset × metric pairs with series (${catalog.filter((e) => e.hasTime).length} timed entries of ${catalog.length}); ${unavailable.length} without series${args.has('--network') ? '' : ' (offline; add --network for LDFLK)'}.\n`)
show('level', tally((r) => r.level))
show('series kind', tally((r) => r.seriesKind))
show('measure', tally((r) => r.measure.split(' ')[0]))
show('time points', tally((r) => bucket(r.timePoints, TP)), TP.map((b) => b[2]))
show('series', tally((r) => bucket(r.series, NS)), NS.map((b) => b[2]))
show('span (decades)', tally((r) => bucket(r.spanDecades, SPAN)), SPAN.map((b) => b[2]))
show('coverage', tally((r) => (r.coverage >= 0.95 ? '>=0.95' : r.coverage >= 0.8 ? '0.8-0.95' : '<0.8')), ['>=0.95', '0.8-0.95', '<0.8'])
show('negative values', tally((r) => (r.hasNegative ? 'yes' : 'no')))
show('parts of a whole', tally((r) => (r.partsOfWhole ? (r.reviewed ? 'reviewed' : r.seriesKind) : 'no')))
show('sums to 100', tally((r) => `${r.sumsToHundred ? 'yes' : 'no'}${r.sumsToHundred ? ` (${r.measure.split(' ')[0]})` : ''}`))
console.log('')
const lensTally = {}
for (const r of rows) for (const l of r.available) lensTally[l] = (lensTally[l] ?? 0) + 1
show('lens offered', lensTally, lens.PLOT_LENSES)
show('lens by default', tally((r) => r.defaultLens), lens.PLOT_LENSES)

if (!args.has('--summary')) {
  const pad = (s, n) => String(s ?? '').slice(0, n).padEnd(n)
  const lp = (s, n) => String(s ?? '').padStart(n)
  console.log(`\n${pad('default', 15)} ${pad('level', 8)} ${lp('yrs', 3)} ${lp('n', 4)} ${pad('kind', 10)} ${pad('measure', 16)} ${lp('cov', 4)} ${lp('span', 4)} ${pad('whole', 5)} ${pad('offered', 62)} dataset :: metric`)
  for (const r of [...rows].sort((a, b) => a.defaultLens.localeCompare(b.defaultLens) || a.id.localeCompare(b.id))) {
    console.log(`${pad(r.defaultLens, 15)} ${pad(r.level, 8)} ${lp(r.timePoints, 3)} ${lp(r.series, 4)} ${pad(r.seriesKind, 10)} ${pad(r.measure, 16)} ${lp(r.coverage, 4)} ${lp(r.spanDecades, 4)} ${pad(r.partsOfWhole ? (r.reviewed ? 'rev' : 'yes') : '', 5)} ${pad(r.available.join(','), 62)} ${r.id} :: ${r.metric}`)
  }
  if (unavailable.length) console.log(`\nWithout series:\n${unavailable.map((u) => `  ${u.id} :: ${u.metric} (${u.why})`).join('\n')}`)
}
