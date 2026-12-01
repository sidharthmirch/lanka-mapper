/**
 * Map-decision review queue: every mappable dataset × metric (district or
 * province level, with geography) that has no reviewed decision in
 * src/data/map-decisions.json, whose decision is stale (its
 * `decisionSignature` no longer matches: name, unit, measure or level changed
 * upstream), or whose decision `resolveMapDecision` rejects. Also lists
 * orphaned decisions (keys no longer in the catalog).
 *
 * Until a pair is reviewed the map falls back to the rule table in
 * src/lib/normalize.ts, which never draws a raw additive total as a
 * choropleth. How to review: .claude/commands/review-datasets.md and the
 * rubric in docs/cartography/map-decisions.md.
 *
 * The catalog is built offline from public/ snapshots (scripts/lib/offline-catalog.mjs).
 * Sample values for pending pairs are fetched from upstream (cached under
 * node_modules/.cache) unless --offline is given; curated local datasets
 * always sample offline.
 *
 * Usage:
 *   npm run review:datasets                  # human-readable queue
 *   npm run review:datasets -- --json        # machine-readable (for a review session)
 *   npm run review:datasets -- --markdown    # GitHub job summary
 *   npm run review:datasets -- --check       # exit 1 when anything is pending
 *   npm run review:datasets -- --all         # include reviewed pairs too (with --json)
 *   --offline                                # never touch the network
 */
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, buildCatalog, load } from './lib/offline-catalog.mjs'

const args = new Set(process.argv.slice(2))
const OFFLINE = args.has('--offline')
const NOTE_MAX = 90
const DECISIONS_FILE = 'src/data/map-decisions.json'

const { catalog, dataService } = await buildCatalog({ network: !OFFLINE })
const normalize = await load('src/lib/normalize.ts')
const { resolveMeasure } = await load('src/lib/formatDataValue.ts')
const file = JSON.parse(fs.readFileSync(path.join(ROOT, DECISIONS_FILE), 'utf8'))
const decisions = file.decisions ?? {}

const isMappable = (e) => e.hasGeo && (e.level === 'district' || e.level === 'province')
const metricsOf = (e) => (e.metrics.length ? e.metrics : [e.defaultMetric || 'Value'])

/** Why a stored decision is not applied, or null when it is. */
function problemWith(entry, metric, decision) {
  if (decision.note && decision.note.length > NOTE_MAX) return `note longer than ${NOTE_MAX} characters`
  if (!decision.reason) return 'reason missing'
  const r = normalize.resolveMapDecision(entry, metric, entry.level, { [normalize.decisionKey(entry.id, metric)]: decision })
  if (r.source === 'decision') return null
  return r.ignoredDecision === 'stale' ? 'stale' : 'rejected by resolveMapDecision (raw total as choropleth, or a denominator the level/years lack)'
}

const round = (x) => (Number.isFinite(x) ? Number(x.toPrecision(4)) : null)

async function sampleOf(entry, metric) {
  if (OFFLINE && !String(entry.path).startsWith('local:')) return { unavailable: 'offline' }
  try {
    const series = await dataService.fetchDatasetSeries(entry.id, metric)
    const years = [...new Set(series.flatMap((s) => Object.keys(s.values).map(Number)))].sort((a, b) => a - b)
    if (!years.length) return { unavailable: 'no values' }
    const year = years[years.length - 1]
    const rows = series.filter((s) => Number.isFinite(s.values[year])).map((s) => [s.name, s.values[year]])
    const values = rows.map(([, v]) => v).sort((a, b) => a - b)
    const zeroYears = years.filter((y) => series.every((s) => !s.values[y]))
    return {
      year,
      regions: rows.length,
      min: round(values[0]),
      median: round(values[Math.floor(values.length / 2)]),
      max: round(values[values.length - 1]),
      values: Object.fromEntries(rows.map(([n, v]) => [n, round(v)])),
      ...(zeroYears.length ? { allZeroYears: zeroYears } : {}),
    }
  } catch (e) {
    return { unavailable: e.message.slice(0, 120) }
  }
}

const pending = []
const reviewed = []
const keys = new Set()
for (const entry of catalog.filter(isMappable)) {
  for (const metric of metricsOf(entry)) {
    const key = normalize.decisionKey(entry.id, metric)
    keys.add(key)
    const decision = decisions[key]
    const status = decision ? problemWith(entry, metric, decision) : 'undecided'
    if (!status) {
      reviewed.push({ key, decision })
      continue
    }
    const measure = resolveMeasure(entry, metric)
    const fallback = normalize.resolveMapDecision(entry, metric, entry.level, null)
    pending.push({
      key,
      status,
      signature: normalize.decisionSignature(entry, metric),
      id: entry.id,
      metric,
      name: entry.name,
      ...(entry.originalName && entry.originalName !== entry.name ? { originalName: entry.originalName } : {}),
      ...(entry.category ? { category: entry.category } : {}),
      description: entry.description,
      source: entry.source,
      unit: entry.unit,
      measure,
      level: entry.level,
      years: entry.years.length > 1 ? `${entry.years[0]}–${entry.years[entry.years.length - 1]} (${entry.years.length})` : String(entry.years[0] ?? ''),
      ruleDefault: { rule: fallback.rule, display: fallback.display, normalization: fallback.normalization, why: fallback.reason },
      // What the dataset measures (src/lib/datasetProfile.ts): a decision may only pick among its options.
      profile: { statistic: fallback.profile.statistic, subject: fallback.profile.subject, entity: fallback.profile.entity, universes: fallback.profile.universes, label: fallback.profile.label },
      // The profile's options that this level and these years have denominators for (what a decision may use).
      options: fallback.options.map((o) => o.id).filter((o) => normalize.optionAvailable(o, entry.level, entry.years)),
      ruleOptions: fallback.options.map((o) => o.id),
      ...(decision ? { current: decision } : {}),
    })
  }
}
const orphaned = Object.keys(decisions).filter((k) => !keys.has(k)).sort()

const wantsSamples = !args.has('--check') || args.has('--json') || args.has('--markdown')
if (wantsSamples) for (const p of pending) p.sample = await sampleOf(catalog.find((e) => e.id === p.id), p.metric)

if (args.has('--json')) {
  const out = { decisionsFile: DECISIONS_FILE, pairs: keys.size, reviewed: reviewed.length, pending, orphaned }
  if (args.has('--all')) out.reviewedDecisions = reviewed
  console.log(JSON.stringify(out, null, 2))
} else if (args.has('--markdown')) {
  console.log(`### Map decisions: ${pending.length} pending, ${orphaned.length} orphaned (${reviewed.length}/${keys.size} reviewed)\n`)
  if (pending.length) {
    console.log('Undecided pairs fall back to the rule table until reviewed (run `/review-datasets` in Claude Code).\n')
    console.log('| status | dataset | metric | level | unit | rule default | latest sample (min / median / max) |')
    console.log('|---|---|---|---|---|---|---|')
    for (const p of pending) {
      const s = p.sample && !p.sample.unavailable ? `${p.sample.year}: ${p.sample.min} / ${p.sample.median} / ${p.sample.max}` : (p.sample?.unavailable ?? '')
      const rule = `${p.ruleDefault.display}${p.ruleDefault.normalization !== 'none' ? ` (${p.ruleDefault.normalization})` : ''}`
      console.log(`| ${p.status} | ${p.name} | ${p.metric} | ${p.level} | ${p.unit || '—'} | ${rule} | ${s} |`)
    }
  }
  if (orphaned.length) console.log(`\nOrphaned decisions (no longer in the catalog): ${orphaned.map((k) => `\`${k}\``).join(', ')}`)
} else {
  console.log(`Map decisions: ${reviewed.length} of ${keys.size} mappable dataset×metric pairs reviewed; ${pending.length} pending; ${orphaned.length} orphaned.\n`)
  for (const p of pending) {
    console.log(`[${p.status}] ${p.key}`)
    console.log(`  ${p.name} — ${p.level}, ${p.years}, unit "${p.unit}", measure ${p.measure.kind}/${p.measure.unit || '-'}${p.measure.additive ? ' additive' : ''}`)
    if (p.description) console.log(`  ${p.description.replace(/\s+/g, ' ').slice(0, 200)}`)
    console.log(`  rule default: ${p.ruleDefault.display} ${p.ruleDefault.normalization} (${p.ruleDefault.rule}); options available: ${p.options.join(', ')}`)
    if (p.sample) console.log(`  sample: ${p.sample.unavailable ? `unavailable (${p.sample.unavailable})` : `${p.sample.year}, ${p.sample.regions} regions, min ${p.sample.min}, median ${p.sample.median}, max ${p.sample.max}`}`)
    console.log(`  signature: ${p.signature}\n`)
  }
  if (orphaned.length) console.log(`Orphaned decisions (delete from ${DECISIONS_FILE}):\n${orphaned.map((k) => `  ${k}`).join('\n')}`)
}

if (args.has('--check') && pending.length > 0) process.exit(1)
