/**
 * public/data/pipeline-status.json: one entry per scheduled job, matching
 * `PipelineStatus` / `PipelineJobStatus` in src/types/index.ts.
 *
 * Rules:
 * - A failed run sets status 'failed' + message + lastAttemptAt and keeps
 *   lastSuccessAt / dataAsOf, because the job never overwrites the last good
 *   data file.
 * - A successful run is 'ok' unless its freshness basis is older than
 *   `staleAfterHours`, in which case it is 'stale'. Every run also re-evaluates
 *   jobs it did not run, so an idle pipeline turns stale instead of claiming 'ok'.
 * - Messages are stable strings (no clocks or counters), and an unchanged
 *   outcome inside HEARTBEAT_HOURS keeps the previous timestamps, so the file
 *   (and therefore git + the Pages deploy) only changes when something real
 *   changes, or at most about once a day as a liveness heartbeat.
 */
import { STATUS_PATH, prettyJson, readJson, writeTextIfChanged } from './files.mjs'

export const HEARTBEAT_HOURS = 20

/**
 * staleBasis 'dataAsOf': the upstream should publish on a cadence (CEB posts
 *   each day's 15-min curve with a lag of under a day), so old upstream data
 *   means something broke even if our fetch "worked".
 * staleBasis 'lastSuccessAt': catalogs may legitimately not change for weeks,
 *   so staleness means we have not verified them against upstream recently.
 */
export const JOBS = [
  {
    id: 'ceb-generation',
    label: 'CEB generation mix',
    source: 'https://edlcare.edl.lk/gensum',
    cadence: 'daily',
    staleBasis: 'dataAsOf',
    staleAfterHours: 36,
  },
  {
    id: 'catalog-nuuuwan',
    label: 'nuuuwan time-series catalog',
    source: 'https://github.com/nuuuwan/lanka_data_timeseries/tree/data',
    cadence: 'daily',
    staleBasis: 'lastSuccessAt',
    staleAfterHours: 72,
  },
  {
    id: 'catalog-ldflk',
    label: 'LDFLK datasets catalog',
    source: 'https://github.com/LDFLK/datasets',
    cadence: 'daily',
    staleBasis: 'lastSuccessAt',
    staleAfterHours: 72,
  },
  {
    // Annual tables, checked daily: like the catalogs, stale means "not verified lately".
    id: 'population-cbsl',
    label: 'CBSL mid-year population by district',
    source: 'https://www.cbsl.gov.lk/en/statistics/economic-and-social-statistics/chapter-3',
    cadence: 'daily',
    staleBasis: 'lastSuccessAt',
    staleAfterHours: 72,
  },
]

const jobDef = (id) => {
  const def = JOBS.find((job) => job.id === id)
  if (!def) throw new Error(`Unknown pipeline job: ${id}`)
  return def
}

const hoursSince = (iso, now) => (now.getTime() - new Date(iso).getTime()) / 3_600_000

/** Entry in canonical key order; `message` only when status !== 'ok'. */
function entry(def, { status, lastSuccessAt, lastAttemptAt, dataAsOf, message }) {
  const out = {
    id: def.id,
    label: def.label,
    source: def.source,
    cadence: def.cadence,
    status,
    lastSuccessAt: lastSuccessAt ?? null,
    lastAttemptAt: lastAttemptAt ?? null,
    dataAsOf: dataAsOf ?? null,
  }
  if (status !== 'ok' && message) out.message = message
  return out
}

/** Freshness verdict for a job that last succeeded (or never ran). */
function freshness(def, job, now, staleMessage) {
  const basis = job[def.staleBasis]
  if (!basis) return { status: 'stale', message: 'No successful run recorded yet.' }
  if (hoursSince(basis, now) <= def.staleAfterHours) return { status: 'ok' }
  return {
    status: 'stale',
    message:
      staleMessage ??
      (def.staleBasis === 'dataAsOf'
        ? `Upstream has not published data newer than ${basis}.`
        : `Not refreshed since ${basis}; the scheduled job may not be running.`),
  }
}

/** Load the status document, adding any registered job that is missing. Unknown jobs are kept as-is. */
export function loadStatus(file = STATUS_PATH) {
  const doc = readJson(file) ?? { generatedAt: null, jobs: [] }
  const byId = new Map((doc.jobs ?? []).map((job) => [job.id, job]))
  const jobs = JOBS.map((def) => {
    const existing = byId.get(def.id)
    return existing ? entry(def, existing) : entry(def, { status: 'stale', message: 'No successful run recorded yet.' })
  })
  for (const job of doc.jobs ?? []) if (!JOBS.some((def) => def.id === job.id)) jobs.push(job)
  return { generatedAt: doc.generatedAt ?? null, jobs }
}

/**
 * Apply one run's outcome to a job (pure).
 * outcome: { ok: true, dataAsOf?, staleMessage? } | { ok: false, message }
 */
export function applyRun(doc, id, outcome, now = new Date()) {
  const def = jobDef(id)
  const nowIso = now.toISOString()
  const prev = doc.jobs.find((job) => job.id === id) ?? entry(def, { status: 'stale' })

  let next
  if (outcome.ok) {
    const base = { lastSuccessAt: nowIso, lastAttemptAt: nowIso, dataAsOf: outcome.dataAsOf ?? prev.dataAsOf }
    next = entry(def, { ...base, ...freshness(def, base, now, outcome.staleMessage) })
  } else {
    next = entry(def, {
      status: 'failed',
      message: outcome.message,
      lastSuccessAt: prev.lastSuccessAt,
      lastAttemptAt: nowIso,
      dataAsOf: prev.dataAsOf,
    })
  }

  // Heartbeat throttle: the same verdict again within the window is not news.
  const sameVerdict = prev.status === next.status && (prev.message ?? '') === (next.message ?? '') && prev.dataAsOf === next.dataAsOf
  if (sameVerdict && prev.lastAttemptAt && hoursSince(prev.lastAttemptAt, now) < HEARTBEAT_HOURS) {
    next = { ...next, lastAttemptAt: prev.lastAttemptAt, lastSuccessAt: prev.lastSuccessAt }
  }

  return { ...doc, jobs: doc.jobs.map((job) => (job.id === id ? next : job)) }
}

/** Re-evaluate staleness of every registered job at `now` (pure). Failed jobs keep their failure. */
export function reevaluate(doc, now = new Date()) {
  return {
    ...doc,
    jobs: doc.jobs.map((job) => {
      const def = JOBS.find((d) => d.id === job.id)
      if (!def || job.status === 'failed') return job
      const verdict = freshness(def, job, now, job.status === 'stale' ? job.message : undefined)
      return entry(def, { ...job, ...verdict })
    }),
  }
}

/** Persist if anything but `generatedAt` changed. Returns true when the file was rewritten. */
export function saveStatus(doc, file = STATUS_PATH, now = new Date()) {
  const current = readJson(file)
  const comparable = (d) => JSON.stringify({ ...d, generatedAt: null })
  if (current && comparable(current) === comparable(doc)) return false
  return writeTextIfChanged(file, prettyJson({ generatedAt: now.toISOString(), jobs: doc.jobs }))
}

/** Load, apply one outcome, save. What each job script calls at the end of a run. */
export function recordRun(id, outcome, { file = STATUS_PATH, now = new Date() } = {}) {
  const doc = applyRun(loadStatus(file), id, outcome, now)
  saveStatus(doc, file, now)
  return doc.jobs.find((job) => job.id === id)
}
