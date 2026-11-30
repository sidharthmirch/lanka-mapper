/**
 * Data-quality audit: run the suspect-value detector (src/lib/dataQuality.ts)
 * over every dataset × metric of the offline catalog and keep the reviewed
 * register src/data/data-quality.json in step with what it finds.
 *
 * The register has three lists:
 *   - `entries`: reviewed findings the app applies (flag / withhold / purge /
 *     note), each with its evidence and `reviewedAt`;
 *   - `rejected`: reviewed candidates judged to be real data, with the reason,
 *     so they are not proposed again;
 *   - `pending`: candidates nobody has reviewed yet (written by this script;
 *     the app ignores them). Review = move each one to `entries` or `rejected`.
 *
 * Re-running never touches `entries` or `rejected`; it rewrites `pending`
 * with the candidates that are in neither, and lists entries the detector no
 * longer finds (`origin: "audit"` only; hand-written ones are `"manual"`).
 *
 * The scan runs on raw upstream values: the register itself is switched off
 * while auditing, so withheld values and purged datasets are still seen.
 *
 * Usage:
 *   npm run audit:data                 # scan, rewrite `pending`, print a summary
 *   npm run audit:data -- --check      # scan only; exit 1 when unreviewed candidates exist
 *   npm run audit:data -- --json       # machine-readable report (implies --check)
 *   --network                          # also fetch LDFLK per-year tables (cached under node_modules/.cache)
 */
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, installAdapter, load } from './lib/offline-catalog.mjs'

const args = new Set(process.argv.slice(2))
const JSON_OUT = args.has('--json')
const CHECK = args.has('--check') || JSON_OUT
const NETWORK = args.has('--network')
const REGISTER_FILE = 'src/data/data-quality.json'
const KINDS = new Set(['spike', 'placeholder-zero', 'dead-series', 'constant-series', 'duplicate-series', 'copied-row', 'swapped-columns', 'level-shift'])
const ACTIONS = new Set(['flag', 'withhold', 'purge', 'note'])

const register = await load('src/lib/qualityRegister.ts')
register.setQualityRegisterEnabled(false)
installAdapter({ network: NETWORK })
const dataService = await load('src/services/dataService.ts')
const quality = await load('src/lib/dataQuality.ts')
const { resolveMeasure } = await load('src/lib/formatDataValue.ts')
const { widenSourceDecimals } = await load('src/lib/measure.ts')
// Precision read from loaded LDFLK tables (--network), kept as the app's store keeps it.
let learned = {}
dataService.onSourceDecimalsLearned((id, decimals) => { learned = widenSourceDecimals(learned, id, decimals) })
const catalog = await dataService.fetchDatasetCatalog({ forceRefresh: true })
if (!catalog.length) throw new Error('catalog is empty: are public/data/snapshots and public/data/local present?')

const file = path.join(ROOT, REGISTER_FILE)
const stored = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { version: 1, entries: [], rejected: [], pending: [] }
const entries = stored.entries ?? []
const rejected = stored.rejected ?? []

// Malformed reviewed entries are reported (the validator fails on them).
const malformed = []
for (const e of entries) {
  const problems = []
  if (!e.datasetId) problems.push('datasetId missing')
  if (!KINDS.has(e.kind)) problems.push(`kind ${JSON.stringify(e.kind)}`)
  if (!ACTIONS.has(e.action)) problems.push(`action ${JSON.stringify(e.action)}`)
  if (!e.evidence) problems.push('evidence missing')
  if (!e.reviewedAt) problems.push('reviewedAt missing')
  if (e.action === 'purge' && (e.region || e.year)) problems.push('purge applies to a dataset or metric, not a region-year')
  if (problems.length) malformed.push(`${quality.candidateKey(e)}: ${problems.join(', ')}`)
}
for (const r of rejected) if (!r.reason || !r.reviewedAt) malformed.push(`rejected ${quality.candidateKey(r)}: reason or reviewedAt missing`)

const metricsOf = (e) => (e.metrics.length ? e.metrics : [e.defaultMetric || 'Value'])
const candidates = []
const skipped = []
const forDuplicates = []
let scanned = 0
for (const entry of catalog) {
  if (entry.source === 'ldflk' && !NETWORK) {
    skipped.push(entry.id)
    continue
  }
  const byMetric = {}
  for (const metric of metricsOf(entry)) {
    let points
    try {
      points = await dataService.fetchDatasetSeries(entry.id, metric)
    } catch (e) {
      skipped.push(`${entry.id}::${metric} (${String(e.message).slice(0, 60)})`)
      continue
    }
    const series = Object.fromEntries(points.map((p) => [p.name, p.values]))
    byMetric[metric] = series
    const multi = metricsOf(entry).length > 1
    candidates.push(...quality.detectSeriesIssues({ datasetId: entry.id, ...(multi ? { metric } : {}), series, measure: resolveMeasure(entry, metric, learned[entry.id]) }))
    if (!multi) forDuplicates.push({ datasetId: entry.id, name: entry.name, level: entry.level, series })
    scanned += 1
  }
  // Copied rows compare regions; a national dataset's sub-series are not regions.
  if (entry.level !== 'national' && Object.keys(byMetric).length > 0) candidates.push(...quality.findCopiedRows(entry.id, byMetric))
}
candidates.push(...quality.findDuplicateSeries(forDuplicates))

const reviewedKeys = new Set([...entries, ...rejected].map((x) => quality.candidateKey(x)))
const unreviewed = candidates.filter((c) => !reviewedKeys.has(quality.candidateKey(c)))
const foundKeys = new Set(candidates.map((c) => quality.candidateKey(c)))
// Datasets this run could not scan (LDFLK offline) keep their pending candidates and entries as they are.
const scannedIds = new Set(catalog.filter((e) => !skipped.includes(e.id)).map((e) => e.id))
const keptPending = (stored.pending ?? []).filter((c) => !scannedIds.has(c.datasetId) && !reviewedKeys.has(quality.candidateKey(c)))
const noLongerFound = entries
  .filter((e) => e.origin !== 'manual' && scannedIds.has(e.datasetId) && !foundKeys.has(quality.candidateKey(e)))
  .map((e) => quality.candidateKey(e))
const catalogIds = new Set(catalog.map((e) => e.id))
const unknownDatasets = [...entries, ...rejected].filter((e) => !catalogIds.has(e.datasetId)).map((e) => quality.candidateKey(e))

if (!CHECK) {
  const out = { version: 1, entries, rejected, pending: [...unreviewed, ...keptPending] }
  fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`)
}

const report = {
  registerFile: REGISTER_FILE,
  scanned,
  skipped: skipped.length,
  candidates: candidates.length,
  reviewed: entries.length,
  rejected: rejected.length,
  unreviewed,
  noLongerFound,
  unknownDatasets,
  malformed,
}
if (JSON_OUT) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(`Data quality: scanned ${scanned} dataset×metric series (${skipped.length} skipped${NETWORK ? '' : '; LDFLK needs --network'}); ${candidates.length} candidates, ${entries.length} reviewed entries, ${rejected.length} rejected, ${unreviewed.length} unreviewed.`)
  for (const c of unreviewed) console.log(`  [${c.kind} → ${c.suggested}] ${quality.candidateKey(c)}\n      ${c.evidence}`)
  if (noLongerFound.length) console.log(`\nReviewed entries the detector no longer finds (upstream fixed? check, then delete):\n${noLongerFound.map((k) => `  ${k}`).join('\n')}`)
  if (unknownDatasets.length) console.log(`\nEntries for datasets no longer in the catalog:\n${unknownDatasets.map((k) => `  ${k}`).join('\n')}`)
  if (malformed.length) console.log(`\nMalformed entries:\n${malformed.map((k) => `  ${k}`).join('\n')}`)
  if (!CHECK && unreviewed.length) console.log(`\nWrote ${unreviewed.length} pending candidate(s) to ${REGISTER_FILE}: review each into \`entries\` or \`rejected\`.`)
}
if (CHECK && (unreviewed.length || malformed.length)) process.exit(1)
