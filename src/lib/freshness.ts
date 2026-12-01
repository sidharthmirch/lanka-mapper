import type { PipelineJobStatus, PipelineStatus } from '@/types'

/**
 * Nothing in this app is live: every feed is a published snapshot. A snapshot
 * is `current` while it is inside its window, `stale` past it, `failed` when
 * its job says so, and `unknown` without a timestamp.
 */
export type FreshnessState = 'current' | 'stale' | 'failed' | 'unknown'

export interface Freshness {
  state: FreshnessState
  /** Milliseconds since the timestamp the window was measured from; null when unknown. */
  ageMs: number | null
  asOf: Date | null
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** CEB publishes one daily curve; older than this and the latest day is missing. */
export const CEB_MAX_AGE_MS = 36 * HOUR

/**
 * How long a job's last good check may be before it is late
 * (scripts/pipeline/README.md): a daily job after three missed runs.
 */
const CADENCE_WINDOW: Record<PipelineJobStatus['cadence'], number> = {
  hourly: 2 * HOUR,
  daily: 72 * HOUR,
  weekly: 9 * DAY,
  manual: Infinity,
}

/** "daily", for "Late: expected daily". */
export const CADENCE_WORD: Record<PipelineJobStatus['cadence'], string> = {
  hourly: 'hourly',
  daily: 'daily',
  weekly: 'weekly',
  manual: 'by hand',
}

/**
 * Parse a pipeline timestamp. ISO strings carry their zone; a bare
 * "YYYY-MM-DD HH:mm:ss" (the CEB reading time) is Sri Lanka local time.
 */
export function parseDataTime(raw: string | null | undefined): Date | null {
  if (!raw) return null
  const bare = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/.exec(raw.trim())
  const date = bare ? new Date(`${bare[1]}T${bare[2]}+05:30`) : new Date(raw)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Age against a window. A failed job is failed whatever its timestamp says. */
export function assessFreshness(input: {
  asOf: string | null | undefined
  maxAgeMs: number
  status?: PipelineJobStatus['status'] | null
  now?: number
}): Freshness {
  const asOf = parseDataTime(input.asOf)
  const now = input.now ?? Date.now()
  const ageMs = asOf ? Math.max(0, now - asOf.getTime()) : null
  if (input.status === 'failed') return { state: 'failed', ageMs, asOf }
  if (ageMs === null) return { state: 'unknown', ageMs, asOf }
  if (input.status === 'stale' || ageMs > input.maxAgeMs) return { state: 'stale', ageMs, asOf }
  return { state: 'current', ageMs, asOf }
}

/**
 * A job's freshness, computed in the browser not trusted from `status` (a dead
 * scheduler cannot rewrite its file). CEB by the age of its reading; every other
 * job by its last good check, never by when the publisher last changed the data
 * (a yearly table is not late because its publisher has nothing new). `asOf` is
 * the timestamp the age is measured from, so a view shows that one date.
 */
export function jobFreshness(job: PipelineJobStatus, now = Date.now()): Freshness {
  if (job.id === 'ceb-generation') {
    return assessFreshness({ asOf: job.dataAsOf, maxAgeMs: CEB_MAX_AGE_MS, status: job.status, now })
  }
  return assessFreshness({ asOf: job.lastSuccessAt, maxAgeMs: CADENCE_WINDOW[job.cadence], status: job.status, now })
}

/** "12 min", "3 h", "5 days", "5 months", "2 years". */
export function formatAge(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.round(ms / HOUR)
  if (hours < 36) return `${hours} h`
  const days = Math.round(ms / DAY)
  if (days < 45) return `${days} day${days === 1 ? '' : 's'}`
  const months = Math.round(days / 30.44)
  if (months < 18) return `${months} month${months === 1 ? '' : 's'}`
  const years = Math.round(days / 365.25)
  return `${years} year${years === 1 ? '' : 's'}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "24 Nov 2026, 23:45" in Sri Lanka time, the zone the sources report in. */
export function formatDataTime(date: Date, withTime = true): string {
  const local = new Date(date.getTime() + 5.5 * HOUR)
  const d = `${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]} ${local.getUTCFullYear()}`
  if (!withTime) return d
  const hh = String(local.getUTCHours()).padStart(2, '0')
  const mm = String(local.getUTCMinutes()).padStart(2, '0')
  return `${d}, ${hh}:${mm}`
}

/**
 * An observation period at the precision the source gives it: "2012" stays
 * a year, "2024-03" reads "Mar 2024"; a full date reads as a date. Never
 * invents a day the source did not publish.
 */
export function formatObservationPeriod(raw: string | null | undefined): string | null {
  if (!raw) return null
  const t = raw.trim()
  if (/^\d{4}$/.test(t)) return t
  const month = /^(\d{4})-(\d{2})$/.exec(t)
  if (month) return `${MONTHS[Number(month[2]) - 1] ?? month[2]} ${month[1]}`
  const date = parseDataTime(t)
  return date ? formatDataTime(date, false) : t
}

/** "24 Nov" (Sri Lanka date), for tight header copy. */
export function formatDataDay(date: Date): string {
  const local = new Date(date.getTime() + 5.5 * HOUR)
  return `${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]}`
}

export function findPipelineJob(status: PipelineStatus | null | undefined, id: string): PipelineJobStatus | null {
  return status?.jobs.find((job) => job.id === id) ?? null
}

/** The worst state across jobs, for one header signal. */
export function worstJobState(jobs: readonly PipelineJobStatus[], now = Date.now()): FreshnessState {
  if (jobs.length === 0) return 'unknown'
  const order: FreshnessState[] = ['failed', 'stale', 'unknown', 'current']
  let worst: FreshnessState = 'current'
  for (const job of jobs) {
    const { state } = jobFreshness(job, now)
    if (order.indexOf(state) < order.indexOf(worst)) worst = state
  }
  return worst
}
