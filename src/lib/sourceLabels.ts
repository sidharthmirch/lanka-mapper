import type { DatasetManifestEntry, DatasetSource } from '@/types'
import { sourceIdForDataset } from '@/lib/sourceInventory'
import { publisherOf } from '@/lib/datasetFilters'

/** The one name for each catalogue the app reads, used in every view. */
const CATALOG_NAME: Record<DatasetSource, string> = {
  ldflk: 'Lanka Data Foundation',
  nuuuwan: 'Lanka Data Search',
  local: 'data.gov.lk',
}

/** Curated datasets come from one of three places (src/data/source-inventory.json). */
const CURATED_CARRIER: Record<string, string> = {
  'data-gov-lk': 'data.gov.lk',
  'dcs-census': 'Dept. of Census & Statistics',
  'cbsl-ess': 'Central Bank of Sri Lanka',
}

type Sourced = Pick<DatasetManifestEntry, 'id' | 'source'> & Partial<Pick<DatasetManifestEntry, 'secondarySource' | 'name' | 'originalName'>>

/** Where the app got the dataset: the catalogue, or for curated tables the site they were taken from. */
export function sourceCarrier(d: Sourced): string {
  if (d.source !== 'local') return CATALOG_NAME[d.source]
  return CURATED_CARRIER[sourceIdForDataset(d.id) ?? ''] ?? CATALOG_NAME.local
}

/**
 * How a dataset's source is written, everywhere: the publisher, then where the
 * app got it ("CBSL via Lanka Data Search"), or one name when they are the same.
 * `publisher` overrides the entry's own (the Sources tab works some out by agency).
 */
export function sourceLine(d: Sourced, publisher?: string | null): string {
  const carrier = sourceCarrier(d)
  // Collections tag publishers with ids ("WORLD_BANK") or not at all; the shared publisher rule gives the name the filters use.
  const known = publisherOf(d)
  const resolved = d.source !== 'local' && !['other', 'ldflk', 'data-gov-lk'].includes(known.id) ? known.label : d.secondarySource
  const named = (publisher ?? resolved)?.trim()
  if (!named) return carrier
  return named.toLowerCase().includes(carrier.toLowerCase()) ? named : `${named} via ${carrier}`
}
