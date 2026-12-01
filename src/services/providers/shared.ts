/** What every provider shares: the request cache, the snapshot-then-live read, region names, parse diagnostics and presentation helpers. */
import axios from 'axios'
import type { DatasetPresentationChange, PipelineStatus } from '@/types'
import { resolveDistrict, resolveProvince } from '@/lib/regions'
import { normalizePresentationText } from '@/lib/presentationText'
import type { GeoLevel } from './types'

export const PUBLIC_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

const PIPELINE_STATUS_URL = `${PUBLIC_BASE_PATH}/data/pipeline-status.json`
let pipelineStatusRequest: Promise<PipelineStatus | null> | null = null
const loadPipelineStatus = (): Promise<PipelineStatus | null> =>
  (pipelineStatusRequest ??= axios.get<PipelineStatus>(PIPELINE_STATUS_URL).then((r) => r.data, () => null))

/** Snapshot first, live upstream as fallback. `fetchedAt` is when the data was pulled upstream: the pipeline's last successful run for a snapshot (not the page load, which would always look fresh), or now for live. */
export const getSnapshotOrLive = async <T>(
  snapshotUrl: string,
  liveUrl: string,
  isUsable: (data: T) => boolean,
  jobId: string,
): Promise<{ data: T; fetchedAt: string }> => {
  try {
    const { data } = await axios.get<T>(snapshotUrl)
    if (isUsable(data)) {
      const job = (await loadPipelineStatus())?.jobs.find((j) => j.id === jobId)
      if (job?.lastSuccessAt) return { data, fetchedAt: job.lastSuccessAt }
      return { data, fetchedAt: new Date().toISOString() }
    }
  } catch {
  }
  return { data: (await axios.get<T>(liveUrl)).data, fetchedAt: new Date().toISOString() }
}

const cache = new Map<string, { data: unknown; expires: number }>()
export const CACHE_TTL = 5 * 60 * 1000
export const CATALOG_TTL = 20 * 60 * 1000

export function getCached<T>(key: string, forceRefresh = false): T | null {
  if (forceRefresh) return null

  const cached = cache.get(key)
  if (!cached) return null
  if (Date.now() > cached.expires) {
    cache.delete(key)
    return null
  }
  return cached.data as T
}

export function setCache(key: string, data: unknown, ttl = CACHE_TTL) {
  cache.set(key, { data, expires: Date.now() + ttl })
}


/** Canonical district name (a `sri-lanka-districts.geojson` feature name) for an upstream label; unknown labels pass through so the miss is visible. */
export function normalizeDistrict(name: string): string {
  const displayName = normalizePresentationText(name)
  return resolveDistrict(displayName) ?? displayName
}

/** Canonical "<X> Province" name (a `sri-lanka-provinces.geojson` feature name); unknown labels pass through. */
export function normalizeProvince(name: string): string {
  const displayName = normalizePresentationText(name)
  return resolveProvince(displayName) ?? displayName
}

export function resolveRegion(label: string, level: GeoLevel): string | null {
  const display = normalizePresentationText(label)
  return level === 'district' ? resolveDistrict(display) : resolveProvince(display)
}

/**
 * What parsing excluded, visible to the validator and tests:
 *   - `dropped` / `totals`: row labels left out of map regions (unrecognised
 *     names, province subtotals, totals rows), keyed by dataset path + year;
 *   - `placeholderZeros`: period keys of a nuuuwan series' leading zero-filled
 *     run, keyed `nuuuwan:<source>:<category>:<sub_category>`.
 */
export interface ParseDiagnostic {
  dropped: string[]
  totals: string[]
  placeholderZeros?: string[]
  /** Why a nuuuwan series' leading zeros were kept as real values. */
  leadingZerosKept?: 'siblings' | 'ramp'
}

export const parseDiagnostics = new Map<string, ParseDiagnostic>()

type SourceDecimalsListener = (datasetId: string, decimals: number) => void
const sourceDecimalsListeners = new Set<SourceDecimalsListener>()

/** Hear about precision a provider learns from loaded values (the store keeps it as `measureOverrides`). Returns an unsubscribe. */
export function onSourceDecimalsLearned(listener: SourceDecimalsListener): () => void {
  sourceDecimalsListeners.add(listener)
  return () => sourceDecimalsListeners.delete(listener)
}

export function reportSourceDecimals(datasetId: string, decimals: number): void {
  sourceDecimalsListeners.forEach((listener) => listener(datasetId, decimals))
}

export function sortYearsAscending(values: Iterable<number>): number[] {
  return Array.from(new Set(Array.from(values))).sort((a, b) => a - b)
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Keep source strings for lookup while presenting documented typo corrections. */
export function presentationMetricName(metric: string): string {
  return normalizePresentationText(metric)
}

export function metricPresentationChanges(metrics: string[]): DatasetPresentationChange[] {
  return metrics.flatMap((metric) => {
    const display = presentationMetricName(metric)
    return display === metric
      ? []
      : [{ field: 'metric' as const, from: metric, to: display, reason: 'Corrected a known upstream spelling or style variant.' }]
  })
}
