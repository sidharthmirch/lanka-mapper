/**
 * Validation gate for everything the pipelines write. Each validator returns
 * a list of error strings (empty = valid). Staleness is *not* a validation
 * error: old-but-correct data is valid and is reported via pipeline-status.
 */
import { CEB_MAX_MW, CEB_MIN_MW, slLocalToIso } from './ceb.mjs'
import { JOBS } from './status.mjs'

const MAX_ERRORS = 8
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const isIso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(v) && Number.isFinite(Date.parse(v))
const cap = (errors) => (errors.length > MAX_ERRORS ? [...errors.slice(0, MAX_ERRORS), `...and ${errors.length - MAX_ERRORS} more`] : errors)

/** public/data/ceb-generation.json: schema the CEB panel reads, plus physical plausibility. */
export function validateCeb(doc, { now = new Date() } = {}) {
  const errors = []
  if (!doc || typeof doc !== 'object') return ['ceb: not an object']
  if (!isIso(doc.fetchedAt)) errors.push('ceb: fetchedAt is not an ISO timestamp')
  const asOfIso = slLocalToIso(doc.asOf)
  if (!asOfIso) errors.push(`ceb: asOf "${doc.asOf}" is not "YYYY-MM-DD HH:MM:SS"`)
  else if (Date.parse(asOfIso) > now.getTime() + 3_600_000) errors.push(`ceb: asOf ${doc.asOf} is in the future`)
  if (typeof doc.source !== 'string' || !doc.source) errors.push('ceb: source missing')
  if (!isNum(doc.totalMW)) errors.push('ceb: totalMW is not a finite number')
  else if (doc.totalMW < CEB_MIN_MW || doc.totalMW > CEB_MAX_MW) errors.push(`ceb: totalMW ${doc.totalMW} outside plausible ${CEB_MIN_MW}-${CEB_MAX_MW} MW`)
  if (!isNum(doc.cleanPct) || doc.cleanPct < 0 || doc.cleanPct > 100) errors.push(`ceb: cleanPct ${doc.cleanPct} not within 0-100`)

  if (!Array.isArray(doc.sources) || doc.sources.length < 5) {
    errors.push('ceb: sources must list at least 5 fuels')
    return cap(errors)
  }
  const names = new Set()
  let mwSum = 0
  let pctSum = 0
  let cleanPctSum = 0
  for (const s of doc.sources) {
    const tag = `ceb: source ${JSON.stringify(s?.name)}`
    if (!s || typeof s.name !== 'string' || typeof s.label !== 'string') {
      errors.push(`${tag} needs string name and label`)
      continue
    }
    if (names.has(s.name)) errors.push(`${tag} is duplicated`)
    names.add(s.name)
    if (!/^#[0-9a-f]{6}$/i.test(s.color ?? '')) errors.push(`${tag} color is not #rrggbb`)
    if (typeof s.clean !== 'boolean') errors.push(`${tag} clean is not boolean`)
    if (!isNum(s.mw) || s.mw < -50) errors.push(`${tag} mw ${s.mw} is not a plausible number`)
    if (!isNum(s.pct) || s.pct < -5 || s.pct > 100.5) errors.push(`${tag} pct ${s.pct} is not a plausible share`)
    if (isNum(s.mw)) mwSum += s.mw
    if (isNum(s.pct)) {
      pctSum += s.pct
      if (s.clean) cleanPctSum += s.pct
    }
  }
  if (isNum(doc.totalMW) && Math.abs(mwSum - doc.totalMW) > 1) errors.push(`ceb: sources sum to ${mwSum.toFixed(1)} MW but totalMW is ${doc.totalMW}`)
  if (Math.abs(pctSum - 100) > 1) errors.push(`ceb: source shares sum to ${pctSum.toFixed(1)}%, expected ~100%`)
  if (isNum(doc.cleanPct) && Math.abs(cleanPctSum - doc.cleanPct) > 1) errors.push(`ceb: cleanPct ${doc.cleanPct} disagrees with clean sources (${cleanPctSum.toFixed(1)}%)`)
  return cap(errors)
}

/**
 * public/data/snapshots/nuuuwan-all.json: drop-in for nuuuwan's all.json as
 * read by fetchNuuuwanGroups() in src/services/dataService.ts.
 */
export function validateNuuuwanSeries(series, { previousRecords } = {}) {
  if (!Array.isArray(series)) return ['nuuuwan: snapshot is not an array']
  const errors = []
  if (series.length < 500) errors.push(`nuuuwan: only ${series.length} series (expected at least 500)`)
  if (previousRecords && series.length < previousRecords * 0.8) {
    errors.push(`nuuuwan: series count fell from ${previousRecords} to ${series.length} (more than 20%), refusing a suspicious shrink`)
  }
  let points = 0
  let badPoints = 0
  series.forEach((s, i) => {
    if (!s || typeof s !== 'object') return void errors.push(`nuuuwan: entry ${i} is not an object`)
    for (const field of ['source_id', 'category', 'sub_category', 'scale']) {
      if (s[field] !== undefined && typeof s[field] !== 'string') errors.push(`nuuuwan: entry ${i} ${field} is not a string`)
    }
    if (!s.cleaned_data || typeof s.cleaned_data !== 'object' || Array.isArray(s.cleaned_data)) {
      return void errors.push(`nuuuwan: entry ${i} cleaned_data is not an object`)
    }
    for (const [key, value] of Object.entries(s.cleaned_data)) {
      points += 1
      const year = Number(key.slice(0, 4))
      if (!(year >= 1900 && year <= 2100) || !isNum(value)) badPoints += 1
    }
  })
  if (points === 0) errors.push('nuuuwan: no data points')
  else if (badPoints / points > 0.01) errors.push(`nuuuwan: ${badPoints} of ${points} points have a bad year key or non-numeric value`)
  return cap(errors)
}

const LDFLK_DATA_PATH = /^data\/statistics\/(\d{4})\/(.+)\/data\.json$/

/** public/data/snapshots/ldflk-tree.json: drop-in for the GitHub git-tree response read by fetchLdfCatalog(). */
export function validateLdflkTree(doc, { previousDatasets } = {}) {
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.tree)) return ['ldflk: snapshot has no tree array']
  const errors = []
  if (doc.truncated === true) errors.push('ldflk: GitHub truncated the tree listing (catalog would be incomplete)')
  const bad = doc.tree.filter((e) => !e || typeof e.path !== 'string' || !['blob', 'tree', 'commit'].includes(e.type))
  if (bad.length) errors.push(`ldflk: ${bad.length} tree entries lack a path/type`)
  const datasets = doc.tree.filter((e) => typeof e?.path === 'string' && LDFLK_DATA_PATH.test(e.path)).length
  if (datasets < 50) errors.push(`ldflk: only ${datasets} data.json files (expected at least 50)`)
  if (previousDatasets && datasets < previousDatasets * 0.8) {
    errors.push(`ldflk: data.json count fell from ${previousDatasets} to ${datasets} (more than 20%), refusing a suspicious shrink`)
  }
  return cap(errors)
}

export const countLdflkDatasets = (doc) => doc.tree.filter((e) => typeof e?.path === 'string' && LDFLK_DATA_PATH.test(e.path)).length

const STATUSES = ['ok', 'stale', 'failed']
const CADENCES = ['hourly', 'daily', 'weekly', 'manual']

/** public/data/pipeline-status.json against PipelineStatus / PipelineJobStatus (src/types/index.ts). */
export function validateStatus(doc) {
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.jobs)) return ['status: missing jobs array']
  const errors = []
  if (!isIso(doc.generatedAt)) errors.push('status: generatedAt is not an ISO timestamp')
  const ids = new Set()
  for (const job of doc.jobs) {
    const tag = `status: job ${JSON.stringify(job?.id)}`
    if (!job || typeof job.id !== 'string' || !job.id) {
      errors.push('status: job without id')
      continue
    }
    if (ids.has(job.id)) errors.push(`${tag} is duplicated`)
    ids.add(job.id)
    if (typeof job.label !== 'string' || typeof job.source !== 'string') errors.push(`${tag} needs string label and source`)
    if (!CADENCES.includes(job.cadence)) errors.push(`${tag} cadence ${JSON.stringify(job.cadence)} invalid`)
    if (!STATUSES.includes(job.status)) errors.push(`${tag} status ${JSON.stringify(job.status)} invalid`)
    for (const field of ['lastSuccessAt', 'lastAttemptAt', 'dataAsOf']) {
      if (job[field] !== null && !isIso(job[field])) errors.push(`${tag} ${field} must be null or an ISO timestamp`)
    }
    if (job.status !== 'ok' && (typeof job.message !== 'string' || !job.message)) errors.push(`${tag} is ${job.status} but has no message`)
    if (job.message !== undefined && typeof job.message !== 'string') errors.push(`${tag} message is not a string`)
  }
  for (const def of JOBS) if (!ids.has(def.id)) errors.push(`status: registered job ${def.id} missing`)
  return cap(errors)
}
