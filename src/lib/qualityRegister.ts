/**
 * The reviewed data-quality register (src/data/data-quality.json), applied by
 * the data layer and read by every view. Upstream snapshots are never edited:
 *
 *   - flag:     the value stays, marked suspect wherever it appears, and is left
 *               out of class breaks and the legend's min / max;
 *   - withhold: the value is treated as no data for that region-year, with the
 *               reason shown where the value would be;
 *   - purge:    the dataset (or metric) is removed from the catalog and listed
 *               in the Sources tab;
 *   - note:     shown in the Sources tab only (a level shift that is real).
 *
 * Findings come from `npm run audit:data` (scripts/audit-data-quality.mjs,
 * detector in src/lib/dataQuality.ts) and are reviewed by hand.
 */
import raw from '@/data/data-quality.json'
import type { DatasetManifestEntry, DatasetPresentationChange } from '@/types'
import type { QualityAction, QualityKind } from './dataQuality'

export interface QualityEntry {
  datasetId: string
  metric?: string
  region?: string
  year?: number
  untilYear?: number
  duplicateOf?: string
  kind: QualityKind
  action: QualityAction
  /** The numbers behind the finding, in plain words. */
  evidence: string
  reviewedAt: string
  /** 'audit' entries are re-found by the detector; 'manual' ones were added by a reviewer. */
  origin?: 'audit' | 'manual'
}

interface RegisterFile {
  version: number
  entries: QualityEntry[]
}

const FILE_ENTRIES: QualityEntry[] = (raw as unknown as RegisterFile).entries ?? []

let enabled = true
let override: QualityEntry[] | null = null

/** The audit scans raw upstream values, so it switches the register off. */
export function setQualityRegisterEnabled(on: boolean): void {
  enabled = on
}

/** Tests substitute their own entries (null restores the committed register). */
export function setQualityEntries(entries: QualityEntry[] | null): void {
  override = entries
}

export function qualityEntries(): QualityEntry[] {
  if (!enabled) return []
  return override ?? FILE_ENTRIES
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

/** "Southern Province" ≡ "southern"; district names as they are. */
function regionKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+(province|district)$/, '').replace(/[\s_-]+/g, ' ')
}

function metricMatches(entryMetric: string | undefined, metric: string | null | undefined): boolean {
  return !entryMetric || !metric || entryMetric === metric
}

function regionMatches(entryRegion: string | undefined, region: string): boolean {
  return !entryRegion || regionKey(entryRegion) === regionKey(region)
}

function yearMatches(entry: QualityEntry, year: number): boolean {
  if (entry.year === undefined) return true
  return year >= entry.year && year <= (entry.untilYear ?? entry.year)
}

export interface ValueQuality {
  action: 'flag' | 'withhold'
  kind: QualityKind
  evidence: string
  /** One plain line for tooltips and table titles. */
  text: string
}

const KIND_PHRASE: Record<QualityKind, string> = {
  spike: 'upstream value looks wrong',
  'placeholder-zero': 'upstream reports 0, which looks like a gap rather than a real zero',
  'dead-series': 'upstream reports 0 everywhere',
  'constant-series': 'upstream repeats one value every year',
  'duplicate-series': 'same figures as another dataset',
  'copied-row': 'upstream repeats another region’s figures',
  'swapped-columns': 'upstream figures look swapped with another table',
  'level-shift': 'the series changes definition here',
}

/** "Withheld: upstream value looks wrong (46,622 GWh in 2001 vs about 460 in neighbouring years)". */
export function qualityText(action: 'flag' | 'withhold', kind: QualityKind, evidence: string): string {
  return `${action === 'withhold' ? 'Withheld' : 'Suspect value'}: ${KIND_PHRASE[kind]} (${evidence})`
}

/** The flag or withhold that applies to one value; withhold wins. Null when the value is clean. */
export function valueQuality(
  datasetId: string | null | undefined,
  metric: string | null | undefined,
  region: string,
  year: number,
  entries: readonly QualityEntry[] = qualityEntries(),
): ValueQuality | null {
  if (!datasetId) return null
  let found: QualityEntry | null = null
  for (const e of entries) {
    if (e.datasetId !== datasetId || (e.action !== 'flag' && e.action !== 'withhold')) continue
    if (!metricMatches(e.metric, metric) || !regionMatches(e.region, region) || !yearMatches(e, year)) continue
    if (!found || (e.action === 'withhold' && found.action === 'flag')) found = e
  }
  if (!found) return null
  const action = found.action as 'flag' | 'withhold'
  return { action, kind: found.kind, evidence: found.evidence, text: qualityText(action, found.kind, found.evidence) }
}

/** Entries of one dataset (any action), for the Sources tab. */
export function datasetQualityEntries(datasetId: string, entries: readonly QualityEntry[] = qualityEntries()): QualityEntry[] {
  return entries.filter((e) => e.datasetId === datasetId)
}

/** Predicate over (region, year) for the flagged values of a dataset × metric; null when there are none. */
export function flaggedPredicate(
  datasetId: string | null | undefined,
  metric: string | null | undefined,
  entries: readonly QualityEntry[] = qualityEntries(),
): ((region: string, year: number) => boolean) | null {
  if (!datasetId) return null
  const own = entries.filter((e) => e.datasetId === datasetId && e.action === 'flag' && metricMatches(e.metric, metric))
  if (own.length === 0) return null
  return (region, year) => own.some((e) => regionMatches(e.region, region) && yearMatches(e, year))
}

// ---------------------------------------------------------------------------
// Applying withholds to values
// ---------------------------------------------------------------------------

/** Series points with withheld region-years removed (new arrays; input untouched). */
export function withholdSeries<T extends { name: string; values: Record<number, number> }>(
  datasetId: string,
  metric: string | null | undefined,
  points: readonly T[],
  entries: readonly QualityEntry[] = qualityEntries(),
): T[] {
  const own = entries.filter((e) => e.datasetId === datasetId && e.action === 'withhold' && metricMatches(e.metric, metric))
  if (own.length === 0) return [...points]
  return points
    .map((p) => {
      const values: Record<number, number> = {}
      let changed = false
      for (const [y, v] of Object.entries(p.values)) {
        if (own.some((e) => regionMatches(e.region, p.name) && yearMatches(e, Number(y)))) changed = true
        else values[Number(y)] = v
      }
      return changed ? { ...p, values } : p
    })
    .filter((p) => Object.keys(p.values).length > 0)
}

/** One year's region rows with withheld regions removed. `regionOf` names the row's region. */
export function withholdRows<T>(
  datasetId: string | null | undefined,
  metric: string | null | undefined,
  year: number,
  rows: readonly T[],
  regionOf: (row: T) => string,
  entries: readonly QualityEntry[] = qualityEntries(),
): T[] {
  if (!datasetId) return [...rows]
  return rows.filter((row) => valueQuality(datasetId, metric, regionOf(row), year, entries)?.action !== 'withhold')
}

// ---------------------------------------------------------------------------
// Applying the register to the catalog
// ---------------------------------------------------------------------------

function whereText(e: QualityEntry): string {
  const years = e.year === undefined ? 'all years' : e.untilYear !== undefined && e.untilYear !== e.year ? `${e.year}–${e.untilYear}` : String(e.year)
  const region = e.region ?? (e.year === undefined ? '' : 'all regions')
  return [e.metric, region, years].filter(Boolean).join(', ')
}

const ACTION_TEXT: Record<QualityAction, string> = {
  flag: 'Shown, marked suspect, left out of the colour scale',
  withhold: 'Treated as no data',
  purge: 'Removed',
  note: 'Shown as published',
}

/** One Sources-tab line per reviewed finding. */
export function qualityPresentationChange(e: QualityEntry): DatasetPresentationChange {
  return { field: 'value', from: whereText(e), to: ACTION_TEXT[e.action], reason: e.evidence }
}

function isWholeYearWithhold(e: QualityEntry): boolean {
  return e.action === 'withhold' && !e.region && e.year !== undefined
}

/**
 * Remove purged datasets and metrics; drop years withheld for every region;
 * record every other finding as a presentation change. Returns the purged
 * entries so the Sources tab can list them.
 */
export function applyCatalogQuality(
  manifest: readonly DatasetManifestEntry[],
  entries: readonly QualityEntry[] = qualityEntries(),
): { manifest: DatasetManifestEntry[]; purged: QualityEntry[] } {
  if (entries.length === 0) return { manifest: [...manifest], purged: [] }
  const ids = new Set(manifest.map((m) => m.id))
  const purged = entries.filter((e) => e.action === 'purge' && ids.has(e.datasetId))
  const purgedDatasets = new Set(purged.filter((e) => !e.metric).map((e) => e.datasetId))
  const out: DatasetManifestEntry[] = []
  for (const entry of manifest) {
    if (purgedDatasets.has(entry.id)) continue
    const own = entries.filter((e) => e.datasetId === entry.id)
    if (own.length === 0) {
      out.push(entry)
      continue
    }
    let next: DatasetManifestEntry = { ...entry }
    const purgedMetrics = new Set(own.filter((e) => e.action === 'purge' && e.metric).map((e) => e.metric!))
    if (purgedMetrics.size > 0) {
      const metrics = next.metrics.filter((m) => !purgedMetrics.has(m))
      if (metrics.length === 0) continue
      const drop = <V>(rec: Record<string, V> | undefined) => (rec ? Object.fromEntries(Object.entries(rec).filter(([m]) => !purgedMetrics.has(m))) : undefined)
      next = {
        ...next,
        metrics,
        defaultMetric: purgedMetrics.has(next.defaultMetric) ? metrics[0] : next.defaultMetric,
        ...(next.metricUnits ? { metricUnits: drop(next.metricUnits) } : {}),
        ...(next.metricMeasures ? { metricMeasures: drop(next.metricMeasures) } : {}),
      }
    }
    // A year withheld for every region (and every metric) leaves the time axis.
    const wholeYears = own.filter((e) => isWholeYearWithhold(e) && (!e.metric || next.metrics.length === 1))
    if (wholeYears.length > 0) {
      const years = next.years.filter((y) => !wholeYears.some((e) => yearMatches(e, y)))
      if (years.length > 0) next = { ...next, years, hasTime: years.length > 1 }
    }
    next.presentationChanges = [
      ...(next.presentationChanges ?? []),
      ...own.filter((e) => e.action !== 'purge').map(qualityPresentationChange),
    ]
    out.push(next)
  }
  return { manifest: out, purged }
}
