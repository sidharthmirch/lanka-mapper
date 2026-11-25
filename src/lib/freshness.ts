import type { PipelineJobStatus, PipelineStatus } from '@/types'

export type FreshnessState = 'live' | 'current' | 'stale' | 'failed' | 'unknown'

export interface Freshness {
  state: FreshnessState
  /** Milliseconds since the data's own timestamp; null when unknown. */
  ageMs: number | null
  /** The data timestamp, for "as of" copy. */
  asOf: Date | null
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** How old data may be before a cadence stops being honest about it. */
const FRESH_WINDOW: Record<PipelineJobStatus['cadence'], number> = {
  hourly: 2 * HOUR,
  daily: 36 * HOUR,
  weekly: 9 * DAY,
  manual: Infinity,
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

/**
 * "Live" only when the data is inside its cadence window and the job that
 * produced it last succeeded. Anything else reads as dated, never as live.
 */
export function assessFreshness(input: {
  asOf: string | null | undefined
  cadence: PipelineJobStatus['cadence']
  status?: PipelineJobStatus['status'] | null
  now?: number
}): Freshness {
  const asOf = parseDataTime(input.asOf)
  const now = input.now ?? Date.now()
  const ageMs = asOf ? Math.max(0, now - asOf.getTime()) : null
  if (input.status === 'failed') return { state: 'failed', ageMs, asOf }
  if (ageMs === null) return { state: 'unknown', ageMs, asOf }
  if (input.status === 'stale' || ageMs > FRESH_WINDOW[input.cadence]) return { state: 'stale', ageMs, asOf }
  return { state: input.cadence === 'manual' ? 'current' : 'live', ageMs, asOf }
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

/** "20 Jun 2026, 23:45" in Sri Lanka time, the zone the sources report in. */
export function formatDataTime(date: Date, withTime = true): string {
  const local = new Date(date.getTime() + 5.5 * HOUR)
  const d = `${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]} ${local.getUTCFullYear()}`
  if (!withTime) return d
  const hh = String(local.getUTCHours()).padStart(2, '0')
  const mm = String(local.getUTCMinutes()).padStart(2, '0')
  return `${d}, ${hh}:${mm}`
}

export function findPipelineJob(status: PipelineStatus | null | undefined, id: string): PipelineJobStatus | null {
  return status?.jobs.find((job) => job.id === id) ?? null
}

/** The worst state across jobs, for one catalog-health signal. */
export function worstJobState(jobs: readonly PipelineJobStatus[], now = Date.now()): FreshnessState {
  const order: FreshnessState[] = ['failed', 'stale', 'unknown', 'current', 'live']
  let worst: FreshnessState = 'live'
  for (const job of jobs) {
    const { state } = assessFreshness({ asOf: job.dataAsOf ?? job.lastSuccessAt, cadence: job.cadence, status: job.status, now })
    if (order.indexOf(state) < order.indexOf(worst)) worst = state
  }
  return jobs.length ? worst : 'unknown'
}
