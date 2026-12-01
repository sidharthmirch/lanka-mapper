import type { DatasetManifestEntry } from '@/types'
import { yearSpan } from '@/lib/timelineLabels'

/**
 * How current a dataset is, judged by its latest observation rather than by
 * when we last fetched it: a feed re-published every day can still end in 2021.
 *
 * A series is overdue when its latest observation is older than its usual gap
 * between observations plus one year of publication lag. The usual gap is the
 * median gap between its observation years, so an annual series is overdue
 * after two years and a census (2012, 2024) only after eleven. A one-year
 * dataset has no gap to measure: censuses get ten years, anything else three.
 */
export interface DatasetRecency {
  latestYear: number | null
  /** Whole years between the latest observation and `nowYear`. */
  ageYears: number | null
  /** Usual years between observations. */
  cadenceYears: number
  overdue: boolean
}

type RecencyInput = Pick<DatasetManifestEntry, 'years' | 'latestObservation' | 'tags'>

const CENSUS_CADENCE = 10
const UNKNOWN_CADENCE = 3
const PUBLICATION_LAG = 1

export function latestYearOf(d: RecencyInput): number | null {
  const fromObservation = Number(String(d.latestObservation ?? '').slice(0, 4))
  if (Number.isFinite(fromObservation) && fromObservation > 1800) return fromObservation
  const years = d.years.filter(Number.isFinite)
  return years.length ? Math.max(...years) : null
}

export function cadenceYearsOf(d: RecencyInput): number {
  const years = Array.from(new Set(d.years)).sort((a, b) => a - b)
  if (years.length < 2) return d.tags?.includes('census') ? CENSUS_CADENCE : UNKNOWN_CADENCE
  const gaps = years.slice(1).map((y, i) => y - years[i]).sort((a, b) => a - b)
  return Math.max(1, gaps[Math.floor(gaps.length / 2)])
}

export function datasetRecency(d: RecencyInput, nowYear = new Date().getFullYear()): DatasetRecency {
  const latestYear = latestYearOf(d)
  const cadenceYears = cadenceYearsOf(d)
  // Projections (a 2031 target) are not "newer" than now.
  const ageYears = latestYear === null ? null : Math.max(0, nowYear - latestYear)
  return { latestYear, ageYears, cadenceYears, overdue: ageYears !== null && ageYears > cadenceYears + PUBLICATION_LAG }
}

/**
 * A dataset's year range as written everywhere: "2009–2014", or with years past
 * the current one, which can only be projections, said so: "1963–2031,
 * projections after 2026". Read from the dataset's own years.
 */
export function datasetYearRange(d: Pick<DatasetManifestEntry, 'years'>, nowYear = new Date().getFullYear()): string {
  const years = d.years.filter(Number.isFinite)
  if (years.length === 0) return ''
  const first = Math.min(...years)
  const last = Math.max(...years)
  const span = yearSpan(first, last)
  return last > nowYear ? `${span}, projections after ${nowYear}` : span
}

/** "updated yearly", "updated every 2 years", "a census every 10 years". */
export function cadenceLabel(recency: DatasetRecency, census = false): string {
  if (census) return `a census about every ${recency.cadenceYears} years`
  return recency.cadenceYears === 1 ? 'usually updated yearly' : `usually updated every ${recency.cadenceYears} years`
}
