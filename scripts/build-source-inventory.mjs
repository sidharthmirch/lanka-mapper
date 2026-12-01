/**
 * Build the source inventory the Sources tab shows: for every upstream source
 * the app draws on, (a) the tables we pulled, (b) the ones we pulled but
 * withhold, purge or flag, and (c) the tables that exist upstream that we did
 * not pull, each with a reason from the vocabulary in src/lib/sourceInventory.ts.
 *
 * Outputs:
 *   src/data/source-inventory.json              one summary row per source (bundled)
 *   public/data/source-inventory/<sourceId>.json per-table detail, fetched on demand
 *
 * Inputs (all committed; the default build is offline and deterministic):
 *   - the catalogue, built by the app's own fetchDatasetCatalog over
 *     public/data/snapshots and public/data/local (scripts/lib/offline-catalog.mjs),
 *     once with the quality register off (to see purged datasets) and once on;
 *   - getNuuuwanSeriesDispositions() / getParseDiagnostics() from that build;
 *   - public/data/snapshots/ldflk-tree.json (the full LDFLK git tree);
 *   - src/data/data-quality.json (reviewed entries);
 *   - src/data/source-notes.json (hand-written descriptions, licences, known
 *     upstream tables and reviewers' decisions; merged, never overwritten);
 *   - scripts/source-inventory/upstream-listings.json (upstream listings,
 *     written only by --refresh-upstream);
 *   - public/data/nada-catalog.json, src/data/denominators.json, the geojson layers.
 *
 * Usage:
 *   npm run build:sources                         # rebuild from committed inputs
 *   npm run build:sources -- --refresh-upstream   # fetch upstream listings first (network, read-only)
 *   node scripts/build-source-inventory.mjs --check [--json]
 *       build in memory and compare with the committed files; exit 1 on errors.
 *       Used by scripts/validate-datasets.mjs. A difference caused only by a
 *       pipeline snapshot refresh (nuuuwan, LDFLK, CBSL) is a warning: the
 *       unattended pipeline cannot rebuild this file. Any other difference,
 *       or a broken invariant, is an error.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { CENSUS_2024_TABLES } from './lib/census-2024-tables.mjs'
import { ROOT, installAdapter, load } from './lib/offline-catalog.mjs'

const args = new Set(process.argv.slice(2))
const REFRESH = args.has('--refresh-upstream')
const CHECK = args.has('--check')
const JSON_OUT = args.has('--json')

const SUMMARY_FILE = 'src/data/source-inventory.json'
const DETAIL_DIR = 'public/data/source-inventory'
const NOTES_FILE = 'src/data/source-notes.json'
const LISTINGS_FILE = 'scripts/source-inventory/upstream-listings.json'
const LDFLK_TREE_FILE = 'public/data/snapshots/ldflk-tree.json'
const NUUUWAN_FILE = 'public/data/snapshots/nuuuwan-all.json'
const CBSL_FILE = 'public/data/snapshots/cbsl-mid-year-population.json'
const SNAPSHOT_MANIFEST = 'public/data/snapshots/manifest.json'
const LOCAL_MANIFEST = 'public/data/local/manifest.json'
const QUALITY_FILE = 'src/data/data-quality.json'
const NADA_FILE = 'public/data/nada-catalog.json'
const DENOMINATORS_FILE = 'src/data/denominators.json'

/** Inputs the unattended pipeline rewrites; a change in them alone only warns in --check. */
const PIPELINE_INPUTS = new Set([LDFLK_TREE_FILE, NUUUWAN_FILE, CBSL_FILE])

const abs = (rel) => path.join(ROOT, rel)
const readJson = (rel) => JSON.parse(fs.readFileSync(abs(rel), 'utf8'))
const readJsonIf = (rel) => (fs.existsSync(abs(rel)) ? readJson(rel) : null)
const pretty = (value) => `${JSON.stringify(value, null, 2)}\n`
const shortHash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16)
const fileHash = (rel) => shortHash(fs.readFileSync(abs(rel)).toString('utf8').replace(/\r\n/g, '\n'))
/** Grouped counts in generated prose ("4,346"), as the app formats counts. */
const fmt = (n) => Number(n).toLocaleString('en-US')
const byTitle = (a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id)

// The TS module imports the summary it describes; give it one on a first build.
if (!fs.existsSync(abs(SUMMARY_FILE))) fs.writeFileSync(abs(SUMMARY_FILE), pretty({ version: 1, generatedFrom: {}, localDatasetSources: {}, sources: [] }))
const inventoryLib = await load('src/lib/sourceInventory.ts')
const { isInventoryReason, countNotPulledByReason } = inventoryLib

// Catalogue (offline), with and without the quality register

const register = await load('src/lib/qualityRegister.ts')
installAdapter({ network: false })
const dataService = await load('src/services/dataService.ts')
register.setQualityRegisterEnabled(false)
const rawCatalog = await dataService.fetchDatasetCatalog({ forceRefresh: true })
register.setQualityRegisterEnabled(true)
const catalog = await dataService.fetchDatasetCatalog({ forceRefresh: true })
if (!catalog.length || !rawCatalog.length) throw new Error('catalogue is empty: are public/data/snapshots and public/data/local present?')
const dispositions = dataService.getNuuuwanSeriesDispositions()
const parseDiagnostics = dataService.getParseDiagnostics()
const shippedById = new Map(catalog.map((e) => [e.id, e]))
const rawById = new Map(rawCatalog.map((e) => [e.id, e]))

const notes = readJson(NOTES_FILE)
const snapshotManifest = readJson(SNAPSHOT_MANIFEST).snapshots

let listings = readJsonIf(LISTINGS_FILE) ?? {}
if (REFRESH) {
  const { refreshUpstreamListings } = await import('./source-inventory/refresh-upstream.mjs')
  listings = await refreshUpstreamListings({ nuuuwanCommit: snapshotManifest['nuuuwan-all.json'].upstreamCommit, dataService, catalog })
  fs.mkdirSync(path.dirname(abs(LISTINGS_FILE)), { recursive: true })
  fs.writeFileSync(abs(LISTINGS_FILE), pretty(listings))
  console.log(`wrote ${LISTINGS_FILE}`)
}
const listing = (name) => (listings[name]?.ok ? listings[name] : null)

const quality = readJson(QUALITY_FILE)
const qualityEntries = quality.entries ?? []

// Shared helpers

const yearSpan = (years) => (years?.length ? { first: Math.min(...years), last: Math.max(...years), count: new Set(years).size } : undefined)

/** Where a catalogue dataset is offered (src/app/HomePage.tsx: map = hasGeo, plots = hasTime, table = all). */
function surfacesOf(entry) {
  return [...(entry.hasGeo ? ['map'] : []), ...(entry.hasTime ? ['plots'] : []), 'table']
}

const QUALITY_REASON = {
  'dead-series': 'no-usable-values',
  'constant-series': 'no-usable-values',
  'placeholder-zero': 'no-usable-values',
  'duplicate-series': 'duplicate-of',
}
function qualityReason(e) {
  if (e.action === 'note') return 'quality-note'
  if (/no numbers to map or plot/i.test(e.evidence)) return 'non-numeric'
  return QUALITY_REASON[e.kind] ?? 'failed-quality-audit'
}

const qualityId = (e) => ['quality', e.datasetId, e.metric, e.region, e.year, e.untilYear, e.kind].filter((v) => v !== undefined && v !== '').join(':')

function qualityWithheld(e) {
  const dataset = rawById.get(e.datasetId)
  return {
    id: qualityId(e),
    title: dataset?.name ?? e.datasetId,
    datasetId: e.datasetId,
    action: e.action,
    kind: e.kind,
    ...(e.metric ? { metric: e.metric } : {}),
    ...(e.region ? { region: e.region } : {}),
    ...(e.year !== undefined ? { year: e.year } : {}),
    ...(e.untilYear !== undefined ? { untilYear: e.untilYear } : {}),
    ...(e.duplicateOf ? { duplicateOf: e.duplicateOf } : {}),
    reason: qualityReason(e),
    explanation: e.evidence,
    reviewedAt: e.reviewedAt,
  }
}

/** Datasets whose quality-register entries belong to `sourceOf(datasetId) === sourceId`. */
function qualityFor(sourceId) {
  return qualityEntries.filter((e) => sourceOfDataset(e.datasetId) === sourceId).map(qualityWithheld)
}

function sourceOfDataset(datasetId) {
  if (datasetId.startsWith('ldflk-')) return 'ldflk'
  if (datasetId.startsWith('nuuuwan-group-')) return 'nuuuwan'
  return notes.localDatasetSources[datasetId] ?? null
}

function curatedNotPulled(sourceId) {
  return (notes.notPulled?.[sourceId] ?? []).map((e) => ({ ...e }))
}

// LDFLK

function buildLdflk() {
  const tree = readJson(LDFLK_TREE_FILE)
  const blobs = tree.tree.filter((e) => e.type === 'blob').map((e) => e.path)
  const STAT = /^data\/statistics\/(\d{4})\/(.+)\/data\.json$/
  const paths = blobs.map((p) => p.match(STAT)).filter(Boolean).map((m) => ({ year: Number(m[1]), path: m[2], file: m[0] }))
  const ldflk = rawCatalog.filter((e) => e.source === 'ldflk')
  const pathsOf = (entry) => paths.filter((p) => entry.years.includes(p.year) && p.path === (entry.yearPaths?.[p.year] ?? entry.path))

  const pulled = []
  const claimed = new Set()
  for (const raw of ldflk) {
    const files = pathsOf(raw)
    files.forEach((f) => claimed.add(f.file))
    const shipped = shippedById.get(raw.id)
    if (!shipped) continue // purged: listed under withheld
    pulled.push({
      id: raw.id,
      title: shipped.name,
      datasetId: raw.id,
      level: shipped.level,
      years: yearSpan(shipped.years),
      upstream: { repo: 'LDFLK/datasets', id: `data/statistics/<year>/${shipped.path}/data.json`, url: `https://github.com/LDFLK/datasets/tree/main/data/statistics/${shipped.years.at(-1)}/${encodeURI(shipped.path)}`, paths: files.map((f) => ({ year: f.year, path: f.file })) },
      appearsIn: surfacesOf(shipped),
      ...(files.length > 1 ? { rows: files.length, rowsLabel: 'yearly files' } : {}),
    })
  }
  const unclaimed = paths.filter((p) => !claimed.has(p.file))
  if (unclaimed.length) throw new Error(`LDFLK: ${unclaimed.length} data.json file(s) not mapped to a catalogue dataset, e.g. ${unclaimed[0].file}`)

  const withheld = qualityFor('ldflk').map((w) => {
    const raw = rawById.get(w.datasetId)
    return w.action === 'purge' && raw ? { ...w, items: pathsOf(raw).map((f) => f.file) } : w
  })
  const drops = listing('ldflkParseDrops')?.drops ?? {}
  for (const [key, d] of Object.entries(drops)) {
    const m = key.match(/^(.*?)[:@#|]?(\d{4})$/)
    const entry = rawCatalog.find((e) => e.source === 'ldflk' && key.includes(e.path))
    for (const [kind, items] of [['totals-row', d.totals], ['unrecognised-label', d.dropped]]) {
      if (!items?.length) continue
      withheld.push({
        id: `parse:${key}:${kind}`,
        title: entry?.name ?? key,
        ...(entry ? { datasetId: entry.id } : {}),
        action: 'parse-drop',
        kind,
        ...(m ? { year: Number(m[2]) } : {}),
        items,
        reason: 'not-a-region',
        explanation: kind === 'totals-row'
          ? 'Totals rows are left out so they are not drawn or added up as a region.'
          : 'Labels that are not a district or province are left off the map.',
      })
    }
  }

  // Everything else in the tree that is data, not repository infrastructure.
  const RULE = { file: 'src/services/dataService.ts', name: 'fetchLdfCatalog: only data/statistics/<year>/<path>/data.json' }
  const SUPPORT = /\/(metadata\.json|README\.md)$|^data\/statistics\/data_hierarchy_\d{4}\.yaml$|\.yaml$/
  const notPulled = []
  const groups = new Map()
  const others = blobs.filter((p) => p.startsWith('data/') && !STAT.test(p) && !SUPPORT.test(p))
  for (const p of others) {
    let groupKey = null
    if (p.startsWith('data/people/profiles/')) groupKey = 'data/people/profiles'
    else if (p.startsWith('data/people/images/')) groupKey = 'data/people/images'
    else if (/^data\/reports\/[^/]+\/.+\/images\//.test(p)) groupKey = p.replace(/\/images\/[^/]+$/, '/images')
    if (groupKey) {
      groups.set(groupKey, [...(groups.get(groupKey) ?? []), p])
      continue
    }
    const ext = path.extname(p).toLowerCase()
    notPulled.push({
      id: p,
      title: path.basename(p, ext).replace(/[_-]+/g, ' '),
      upstream: { repo: 'LDFLK/datasets', id: p, url: `https://github.com/LDFLK/datasets/blob/main/${encodeURI(p)}` },
      ...(ext === '.pdf'
        ? { reason: 'unparseable-format', explanation: 'A PDF report. Lanka Data Foundation also publishes the tables taken from its reports, and those are shown here.' }
        : { reason: 'not-yet-reviewed', explanation: `A ${ext.slice(1).toUpperCase()} file kept outside the collection's statistics tables, which are the only part this site reads.` }),
      rule: RULE,
    })
  }
  for (const [groupKey, files] of groups) {
    const images = files.every((f) => /\.(png|jpe?g|gif|webp)$/i.test(f))
    notPulled.push({
      id: groupKey,
      title: groupKey === 'data/people/profiles' ? 'People profiles (ministers and officials)' : groupKey === 'data/people/images' ? 'People photographs' : `Report images: ${groupKey.split('/').slice(2, -1).join(' ')}`,
      upstream: { repo: 'LDFLK/datasets', id: `${groupKey}/`, url: `https://github.com/LDFLK/datasets/tree/main/${encodeURI(groupKey)}` },
      count: images ? files.length : new Set(files.map((f) => path.dirname(f))).size,
      ...(images
        ? { reason: 'non-numeric', explanation: 'Images, with no figures.' }
        : { reason: 'not-yet-reviewed', explanation: 'One profile per person, not statistical tables. They sit outside the statistics tables, so the site does not read them.' }),
      rule: RULE,
    })
  }
  const infra = blobs.filter((p) => !p.startsWith('data/')).length
  const dropsChecked = listing('ldflkParseDrops')
  const dropsNote = dropsChecked
    ? ` Parser drops (totals rows, unrecognised region labels) were checked on ${dropsChecked.fetchedAt.slice(0, 10)} by parsing every year of the district and province tables with the app's rules: ${Object.keys(drops).length ? `${Object.keys(drops).length} table-year(s) drop rows, listed under withheld` : 'none found'}.`
    : ' Parser drops in the per-year tables need the network and were not checked (run with --refresh-upstream).'
  const removed = ldflk.length - pulled.length
  return {
    pulled, withheld, notPulled,
    upstreamListing: tree.truncated ? 'partial' : 'complete',
    listingNote: `The site reads Lanka Data Foundation's whole collection every day. Every statistics table in it is used: ${fmt(paths.length)} yearly files make ${fmt(ldflk.length)} tables${removed ? `, of which ${fmt(removed)} ${removed === 1 ? 'was' : 'were'} removed after review` : ''}. Its other data files are listed under Left out.`,
    listingDetail: `The full git tree of LDFLK/datasets@main (${fmt(blobs.length)} files, not truncated) is snapshotted daily. Every data/statistics/<year>/<path>/data.json is in the catalog (${paths.length} files merged into ${ldflk.length} datasets across years and renames); the not-pulled list is every other data file. ${infra} repository files outside data/ (website, scripts, workflows) and metadata/hierarchy files are not tables and are not listed.${dropsNote}`,
    listingAsOf: snapshotManifest['ldflk-tree.json']?.upstreamCommittedAt ?? null,
  }
}

// nuuuwan

function sanitizeCategory(raw) {
  const t = String(raw ?? '').replace(/\s+/g, ' ').trim()
  return !t || t === '()' || t === '(' || t === ')' ? 'Uncategorized' : t
}

const NUUUWAN_DROP_REASON = {
  'no-numeric-values': ['no-usable-values', 'It has no figure with a year.'],
  'placeholder-zeros-only': ['no-usable-values', 'It has only zeros, which the source uses for "not yet collected".'],
  'no-complete-year': ['no-usable-values', 'Its monthly or quarterly figures never cover a full year, so no yearly figure can be formed.'],
  'unusable-name': ['no-usable-values', 'The series has no name.'],
  'measure-conflict': ['not-yet-reviewed', 'Its figures come in units that cannot be combined with the rest of its topic.'],
}

/** A Lanka Data Search source id ("cbsl") as its publisher's name. */
function nuuuwanPublisher(sourceId) {
  return notes.publishers.find((p) => p.nuuuwan?.includes(sourceId))?.name ?? sourceId.toUpperCase()
}
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`

function buildNuuuwan() {
  const raw = readJson(NUUUWAN_FILE)
  const meta = new Map()
  for (const s of raw) {
    const sourceId = String(s.source_id ?? 'nuuuwan').toLowerCase()
    const category = sanitizeCategory(s.category)
    const subCategory = String(s.sub_category ?? '').trim()
    meta.set(`nuuuwan:${sourceId}:${category}:${subCategory}`, { sourceId, category: String(s.category ?? '').trim(), subCategory })
  }
  const missing = Object.keys(dispositions).filter((k) => !meta.has(k))
  if (missing.length) throw new Error(`nuuuwan: ${missing.length} disposition key(s) not in the snapshot, e.g. ${missing[0]}`)

  const membersByGroup = new Map()
  for (const [key, d] of Object.entries(dispositions)) for (const g of d.groups) membersByGroup.set(g, [...(membersByGroup.get(g) ?? []), key])
  const groupOfPath = (p) => decodeURIComponent(p.replace(/^nuuuwan-group:/, ''))
  const datasetOfGroup = new Map(rawCatalog.filter((e) => e.source === 'nuuuwan').map((e) => [groupOfPath(e.path), e]))

  const pulled = []
  for (const raw of rawCatalog.filter((e) => e.source === 'nuuuwan')) {
    const shipped = shippedById.get(raw.id)
    if (!shipped) continue
    const groupKey = groupOfPath(raw.path)
    const members = (membersByGroup.get(groupKey) ?? []).map((k) => meta.get(k))
    if (!members.length) throw new Error(`nuuuwan: group ${groupKey} has no member series`)
    pulled.push({
      id: raw.id,
      title: shipped.name,
      datasetId: raw.id,
      level: shipped.level,
      years: yearSpan(shipped.years),
      rows: members.length,
      rowsLabel: 'series',
      upstream: { repo: 'nuuuwan/lanka_data_timeseries', id: `all.json ${members[0].sourceId} / ${members[0].category}`, series: [...new Set(members.map((m) => m.subCategory))].sort() },
      appearsIn: surfacesOf(shipped),
    })
  }

  const withheld = qualityFor('nuuuwan')
  for (const [key, d] of Object.entries(parseDiagnostics)) {
    if (!key.startsWith('nuuuwan:') || !d.placeholderZeros?.length) continue
    const groups = dispositions[key]?.groups ?? []
    if (!groups.length) continue // the whole series was zeros: listed under not pulled
    const dataset = datasetOfGroup.get(groups[0])
    const m = meta.get(key)
    const periods = [...d.placeholderZeros].sort()
    withheld.push({
      id: `placeholder:${key}`,
      title: `${dataset?.name ?? groups[0]}: ${m?.subCategory ?? key}`,
      ...(dataset ? { datasetId: dataset.id } : {}),
      action: 'parse-drop',
      kind: 'placeholder-zero',
      year: Number(periods[0].slice(0, 4)),
      untilYear: Number(periods.at(-1).slice(0, 4)),
      items: periods,
      reason: 'no-usable-values',
      explanation: `${periods.length === 1 ? `A zero at the start (${periods[0]}) is` : `${fmt(periods.length)} zeros at the start (${periods[0]} to ${periods.at(-1)}) are`} read as "not yet collected" and left out; the later figures are shown.`,
    })
  }

  const RULE = { file: 'src/services/dataService.ts', name: 'fetchNuuuwanGroups' }
  const notPulled = []
  for (const [key, d] of Object.entries(dispositions)) {
    if (d.groups.length) continue
    const m = meta.get(key)
    const [rule, count] = Object.entries(d.dropped).sort((a, b) => b[1] - a[1])[0] ?? ['measure-conflict', d.rows]
    const [reason, explanation] = NUUUWAN_DROP_REASON[rule]
    notPulled.push({
      id: key,
      title: m.subCategory || '(no name)',
      upstream: { repo: 'nuuuwan/lanka_data_timeseries', id: `all.json ${m.sourceId} / ${m.category} / ${m.subCategory}` },
      reason,
      explanation: `${nuuuwanPublisher(m.sourceId)}, under "${m.category}". ${explanation}`,
      rule: { ...RULE, name: `${RULE.name}: ${rule}` },
      ...(d.rows > 1 ? { count: d.rows } : count > 1 ? { count } : {}),
      hints: ['National figures only'],
    })
  }
  const snapshotDropped = listing('nuuuwanDropped')
  const manifestEntry = snapshotManifest['nuuuwan-all.json']
  const droppedCount = manifestEntry?.droppedRecords ?? 0
  const sameCommit = snapshotDropped && snapshotDropped.commit === manifestEntry?.upstreamCommit
  if (sameCommit) {
    const seen = new Map()
    for (const s of snapshotDropped.dropped) {
      const key = `nuuuwan:${s.sourceId}:${sanitizeCategory(s.category)}:${s.subCategory}`
      const prev = seen.get(key)
      if (prev) { prev.count = (prev.count ?? 1) + 1; continue }
      const entry = {
        id: `snapshot-dropped:${key}`,
        title: s.subCategory || '(no name)',
        upstream: { repo: 'nuuuwan/lanka_data_timeseries', id: `all.json ${s.sourceId} / ${s.category} / ${s.subCategory}` },
        reason: 'no-usable-values',
        explanation: `${nuuuwanPublisher(s.sourceId)}, under "${s.category}". ${s.points ? `It lists ${plural(s.points, 'period', 'periods')} but no figure with a year` : 'It lists no figures'}, so it is left out.`,
        rule: { file: 'scripts/pipeline/snapshot-catalogs.mjs', name: 'usablePoint' },
      }
      seen.set(key, entry)
      notPulled.push(entry)
    }
  }
  const counts = Object.values(dispositions).reduce((a, d) => a + d.rows, 0)
  // One number for what is left out: series, not list rows (a repeated name is one row with a count).
  const leftSeries = notPulled.reduce((a, e) => a + (e.count ?? 1), 0)
  const listed = sameCommit || droppedCount === 0
  return {
    pulled, withheld, notPulled,
    upstreamListing: listed ? 'complete' : 'partial',
    listingNote: `Lanka Data Search's index lists ${fmt(counts + droppedCount)} series, and the site reads every one. ${listed
      ? `${fmt(notPulled.length)} are left out, each with its reason${leftSeries !== notPulled.length ? ` (${fmt(leftSeries)} series: a name that appears more than once is listed once)` : ''}.`
      : `${plural(droppedCount, 'series has', 'series have')} no usable figures and are counted but not yet listed.`}`,
    listingDetail: `all.json is the repository's complete series index (${fmt(counts + droppedCount)} rows at commit ${String(manifestEntry?.upstreamCommit).slice(0, 7)}). Not pulled = rows the catalogue grouping leaves out (rule named per entry)${sameCommit ? ` plus the ${droppedCount} rows the snapshot drops for having no usable point (listed from the upstream file at the same commit)` : droppedCount ? `; the ${droppedCount} rows the snapshot drops for having no usable point are counted but not listed until npm run build:sources -- --refresh-upstream is run` : ''}.`,
    listingAsOf: manifestEntry?.upstreamCommittedAt ?? null,
  }
}

// Curated local datasets (data.gov.lk, CBSL ESS 2.13, DCS census)

const localManifest = readJson(LOCAL_MANIFEST)

function localPulled(sourceId) {
  return localManifest
    .filter((m) => notes.localDatasetSources[m.id] === sourceId && shippedById.has(m.id))
    .map((m) => {
      const shipped = shippedById.get(m.id)
      const data = readJsonIf(`public/data/local/${m.id}.json`)
      const rows = data ? Object.values(data.valuesByLocation).reduce((a, byYear) => a + Object.keys(byYear).length, 0) : undefined
      return {
        id: m.id,
        title: shipped.name,
        datasetId: m.id,
        level: shipped.level,
        years: yearSpan(shipped.years),
        ...(rows !== undefined ? { rows, rowsLabel: 'region-years' } : {}),
        upstream: { repo: m.citation, id: m.citationUrl ?? m.citation, ...(m.citationUrl ? { url: m.citationUrl } : {}) },
        appearsIn: [...surfacesOf(shipped), ...(m.id === 'population-by-district-census' ? ['denominator'] : [])],
      }
    })
}

function buildDataGovLk() {
  const ckan = listing('dataGovLk')
  const pulled = localPulled('data-gov-lk')
  const notPulled = curatedNotPulled('data-gov-lk')
  if (ckan) {
    const used = new Set(localManifest.map((m) => m.citationUrl?.match(/data\.gov\.lk\/dataset\/([^/?#]+)/)?.[1]).filter(Boolean))
    for (const name of ckan.packages.filter((p) => !used.has(p))) {
      notPulled.push({ id: name, title: name.replace(/-/g, ' '), upstream: { repo: 'data.gov.lk', id: name, url: `https://data.gov.lk/dataset/${name}` }, reason: 'not-yet-reviewed', explanation: 'Listed on data.gov.lk; not yet checked for use here.', ...(/district|province/i.test(name) ? { hints: ['The title names districts or provinces'] } : {}) })
    }
  }
  const error = listings.dataGovLk?.error
  return {
    pulled, withheld: qualityFor('data-gov-lk'), notPulled,
    upstreamListing: ckan ? 'complete' : 'unavailable',
    listingNote: ckan
      ? `All ${fmt(ckan.packages.length)} datasets on data.gov.lk were listed; every one the site does not use is under Left out.`
      : "data.gov.lk's list of datasets could not be read safely, because the site's security certificate has expired. Only tables known from other documents are listed under Left out.",
    listingDetail: ckan
      ? `CKAN package_list (${ckan.packages.length} datasets) fetched ${ckan.fetchedAt.slice(0, 10)}; not pulled = every package we do not cite.`
      : `The catalog could not be listed${error ? ` (last attempt ${listings.dataGovLk.fetchedAt.slice(0, 10)}: ${error})` : ''}; TLS verification is not bypassed for listings.`,
    listingAsOf: ckan?.fetchedAt ?? null,
  }
}

function buildCbslEss() {
  const ess = listing('cbslEss')
  const cbsl = readJson(CBSL_FILE)
  const pulled = [
    {
      id: 'table-3.21',
      title: `Table 3.21 Mid Year Population by Province and District (ESS ${cbsl.edition})`,
      level: 'district',
      years: yearSpan(cbsl.years),
      rows: Object.values(cbsl.districts).reduce((a, byYear) => a + Object.keys(byYear).length, 0),
      rowsLabel: 'region-years',
      upstream: { repo: 'cbsl.gov.lk', id: `ess_${cbsl.edition}_table3.21_e.xlsx`, url: cbsl.url },
      appearsIn: ['denominator'],
      note: 'Not shown as a table of its own: it is used to work out rates per person.',
    },
    ...localPulled('cbsl-ess'),
  ]
  const withheld = [
    ...qualityFor('cbsl-ess'),
    ...(cbsl.sourceIssues?.length ? [{
      id: 'table-3.21:province-rows',
      title: 'Table 3.21 published province rows',
      action: 'parse-drop',
      kind: 'province-rows-not-used',
      items: cbsl.sourceIssues,
      reason: 'failed-quality-audit',
      explanation: 'Some published province figures do not equal the sum of their districts, so province figures are added up from the districts instead.',
    }] : []),
  ]
  const notPulled = curatedNotPulled('cbsl-ess')
  if (ess) {
    // Table 3.21 follows the listed edition (the pipeline snapshots it daily);
    // Table 2.13 (poverty by district) is pinned in build-local-datasets.mjs.
    const POVERTY_EDITION = '2026'
    const pulledIn = (edition, number) => (number === '3.21') || (number === '2.13' && edition === POVERTY_EDITION)
    for (const ch of ess.chapters) {
      for (const t of ch.tables) {
        if (pulledIn(String(ess.edition), t.number)) continue
        const newerOfPulled = t.number === '2.13'
        const regional = /district|province|provincial/i.test(t.title)
        notPulled.push({
          id: `ess-${ess.edition}-table-${t.number}`,
          title: `Table ${t.number} ${t.title}`,
          upstream: { repo: 'cbsl.gov.lk', id: `ESS ${ess.edition} Table ${t.number} (chapter ${ch.chapter}: ${ch.title})`, url: t.url },
          reason: 'not-yet-reviewed',
          explanation: newerOfPulled
            ? `The ${ess.edition} edition of poverty by district, which is shown from the ${POVERTY_EDITION} edition; not yet updated.`
            : `A table in the ${ess.edition} edition, not yet checked for use here.`,
          ...(regional ? { hints: ['The title names districts or provinces'] } : {}),
        })
      }
    }
  }
  return {
    pulled, withheld, notPulled,
    upstreamListing: ess ? 'partial' : 'unavailable',
    listingNote: ess
      ? `All ${fmt(ess.chapters.reduce((a, c) => a + c.tables.length, 0))} tables in chapters 1-8 of the ${ess.edition} edition were listed. Earlier editions and the Key Economic Indicators page were not, and other Central Bank series reach the site through Lanka Data Search.`
      : 'The list of tables has not been read. Only tables known from other documents are listed under Left out.',
    listingDetail: ess
      ? `Tables of the ${ess.edition} edition listed from chapter pages 1-8 (fetched ${ess.fetchedAt.slice(0, 10)}).`
      : 'No listing snapshot: run npm run build:sources -- --refresh-upstream.',
    listingAsOf: ess?.fetchedAt ?? null,
  }
}

function buildCensus() {
  const pulled = localPulled('dcs-census')
  // The parts of the census population dataset that come from each census table.
  const notPulled = curatedNotPulled('dcs-census')
  const c24 = listing('census2024')
  const c01 = listing('census2001')
  const USED_2024 = new Set([
    'final-report-tables/chapter-3/3.3-Population-and-Average-Annual-Growth-Rate-by-District-Census-Years-1981-2024',
    ...Object.values(CENSUS_2024_TABLES).map((folder) => `final-report-tables/${folder}`),
  ])
  const USED_2001 = new Set(['district-age-distribution'])
  for (const [l, used, label] of [[c24, USED_2024, '2024'], [c01, USED_2001, '2001']]) {
    if (!l) continue
    for (const t of l.tables) {
      if (used.has(t.folder)) continue
      const gnd = t.files.some((f) => /gnd/i.test(f))
      const tableName = t.folder.split('/').pop().replace(/-/g, ' ')
      notPulled.push({
        id: `census-${label}:${t.folder}`,
        title: `Census ${label}: ${tableName}`,
        upstream: { repo: l.repo, id: `data/${t.folder}`, url: `https://github.com/${l.repo}/tree/${l.sha}/data/${encodeURI(t.folder)}` },
        reason: 'not-yet-reviewed',
        explanation: `A Census ${label} table, not yet checked for use here.`,
        ...(/district|province/i.test(t.folder) || gnd ? { hints: [/district|province/i.test(t.folder) ? 'The title names districts or provinces' : 'Has figures for Grama Niladhari divisions, which could be added up by district'] } : {}),
      })
    }
  }
  return {
    pulled, withheld: qualityFor('dcs-census'), notPulled,
    upstreamListing: c24 && c01 ? 'partial' : 'unavailable',
    listingNote: c24 && c01
      ? `All ${fmt(c24.tables.length)} Census 2024 tables and ${fmt(c01.tables.length)} Census 2001 tables in the typed-up copies were listed. The copies hold only part of the census reports, and the Dept. of Census & Statistics' own list of publications was not checked.`
      : 'The list of census tables has not been read.',
    listingDetail: c24 && c01
      ? `Table folders of nuuuwan/lk_census_2024 and nuuuwan/lk_census_2001 listed from their git trees (fetched ${c24.fetchedAt.slice(0, 10)}); statistics.gov.lk was not enumerated.`
      : 'No listing snapshot: run npm run build:sources -- --refresh-upstream.',
    listingAsOf: c24?.fetchedAt ?? null,
  }
}

// Derived and non-catalogue sources

function buildDenominators() {
  const d = readJson(DENOMINATORS_FILE)
  const yearsOf = (byRegion) => Object.values(byRegion ?? {}).flatMap((v) => Object.keys(v.values ?? v).filter((k) => /^\d{4}$/.test(k)).map(Number))
  const pulled = []
  for (const level of ['district', 'province']) {
    const pop = d.population?.[level] ?? {}
    pulled.push({
      id: `population-${level}`,
      title: `Resident population by ${level}, every year`,
      level,
      years: yearSpan(yearsOf(pop)),
      rows: Object.values(pop).reduce((a, v) => a + Object.keys(v.values ?? v).length, 0),
      upstream: { repo: 'src/data/denominators.json', id: `population.${level}` },
      rowsLabel: 'region-years',
      appearsIn: ['denominator'],
      inputs: ['dcs-census/population-by-district-census', 'cbsl-ess/table-3.21', 'nuuuwan/mid-year-population (older CBSL series)'],
      note: 'Census counts in census years; between them, the official mid-year estimates, adjusted so they agree with the census on either side; where there is no estimate, the region\'s share of its province or of the country, carried between censuses.',
      detail: d.provenance?.population?.precedence,
    })
    const areas = Object.entries(d.area?.[level] ?? {})
    const fromBoundary = areas.filter(([, v]) => v.basis === 'geodesic').map(([name]) => name)
    const official = areas.length - fromBoundary.length
    const areaNote = level === 'district'
      ? `The official land area (inland water excluded) from the Dept. of Census & Statistics Statistical Abstract, Table 1.1, for ${fmt(official)} of ${fmt(areas.length)} districts.${fromBoundary.length ? ` ${fromBoundary.join(' and ')} use${fromBoundary.length === 1 ? 's' : ''} the area of the map boundary, which is within 1% of the official figure.` : ''}`
      : 'The sum of its districts\' land areas.'
    pulled.push({
      id: `area-${level}`,
      title: `Land area by ${level}`,
      level,
      rows: areas.length,
      rowsLabel: `${level === 'district' ? 'districts' : 'provinces'}`,
      upstream: { repo: 'src/data/denominators.json', id: `area.${level}` },
      appearsIn: ['denominator'],
      note: areaNote,
      detail: `${d.provenance?.area?.method ?? ''} ${d.provenance?.area?.official ?? ''}`.trim(),
    })
  }
  return {
    pulled, withheld: [], notPulled: curatedNotPulled('denominators'),
    upstreamListing: 'partial',
    listingNote: notes.listingNotes.denominators,
    listingDetail: notes.listingDetails.denominators,
    listingAsOf: null,
  }
}

function buildCeb() {
  return {
    pulled: [{ id: 'load-curve', title: 'Generation mix by source (latest 15-minute readings)', level: 'national', upstream: { repo: 'edlcare.edl.lk', id: 'api/gensum/load-curve', url: 'https://edlcare.edl.lk/gensum' }, appearsIn: ['live-panel'], note: 'Read again every 3 hours.', detail: 'public/data/ceb-generation.json' }],
    withheld: [], notPulled: curatedNotPulled('ceb'),
    upstreamListing: 'unavailable',
    listingNote: notes.listingNotes.ceb,
    listingDetail: notes.listingDetails.ceb,
    listingAsOf: null,
  }
}

function buildNada() {
  const nada = readJson(NADA_FILE)
  const years = nada.studies.flatMap((s) => [s.year_start, s.year_end]).filter(Boolean).map(Number)
  return {
    pulled: [{ id: 'study-catalogue', title: 'List of studies (title, producer, years, link)', level: 'national', years: yearSpan(years), rows: nada.studies.length, rowsLabel: 'studies', upstream: { repo: 'nada.statistics.gov.lk', id: 'api/catalog/search', url: 'https://nada.statistics.gov.lk/index.php/catalog' }, appearsIn: ['archive'] }],
    withheld: [],
    notPulled: curatedNotPulled('nada').map((e) => (e.id === 'study-data-files' ? { ...e, count: nada.studies.length } : e)),
    upstreamListing: 'complete',
    listingNote: `The archive's whole list of ${fmt(nada.studies.length)} studies was read.`,
    listingDetail: `The catalog search API was asked for 2000 studies per page and returned ${nada.studies.length}, fewer than the page size, so the study list is complete as of ${String(nada.fetchedAt).slice(0, 10)}.`,
    listingAsOf: nada.fetchedAt ?? null,
  }
}

function buildMapLayers() {
  const layer = (file) => JSON.parse(fs.readFileSync(abs(`public/data/${file}`), 'utf8')).features.length
  const areas = Object.values(readJson(DENOMINATORS_FILE).area?.district ?? {})
  const officialAreas = areas.filter((a) => a.basis === 'official').length
  const ROWS_LABEL = { polygon: 'shapes', line: 'lines', point: 'points' }
  const pulled = [
    ['sri-lanka-districts.geojson', 'District boundaries', 'polygon', `Used to draw the map. Rates per km² use the official land area for ${officialAreas} of ${areas.length} districts${officialAreas < areas.length ? `, and the area of these shapes for the other ${areas.length - officialAreas}, where it is within 1% of the official figure` : ''} (see Population and land area, for rates). Where these boundaries were first obtained is not recorded.`, ['map'], 'Origin not recorded in the repository (KML-derived properties, first committed with the project baseline).'],
    ['sri-lanka-provinces.geojson', 'Province boundaries, joined from the districts', 'polygon', 'Used to draw the map of provinces.', ['map'], 'Built by scripts/build-province-geojson.mjs.'],
    ['sri-lanka-cities.geojson', 'Local government areas (municipal, urban and divisional councils)', 'polygon', "From Lanka Data Search's boundary files.", ['overlay'], 'nuuuwan/lk_admin_regions e2_tiny lgs.geojson.'],
    ['sri-lanka-rivers.geojson', 'Rivers: 23 named main rivers, 64 other named rivers, 161 unnamed channels', 'line', "Survey Department of Sri Lanka, 1:250,000, with each named river traced into one line.", ['overlay'], 'RapidSL 1:250k via nuuuwan/rivers_lk, traced into main stems (docs/cartography/river-sources.md).'],
    ['sri-lanka-basins.geojson', 'River basins, one per river mouth', 'polygon', 'HydroSHEDS © World Wildlife Fund, Inc., joined so each river mouth has one basin; names from the Irrigation Department of Sri Lanka basin list (55 of 103).', ['overlay'], 'HydroBASINS v1c level 12, merged by outlet.'],
    ['sri-lanka-grid.geojson', 'Transmission grid', 'line', 'Power lines from OpenStreetMap.', ['overlay'], 'OpenStreetMap power=line and minor_line via Overpass.'],
    ['sri-lanka-power-plants.geojson', 'Power plants', 'point', 'Plants listed by the Ceylon Electricity Board and others, placed from OpenStreetMap or by their town. 91 plants link to their Global Energy Monitor wiki page; the rest link to a wiki search.', ['overlay'], 'CSE-listed plants from a power-map artefact, OpenStreetMap coordinates and town-level geocoded CEB plants; wiki links in src/data/gem-wiki-links.json, matched 2026-11-25.', { label: 'Global Energy Monitor wiki', url: 'https://www.gem.wiki/' }],
  ].map(([file, title, level, note, appearsIn, detail, link]) => ({ id: file, title, level, rows: layer(file), rowsLabel: ROWS_LABEL[level], upstream: { repo: 'public/data', id: file }, appearsIn, note, detail, ...(link ? { link } : {}) }))
  const notPulled = curatedNotPulled('map-layers')
  const admin = listing('adminRegions')
  if (admin) {
    const USED = new Set(['data/geo/geojson/e2_tiny/lgs.geojson'])
    // Read by build-cities-geojson.mjs only to stamp each LG area with its parent district / province.
    const PARENTS = new Set(['data/geo/geojson/e2_tiny/districts.geojson', 'data/geo/geojson/e2_tiny/provinces.geojson'])
    for (const p of admin.layers.filter((l) => !USED.has(l))) {
      const [, , , resolution, file] = p.split('/')
      notPulled.push({
        id: `lk_admin_regions:${p}`,
        title: `${file.replace('.geojson', '')} (${resolution})`,
        upstream: { repo: admin.repo, id: p, url: `https://github.com/${admin.repo}/blob/${admin.sha}/${p}` },
        ...(PARENTS.has(p)
          ? { reason: 'duplicate-of', explanation: "Used only to record which district and province each local-government area is in; the map draws the site's own district and province boundaries.", rule: { file: 'scripts/build-cities-geojson.mjs', name: 'parent district and province lookup' } }
          : { reason: 'not-yet-reviewed', explanation: 'A boundary file from Lanka Data Search, not yet checked for use here. Only the local-government areas are used.' }),
      })
    }
  }
  return {
    pulled, withheld: [], notPulled,
    upstreamListing: 'partial',
    listingNote: notes.listingNotes['map-layers'],
    listingDetail: `${notes.listingDetails['map-layers']}${admin ? ` lk_admin_regions listed ${admin.fetchedAt.slice(0, 10)} (${admin.layers.length} layers).` : ''}`,
    listingAsOf: admin?.fetchedAt ?? null,
  }
}

// Assemble

const BUILDERS = {
  ldflk: buildLdflk,
  nuuuwan: buildNuuuwan,
  'data-gov-lk': buildDataGovLk,
  'cbsl-ess': buildCbslEss,
  'dcs-census': buildCensus,
  denominators: buildDenominators,
  ceb: buildCeb,
  nada: buildNada,
  'map-layers': buildMapLayers,
}

const errors = []
const warnings = []

function licenceOf(id, meta) {
  const repoOf = { ldflk: 'LDFLK/datasets', nuuuwan: 'nuuuwan/lanka_data_timeseries' }[id]
  const fetched = repoOf ? listing('licences')?.repos?.[repoOf] : null
  if (fetched?.spdx && fetched.spdx !== 'NOASSERTION') return { ...meta.licence, label: fetched.spdx, ...(fetched.url ? { url: fetched.url } : {}) }
  if (fetched && !fetched.spdx && fetched.error) return { ...meta.licence, basis: `${meta.licence.basis}; GitHub license API: ${fetched.error}` }
  return meta.licence
}

function applyDecisions(sourceId, notPulled) {
  for (const [key, decision] of Object.entries(notes.decisions ?? {})) {
    const [sid, ...rest] = key.split('/')
    if (sid !== sourceId) continue
    const entry = notPulled.find((e) => e.id === rest.join('/'))
    if (!entry) { errors.push(`source-notes decisions: ${key} matches no not-pulled entry`); continue }
    Object.assign(entry, { reason: decision.reason, explanation: decision.explanation, decidedAt: decision.decidedAt })
  }
  return notPulled
}

const summarySources = []
const details = {}
for (const [id, build] of Object.entries(BUILDERS)) {
  const meta = notes.sources[id]
  if (!meta) throw new Error(`source-notes.json has no entry for source ${id}`)
  const part = build()
  const detail = {
    sourceId: id,
    pulled: [...part.pulled].sort(byTitle),
    withheld: [...part.withheld].sort((a, b) => byTitle(a, b)),
    notPulled: applyDecisions(id, part.notPulled).sort(byTitle),
  }
  for (const bucket of ['pulled', 'withheld', 'notPulled']) {
    const ids = detail[bucket].map((e) => e.id)
    const dup = ids.find((x, i) => ids.indexOf(x) !== i)
    if (dup) errors.push(`${id}.${bucket}: duplicate entry id ${dup}`)
  }
  for (const e of [...detail.withheld, ...detail.notPulled]) {
    if (!isInventoryReason(e.reason)) errors.push(`${id}: entry ${e.id} has reason ${JSON.stringify(e.reason)}, not in the vocabulary`)
    if (!e.explanation) errors.push(`${id}: entry ${e.id} has no explanation`)
  }
  const withheldByAction = {}
  detail.withheld.forEach((w) => (withheldByAction[w.action] = (withheldByAction[w.action] ?? 0) + 1))
  details[id] = detail
  summarySources.push({
    id,
    name: meta.name,
    publisher: meta.publisher,
    homepage: meta.homepage,
    licence: licenceOf(id, meta),
    fetch: meta.fetch,
    upstreamListing: part.upstreamListing,
    listingNote: part.listingNote,
    ...(part.listingDetail ? { listingDetail: part.listingDetail } : {}),
    listingAsOf: part.listingAsOf,
    counts: { pulled: detail.pulled.length, withheld: detail.withheld.length, notPulled: detail.notPulled.length },
    notPulledByReason: countNotPulledByReason(detail.notPulled),
    withheldByAction: Object.fromEntries(Object.entries(withheldByAction).sort()),
    detail: `data/source-inventory/${id}.json`,
  })
}

const INPUTS = [LDFLK_TREE_FILE, NUUUWAN_FILE, CBSL_FILE, LOCAL_MANIFEST, NOTES_FILE, NADA_FILE, DENOMINATORS_FILE]
const generatedFrom = Object.fromEntries([
  ...INPUTS.filter((f) => fs.existsSync(abs(f))).map((f) => [f, fileHash(f)]),
  [`${QUALITY_FILE}#entries`, shortHash(JSON.stringify(qualityEntries))],
  ...(fs.existsSync(abs(LISTINGS_FILE)) ? [[LISTINGS_FILE, fileHash(LISTINGS_FILE)]] : []),
])
// Every publisher the catalog filter attributes a dataset to needs a record here (site and description).
const filters = await load('src/lib/datasetFilters.ts')
const publisherIds = new Set(notes.publishers.map((p) => p.id))
for (const id of new Set(catalog.map((e) => filters.publisherOf(e).id))) {
  if (!publisherIds.has(id) && !['ldflk', 'data-gov-lk', 'other'].includes(id)) errors.push(`source-notes publishers: no record for publisher ${id}`)
}
const summary = { version: 1, generatedFrom, localDatasetSources: notes.localDatasetSources, publishers: notes.publishers, sources: summarySources }

// Invariants

function invariants(summaryDoc, detailDocs, label) {
  const problems = []
  const owners = new Map()
  for (const [sid, d] of Object.entries(detailDocs)) {
    for (const e of d?.pulled ?? []) if (e.datasetId) owners.set(e.datasetId, [...(owners.get(e.datasetId) ?? []), sid])
  }
  for (const entry of catalog) {
    const o = owners.get(entry.id) ?? []
    if (o.length === 0) problems.push(`${label}: catalogue dataset ${entry.id} is in no source's pulled list`)
    if (o.length > 1) problems.push(`${label}: catalogue dataset ${entry.id} is in the pulled lists of ${o.join(', ')}`)
  }
  for (const id of owners.keys()) if (!shippedById.has(id)) problems.push(`${label}: pulled dataset ${id} is no longer in the catalogue`)
  const withheldIds = new Set(Object.values(detailDocs).flatMap((d) => (d?.withheld ?? []).map((w) => w.id)))
  for (const e of qualityEntries) {
    if (e.action !== 'purge' && e.action !== 'withhold') continue
    if (!withheldIds.has(qualityId(e))) problems.push(`${label}: data-quality ${e.action} ${qualityId(e)} is not in the inventory`)
  }
  for (const id of Object.keys(summaryDoc?.localDatasetSources ?? {})) {
    if (!summaryDoc.sources.some((s) => s.id === summaryDoc.localDatasetSources[id])) problems.push(`${label}: localDatasetSources.${id} names an unknown source`)
  }
  for (const m of localManifest) if (!summaryDoc?.localDatasetSources?.[m.id]) problems.push(`${label}: curated dataset ${m.id} has no source in source-notes.json localDatasetSources`)
  return problems
}

errors.push(...invariants(summary, details, 'build'))

// Write or check

const outputs = { [SUMMARY_FILE]: pretty(summary), ...Object.fromEntries(Object.entries(details).map(([id, d]) => [`${DETAIL_DIR}/${id}.json`, `${JSON.stringify(d)}\n`])) }

if (CHECK) {
  const committedSummary = readJsonIf(SUMMARY_FILE)
  const stale = Object.entries(outputs).filter(([file, text]) => !fs.existsSync(abs(file)) || fs.readFileSync(abs(file), 'utf8').replace(/\r\n/g, '\n') !== text).map(([f]) => f)
  const expectedDetails = new Set(Object.keys(details).map((id) => `${id}.json`))
  const extra = fs.existsSync(abs(DETAIL_DIR)) ? fs.readdirSync(abs(DETAIL_DIR)).filter((f) => !expectedDetails.has(f)) : []
  extra.forEach((f) => errors.push(`orphan detail file ${DETAIL_DIR}/${f}`))
  if (stale.length) {
    const before = committedSummary?.generatedFrom ?? {}
    const changed = Object.keys({ ...before, ...generatedFrom }).filter((k) => before[k] !== generatedFrom[k])
    const pipelineOnly = changed.length > 0 && changed.every((k) => PIPELINE_INPUTS.has(k))
    const msg = `inventory is out of date (${stale.length} file(s): ${stale.slice(0, 3).join(', ')}${stale.length > 3 ? ', ...' : ''}); changed inputs: ${changed.join(', ') || 'none (build logic changed)'}. Run npm run build:sources`
    if (pipelineOnly) {
      warnings.push(`${msg}. A pipeline snapshot refresh changed it, so this only warns.`)
      const committedDetails = Object.fromEntries(Object.keys(details).map((id) => [id, readJsonIf(`${DETAIL_DIR}/${id}.json`)]))
      invariants(committedSummary, committedDetails, 'committed').forEach((p) => warnings.push(p))
    } else {
      errors.push(msg)
    }
  }
  const report = { ok: errors.length === 0, errors, warnings, sources: summarySources.map((s) => ({ id: s.id, ...s.counts, upstreamListing: s.upstreamListing })) }
  if (JSON_OUT) console.log(JSON.stringify(report, null, 2))
  else {
    warnings.forEach((w) => console.warn(`warn  ${w}`))
    errors.forEach((e) => console.error(`FAIL  ${e}`))
    console.log(errors.length ? `${errors.length} failure(s)` : warnings.length ? `source inventory: ${warnings.length} warning(s)` : 'source inventory up to date')
  }
  process.exit(errors.length ? 1 : 0)
}

if (errors.length) {
  errors.forEach((e) => console.error(`FAIL  ${e}`))
  process.exit(1)
}
fs.mkdirSync(abs(DETAIL_DIR), { recursive: true })
for (const f of fs.readdirSync(abs(DETAIL_DIR))) if (!outputs[`${DETAIL_DIR}/${f}`]) fs.rmSync(abs(`${DETAIL_DIR}/${f}`))
for (const [file, text] of Object.entries(outputs)) fs.writeFileSync(abs(file), text)
const pad = (s, n) => String(s).padEnd(n)
console.log(`${pad('source', 13)} ${pad('listing', 12)} pulled withheld notPulled`)
for (const s of summarySources) console.log(`${pad(s.id, 13)} ${pad(s.upstreamListing, 12)} ${String(s.counts.pulled).padStart(6)} ${String(s.counts.withheld).padStart(8)} ${String(s.counts.notPulled).padStart(9)}`)
console.log(`wrote ${SUMMARY_FILE} and ${Object.keys(details).length} files in ${DETAIL_DIR}/`)
