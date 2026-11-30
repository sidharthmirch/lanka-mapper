import type { AppTab, DatasetManifestEntry } from '@/types'
import { datasetDomainIds } from '@/lib/datasetDomains'
import { latestYearOf } from '@/lib/datasetRecency'

/**
 * One filter over the catalog, shared by toolbar search, the inspector's
 * dataset picker, related datasets and the random pick, so "only 2025 data
 * from CBSL" means the same everywhere. An empty list means "any".
 */
export interface DatasetFilters {
  /** Keep datasets whose latest observation is in this year or later; null = any year. */
  recentFrom: number | null
  /** Publisher ids (publisherOf). */
  publishers: string[]
  /** Domain ids (datasetDomains). */
  domains: string[]
  levels: Array<DatasetManifestEntry['level']>
}

export const NO_FILTERS: DatasetFilters = { recentFrom: null, publishers: [], domains: [], levels: [] }

export interface Publisher {
  id: string
  label: string
}

const PUBLISHERS: ReadonlyArray<Publisher & { pattern: RegExp }> = [
  { id: 'cbsl', label: 'Central Bank (CBSL)', pattern: /^cbsl$|central bank/i },
  { id: 'police', label: 'Sri Lanka Police', pattern: /police/i },
  { id: 'dcs', label: 'Census and Statistics (DCS)', pattern: /census|statistics|\bdcs\b/i },
  { id: 'world-bank', label: 'World Bank', pattern: /world[_ ]bank/i },
  { id: 'adb', label: 'Asian Development Bank', pattern: /^adb$|asian development/i },
  { id: 'imf', label: 'IMF', pattern: /^imf$/i },
  { id: 'sltda', label: 'Tourism Authority (SLTDA)', pattern: /sltda|tourism/i },
  { id: 'dmt', label: 'Motor Traffic (DMT)', pattern: /dmtlk|motor traffic/i },
]
const LDFLK: Publisher = { id: 'ldflk', label: 'Ministries via Lanka Data Foundation' }
const OTHER: Publisher = { id: 'other', label: 'Other publishers' }

export const ALL_PUBLISHERS: readonly Publisher[] = [...PUBLISHERS.map(({ id, label }) => ({ id, label })), LDFLK, OTHER]

/** Who published the numbers (not which feed carried them). */
export function publisherOf(d: Pick<DatasetManifestEntry, 'source' | 'secondarySource'>): Publisher {
  const named = d.secondarySource?.trim()
  if (named) {
    const hit = PUBLISHERS.find((p) => p.pattern.test(named))
    return hit ? { id: hit.id, label: hit.label } : OTHER
  }
  return d.source === 'ldflk' ? LDFLK : OTHER
}

export function matchesFilters(d: DatasetManifestEntry, f: DatasetFilters): boolean {
  if (f.recentFrom !== null) {
    const latest = latestYearOf(d)
    if (latest === null || latest < f.recentFrom) return false
  }
  if (f.levels.length && !f.levels.includes(d.level)) return false
  if (f.publishers.length && !f.publishers.includes(publisherOf(d).id)) return false
  if (f.domains.length) {
    const ids = datasetDomainIds(d)
    if (!f.domains.some((id) => ids.includes(id))) return false
  }
  return true
}

export function activeFilterCount(f: DatasetFilters): number {
  return (f.recentFrom !== null ? 1 : 0) + (f.publishers.length ? 1 : 0) + (f.domains.length ? 1 : 0) + (f.levels.length ? 1 : 0)
}

/** What a view can show: the map needs regions, plots need years. */
export function compatibleWithTab(tab: AppTab, d: DatasetManifestEntry): boolean {
  if (tab === 'map') return d.hasGeo
  if (tab === 'plots') return d.hasTime
  return true
}

/** "from 2025 · CBSL · Energy and power · district": the active filters, in words. */
export function describeFilters(f: DatasetFilters, labels: { publisher: (id: string) => string; domain: (id: string) => string }): string {
  const parts: string[] = []
  if (f.recentFrom !== null) parts.push(`data to ${f.recentFrom} or later`)
  if (f.publishers.length) parts.push(f.publishers.map(labels.publisher).join(' or '))
  if (f.domains.length) parts.push(f.domains.map(labels.domain).join(' or '))
  if (f.levels.length) parts.push(f.levels.map((l) => (l === 'national' ? 'national' : `by ${l}`)).join(' or '))
  return parts.join(' · ')
}

/** Toggle one value in a list filter. */
export function toggleIn<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
}
