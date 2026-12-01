import type { AppTab, DatasetManifestEntry } from '@/types'
import { datasetDomainIds, domainsForQuery } from '@/lib/datasetDomains'
import { datasetRecency, latestYearOf } from '@/lib/datasetRecency'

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

/**
 * Publishers, named as `sourceLine` and the Sources tab name them. `pattern`
 * reads a named publisher (`secondarySource`); `tables` reads the name of a
 * Lanka Data Foundation table, which carries no publisher field but whose
 * folder names say whose report it reprints (SLBFE registrations, SLTDA
 * arrivals and occupancy).
 */
const PUBLISHERS: ReadonlyArray<Publisher & { pattern: RegExp; tables?: RegExp }> = [
  { id: 'cbsl', label: 'Central Bank of Sri Lanka', pattern: /^cbsl$|central bank/i },
  { id: 'police', label: 'Sri Lanka Police', pattern: /police/i },
  { id: 'dcs', label: 'Dept. of Census & Statistics', pattern: /census|statistics|\bdcs\b/i },
  { id: 'world-bank', label: 'World Bank', pattern: /world[_ ]bank/i },
  { id: 'adb', label: 'Asian Development Bank', pattern: /^adb$|asian development/i },
  { id: 'imf', label: 'International Monetary Fund', pattern: /^imf$|monetary fund/i },
  {
    id: 'sltda',
    label: 'Sri Lanka Tourism Development Authority',
    pattern: /sltda|tourism/i,
    tables: /touris|accommodation|occupancy|resort region|source markets|visitors/i,
  },
  {
    id: 'slbfe',
    label: 'Sri Lanka Bureau of Foreign Employment',
    pattern: /slbfe|foreign employment/i,
    tables: /\bslbfe\b|remittance|foreign exchange earnings|complaints/i,
  },
  {
    id: 'immigration',
    label: 'Dept. of Immigration & Emigration',
    pattern: /immigration/i,
    tables: /asylum|deportation|refugee|refused entry|passport|\bvisa\b|^local (?:arrivals|departures)/i,
  },
  {
    id: 'mfa',
    label: 'Ministry of Foreign Affairs',
    pattern: /foreign affairs/i,
    tables: /ministry|\bmissions?\b|\bcadre\b|legal division|^president\b|^prime minister\b/i,
  },
  { id: 'dmt', label: 'Dept. of Motor Traffic', pattern: /dmtlk|motor traffic/i },
]
/** A Lanka Data Foundation table whose name does not say who published it. */
const LDFLK: Publisher = { id: 'ldflk', label: 'Lanka Data Foundation' }
const DATA_GOV_LK: Publisher = { id: 'data-gov-lk', label: 'data.gov.lk' }
const OTHER: Publisher = { id: 'other', label: 'Other publishers' }

export const ALL_PUBLISHERS: readonly Publisher[] = [...PUBLISHERS.map(({ id, label }) => ({ id, label })), LDFLK, DATA_GOV_LK, OTHER]

/** Who published the numbers (not which feed carried them). */
export function publisherOf(d: Pick<DatasetManifestEntry, 'source' | 'secondarySource'> & Partial<Pick<DatasetManifestEntry, 'name' | 'originalName'>>): Publisher {
  const named = d.secondarySource?.trim()
  if (named) {
    const hit = PUBLISHERS.find((p) => p.pattern.test(named))
    return hit ? { id: hit.id, label: hit.label } : OTHER
  }
  if (d.source === 'ldflk') {
    const titles = [d.name, d.originalName].filter((t): t is string => Boolean(t))
    const hit = PUBLISHERS.find((p) => p.tables && titles.some((t) => p.tables!.test(t)))
    return hit ? { id: hit.id, label: hit.label } : LDFLK
  }
  return d.source === 'local' ? DATA_GOV_LK : OTHER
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

const STOP_WORDS = new Set(['of', 'and', 'by', 'the', 'in', 'for', 'to', 'a', 'an', 'on', 'per'])

function words(text: string | undefined): string[] {
  return (text ?? '').toLowerCase().split(/[^a-z0-9$%]+/).filter(Boolean)
}

/** "prices" and "price", "exports" and "export", "industries" and "industry" are one word to search. */
function stem(word: string): string {
  return word.length > 3 ? word.replace(/ies$/, 'y').replace(/s$/, '') : word
}

function tokensMatch(tokens: string[], haystack: string[]): boolean {
  return tokens.every((t) => {
    const s = stem(t)
    return haystack.some((w) => w.startsWith(s) || stem(w) === s)
  })
}

type Searchable = DatasetManifestEntry

/**
 * Catalogue search, best first:
 *   0. the title is the query;
 *   1. the title starts with the query;
 *   2. every query word starts a word of the title;
 *   3. the dataset's main topic is one the query names ("inflation" → Prices and inflation);
 *   4. every query word starts a word of a sub-series or the upstream name (`searchHints`, `originalName`);
 *   5. the dataset belongs to a named topic in second place;
 *   6. a near spelling (fuzzy), for typos.
 * Within a step, current data before overdue data, then shorter titles.
 */
export function searchDatasets<T extends Searchable>(query: string, pool: readonly T[], fuzzy?: (q: string) => T[]): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...pool]
  const tokens = words(q).filter((w) => !STOP_WORDS.has(w))
  if (tokens.length === 0) return []
  const topics = domainsForQuery(q).map((d) => d.id)

  const nowYear = new Date().getFullYear()
  const rank = (d: T) => {
    const title = d.name.toLowerCase()
    // A sub-series that names the query also lifts a dataset within its step ("inflation" inside a % collection).
    const inSeries = tokensMatch(tokens, [d.originalName, ...(d.searchHints ?? [])].flatMap(words))
    const domains = datasetDomainIds(d)
    const t = title === q ? 0
      : title.startsWith(q) ? 1
      : tokensMatch(tokens, words(d.name)) ? 2
      : topics.includes(domains[0]) ? 3
      : inSeries ? 4
      : domains.some((id) => topics.includes(id)) ? 5
      : -1
    return { d, t, inSeries, overdue: datasetRecency(d, nowYear).overdue }
  }

  const ranked = pool
    .map(rank)
    .filter((r) => r.t >= 0)
    .sort((a, b) => a.t - b.t
      || Number(b.inSeries) - Number(a.inSeries)
      || Number(a.overdue) - Number(b.overdue)
      || a.d.name.length - b.d.name.length
      || a.d.name.localeCompare(b.d.name))
    .map((r) => r.d)
  if (!fuzzy) return ranked
  const seen = new Set(ranked.map((d) => d.id))
  return [...ranked, ...fuzzy(q).filter((d) => !seen.has(d.id))]
}

/** Toggle one value in a list filter. */
export function toggleIn<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
}
