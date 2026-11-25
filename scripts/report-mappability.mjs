/**
 * Rank the whole dataset catalog by map suitability (src/lib/mappability.ts)
 * and print the ranking plus the distribution of recommended views.
 *
 * The map.measure factor reads the reviewed map decisions
 * (src/data/map-decisions.json; see npm run review:datasets).
 *
 * Offline: the catalog is built by the app's own fetchDatasetCatalog
 * (src/services/dataService.ts, loaded via Node type stripping, Node >= 22.18;
 * scripts/lib/offline-catalog.mjs) with axios answered from public/ — the same snapshots the deployed site
 * serves (public/data/snapshots/*, public/data/local/manifest.json). Like the
 * stub in src/services/dataService.test.ts, any request outside public/ fails
 * rather than reaching the network, so the live fallbacks are never used.
 *
 * Usage:
 *   npm run report:mappability                # mappable set + distribution
 *   npm run report:mappability -- --all       # every entry
 *   npm run report:mappability -- --json      # machine-readable
 */
import { buildCatalog, load } from './lib/offline-catalog.mjs'

const args = new Set(process.argv.slice(2))
const { rankByMappability } = await load('src/lib/mappability.ts')
const { catalog } = await buildCatalog()
const ranked = rankByMappability(catalog)

if (args.has('--json')) {
  console.log(JSON.stringify(ranked.map(({ entry, suitability }) => ({ id: entry.id, name: entry.name, level: entry.level, ...suitability })), null, 2))
  process.exit(0)
}

const pad = (s, n) => String(s).slice(0, n).padEnd(n)
const lpad = (s, n) => String(s).padStart(n)
const row = (i, { entry, suitability: s }) =>
  `${lpad(i + 1, 4)}  ${lpad(s.mappability, 3)} ${lpad(s.tabularity, 3)} ${lpad(s.plotability, 3)}  ${pad(s.recommendedView, 5)} ${pad(entry.level, 8)} ${pad(entry.source, 7)} ${lpad(entry.years.length, 3)}y  ${pad(entry.name, 70)}`
const header = `${lpad('#', 4)}  map tab plt  view  level    source   yrs  name`

const shown = args.has('--all') ? ranked : ranked.filter((r) => r.suitability.mappability > 0)
console.log(`${args.has('--all') ? 'All' : 'Mappable'} entries (${shown.length} of ${catalog.length}), by mappability:\n`)
console.log(header)
shown.forEach((r, i) => console.log(row(i, r)))

const count = (key) => ranked.reduce((acc, r) => ((acc[key(r)] = (acc[key(r)] ?? 0) + 1), acc), {})
console.log('\nRecommended view:', JSON.stringify(count((r) => r.suitability.recommendedView)))
console.log('Recommended view by level:', JSON.stringify(count((r) => `${r.entry.level}:${r.suitability.recommendedView}`)))
