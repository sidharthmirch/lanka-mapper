'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import ExternalLink from '@/components/ui/ExternalLink'
import { yearCoverage } from '@/lib/timelineLabels'
import { datasetYearRange } from '@/lib/datasetRecency'
import { primaryDomain } from '@/lib/datasetDomains'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { SourceDetailView, SourceList } from './SourceInventory'
import { useAppStore } from '@/store'
import type { AppTab, DatasetManifestEntry, MeasureSpec } from '@/types'
import { PRESENTATION_TEXT_RULES } from '@/lib/presentationText'
import { sourceCarrier, sourceLine } from '@/lib/sourceLabels'
import { formatCount, measureUnitLabel } from '@/lib/formatDataValue'
import { formatDataTime, formatObservationPeriod, parseDataTime } from '@/lib/freshness'
import { datasetCitation, listPublishers, publisherOf, readerDescription, type Publisher } from '@/lib/sourceInventory'

/** A publisher row: the agency, or the compiler when the table names none. */
interface PublisherRow {
  id: string
  name: string
  about: string
  url: string | null
  datasets: DatasetManifestEntry[]
}

/** Datasets by publisher (publisherOf, recorded fields only). Publishers with no dataset are left out. */
function publisherRows(manifest: DatasetManifestEntry[], publishers: Publisher[]): PublisherRow[] {
  const byId = new Map<string, DatasetManifestEntry[]>()
  const unnamed: DatasetManifestEntry[] = []
  for (const d of manifest) {
    const p = publisherOf(d)
    if (p) byId.set(p.id, [...(byId.get(p.id) ?? []), d])
    else unnamed.push(d)
  }
  const rows: PublisherRow[] = publishers
    .filter((p) => byId.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, about: p.about, url: p.url, datasets: byId.get(p.id)! }))
  // Tables a collection carries without naming who published them, under the collection.
  const byCarrier = new Map<string, DatasetManifestEntry[]>()
  for (const d of unnamed) byCarrier.set(sourceCarrier(d), [...(byCarrier.get(sourceCarrier(d)) ?? []), d])
  for (const [carrier, datasets] of Array.from(byCarrier.entries())) {
    rows.push({ id: `unnamed-${carrier}`, name: `${carrier} (publisher not named)`, about: `Tables ${carrier} carries without naming the agency that published them.`, url: null, datasets })
  }
  for (const r of rows) r.datasets.sort((a, b) => a.name.localeCompare(b.name))
  return rows.sort((a, b) => (a.url ? 0 : 1) - (b.url ? 0 : 1) || a.name.localeCompare(b.name))
}

function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}


const BUTTON = 'min-h-[30px] rounded border border-rule-strong bg-surface px-2.5 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule'

interface SourcesContentProps {
  datasetManifest: DatasetManifestEntry[]
  activeDataset: DatasetManifestEntry | null
  measure: MeasureSpec
  onSelectDataset: (dataset: DatasetManifestEntry) => void
  onOpenTab: (tab: AppTab) => void
}

const KIND_LABEL: Record<MeasureSpec['kind'], string> = {
  count: 'Count',
  currency: 'Money',
  quantity: 'Quantity',
  percent: 'Percentage',
  rate: 'Rate',
  index: 'Index',
}

/** Provenance for the dataset on screen: who publishes it, where to find it, how to cite it. */
function ActiveDatasetSource({ dataset, measure, onOpenTab }: {
  dataset: DatasetManifestEntry
  measure: MeasureSpec
  onOpenTab: (tab: AppTab) => void
}) {
  const latest = formatObservationPeriod(dataset.latestObservation)
  const retrieved = parseDataTime(dataset.fetchedAt)
  const unit = measureUnitLabel(measure, 'table')
  const sorted = [...dataset.years].sort((a, b) => a - b)
  const citation = datasetCitation(dataset, sourceCarrier(dataset))
  const description = readerDescription(dataset)
  const facts: Array<[string, ReactNode]> = [
    ['Source', sourceLine(dataset)],
    ['Official page', citation.official
      ? <ExternalLink href={citation.official.url}>{citation.official.label}</ExternalLink>
      : <span className="text-ink-2">No official page recorded</span>],
  ]
  if (citation.copy) facts.push(['Copy used', <ExternalLink key="copy" href={citation.copy.url}>{citation.copy.label}</ExternalLink>])
  facts.push(
    // The count of years, then the span as every view writes it (projections marked).
    ['Coverage', sorted.length > 1 ? `${formatCount(sorted.length)} years, ${datasetYearRange(dataset)}` : datasetYearRange(dataset) || yearCoverage(sorted)],
    ['Licence', citation.licence
      ? <>{citation.licence.url ? <ExternalLink href={citation.licence.url}>{citation.licence.label}</ExternalLink> : citation.licence.label}{citation.licence.ofCopy ? <span className="text-ink-3"> (of the copy used by this site)</span> : null}</>
      : <span className="text-ink-2">Not recorded</span>],
    ['Geography', dataset.level === 'national' ? 'National' : `By ${dataset.level}`],
    ['Measures', `${KIND_LABEL[measure.kind]}${unit ? `, ${unit}` : ''}${measure.additive ? '' : '; regions are not added up'}`],
  )
  if (latest) facts.push(['Latest figure', latest])
  if (retrieved) facts.push(['Retrieved', formatDataTime(retrieved)])
  const qualityChanges = (dataset.presentationChanges ?? []).filter((c) => c.field === 'value')
  const displayChanges = (dataset.presentationChanges ?? []).filter((c) => c.field !== 'value')

  return (
    <section aria-labelledby="active-source-heading" data-testid="active-source" className="rounded border border-rule bg-surface p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {/* The rail names the dataset; this card is its record. */}
          <h2 id="active-source-heading" className="font-semi text-l font-bold text-ink">About this dataset</h2>
          {dataset.originalName && dataset.originalName !== dataset.name && (
            <p className="text-s text-ink-3">Catalog title: {dataset.originalName}</p>
          )}
        </div>
        <nav aria-label="Open this dataset" className="flex flex-wrap gap-1.5">
          {dataset.hasGeo && <button type="button" onClick={() => onOpenTab('map')} className={BUTTON}>Show on map</button>}
          {dataset.hasTime && <button type="button" onClick={() => onOpenTab('plots')} className={BUTTON}>Plot</button>}
          <button type="button" onClick={() => onOpenTab('table')} className={BUTTON}>Table</button>
        </nav>
      </div>
      {description && (
        <p className="mt-2 max-w-[72ch] text-m text-ink-2">{description}</p>
      )}
      <dl className="mt-3 grid gap-x-6 gap-y-1 text-s sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label} className="flex gap-2 border-b border-rule pb-1">
            <dt className="w-32 shrink-0 text-ink-2">{label}</dt>
            <dd className="min-w-0 text-ink [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 text-s">
        <p className="label">Cite as</p>
        <p data-testid="cite-as" className="max-w-[90ch] text-ink [overflow-wrap:anywhere]">{citation.citeAs}</p>
      </div>
      {dataset.citation && (
        <details className="mt-1 text-s text-ink-3">
          <summary className="cursor-pointer text-ink-2 hover:text-ink hover:underline">Technical detail</summary>
          <div className="mt-1 space-y-0.5 border-l border-rule pl-2 [overflow-wrap:anywhere]">
            <p>Tables used: {dataset.citation}</p>
            {dataset.citationUrl && <p>{dataset.citationUrl}</p>}
          </div>
        </details>
      )}
      {qualityChanges.length > 0 && (
        <div data-testid="data-quality-findings" className="mt-3 border-t border-rule pt-2">
          <h3 className="label">Corrections after review (the source&apos;s files are unchanged)</h3>
          <ul className="mt-1 space-y-0.5 text-s text-ink-2">
            {qualityChanges.map((change) => (
              <li key={`${change.from}-${change.to}`}>
                <span className="num">{change.from}</span> → <span className="font-semibold text-ink">{change.to}</span>
                <span className="text-ink-3"> · {change.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {displayChanges.length > 0 && (
        <div className="mt-3 border-t border-rule pt-2">
          <h3 className="label">Display adjustments (the source&apos;s figures are unchanged)</h3>
          <ul className="mt-1 space-y-0.5 text-s text-ink-2">
            {displayChanges.map((change) => (
              <li key={`${change.field}-${change.from}-${change.to}`}>
                <span className="capitalize">{change.field}</span>: <span>{change.from || '(blank)'}</span> → <span className="font-semibold text-ink">{change.to || '(none)'}</span>
                <span className="text-ink-3"> · {change.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

export default function SourcesContent({ datasetManifest, activeDataset, measure, onSelectDataset, onOpenTab }: SourcesContentProps) {
  // The open source (URL `?tab=sources&source=`); null shows the source list.
  const sourceView = useAppStore((s) => s.sourceView)
  const rows = useMemo(() => publisherRows(datasetManifest, listPublishers()), [datasetManifest])
  const activeRow = useMemo(
    () => (activeDataset ? rows.find((r) => r.datasets.some((d) => d.id === activeDataset.id)) ?? null : null),
    [rows, activeDataset],
  )
  // Open on the active dataset: its publisher starts expanded.
  const [expanded, setExpanded] = useState<string | null>(activeRow?.id ?? null)
  const topRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (activeRow) setExpanded(activeRow.id)
    topRef.current?.scrollTo({ top: 0 })
  }, [activeRow])
  useEffect(() => {
    if (!sourceView?.section) topRef.current?.scrollTo({ top: 0 })
  }, [sourceView?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={topRef} className="h-full min-h-0 overflow-y-auto overscroll-contain px-3 py-4 text-ink sm:px-6">
      <div className="mx-auto max-w-[72rem]">
        {sourceView ? (
          <SourceDetailView
            sourceId={sourceView.id}
            section={sourceView.section}
            datasetManifest={datasetManifest}
            activeDatasetId={activeDataset?.id ?? null}
            onOpenTab={onOpenTab}
          />
        ) : (
        <>
        {activeDataset && (
          <ActiveDatasetSource dataset={activeDataset} measure={measure} onOpenTab={onOpenTab} />
        )}

        <SourceList />

        <section aria-labelledby="publishers-heading" className="mt-8">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="publishers-heading" className="font-semi text-l font-bold text-ink">Publishers</h2>
            <span className="num text-s text-ink-3">{formatCount(rows.length)}</span>
          </div>
          <p className="mt-1 max-w-[72ch] text-s text-ink-2">
            The agencies and institutions that publish the figures, whichever collection the site reads them from.
            Expand one to list its datasets, and select a dataset to open it.
          </p>

          <ul className="mt-2 divide-y divide-rule border-y border-rule">
            {rows.map((row) => {
              const connected = row.datasets
              const isOpen = expanded === row.id
              const panelId = `publisher-${row.id.replace(/\W+/g, '-').toLowerCase()}`
              const carriers = Array.from(new Set(connected.map((d) => sourceCarrier(d)))).filter((c) => c !== row.name)
              return (
                <li key={row.id} className="py-2">
                  <div className="grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_auto] sm:items-baseline">
                    <div className="min-w-0">
                      {row.url
                        ? <ExternalLink href={row.url} className="text-m">{row.name}</ExternalLink>
                        : <span className="text-m font-semibold text-ink">{row.name}</span>}
                      {row.url && <span className="block truncate text-s text-ink-3">{hostLabel(row.url)}</span>}
                    </div>
                    <p className="text-s text-ink-2">
                      {row.about}
                      {carriers.length > 0 && <span className="block text-ink-3">Read through {carriers.join(' and ')}.</span>}
                    </p>
                    <div className="flex items-center gap-2 sm:justify-end">
                      <button
                        type="button"
                        onClick={() => setExpanded(isOpen ? null : row.id)}
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        className="flex min-h-[28px] shrink-0 items-center gap-1 rounded border border-rule-strong bg-surface px-2 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule aria-expanded:border-ink"
                      >
                        <span className="num">{formatCount(connected.length)}</span>
                        <span>{connected.length === 1 ? 'dataset' : 'datasets'}</span>
                        <ExpandMoreIcon sx={{ fontSize: 16, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 150ms ease' }} />
                      </button>
                    </div>
                  </div>

                  {isOpen && (() => {
                    // Group a publisher's datasets by topic (the catalog's one topic vocabulary); "Other" goes last.
                    const groups = new Map<string, typeof connected>()
                    for (const d of connected) {
                      const key = primaryDomain(d).label || 'Other'
                      const list = groups.get(key)
                      if (list) list.push(d)
                      else groups.set(key, [d])
                    }
                    const ordered = Array.from(groups.entries()).sort((a, b) => (
                      a[0] === 'Other' ? 1 : b[0] === 'Other' ? -1 : a[0].localeCompare(b[0])
                    ))
                    const showHeadings = ordered.length > 1 || ordered[0]?.[0] !== 'Other'
                    return (
                      <div id={panelId} className="mt-2 max-h-[300px] space-y-2 overflow-y-auto overscroll-contain rounded border border-rule bg-surface p-1.5">
                        {ordered.map(([cat, items]) => (
                          <div key={cat}>
                            {showHeadings && (
                              <h3 className="label mb-0.5 flex items-baseline gap-1.5 px-1.5">
                                <span>{cat}</span>
                                <span className="num font-normal text-ink-3">{formatCount(items.length)}</span>
                              </h3>
                            )}
                            <ul className="space-y-0.5">
                              {items.map((d) => {
                                const current = d.id === activeDataset?.id
                                return (
                                  <li key={d.id}>
                                    <button
                                      type="button"
                                      onClick={() => onSelectDataset(d)}
                                      aria-current={current ? 'true' : undefined}
                                      className={`group flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-fill active:bg-rule ${current ? 'bg-fill' : ''}`}
                                    >
                                      <span className="min-w-0 flex-1">
                                        <span className={`block truncate text-s text-ink group-hover:underline ${current ? 'font-semibold' : ''}`} title={d.name}>
                                          {d.name}{current ? <span className="font-normal text-ink-3"> (on screen)</span> : null}
                                        </span>
                                        {sourceCarrier(d) !== row.name && <span className="block truncate text-s text-ink-3">Via {sourceCarrier(d)}</span>}
                                      </span>
                                      <span className="shrink-0 text-s capitalize text-ink-3">{d.level}</span>
                                      {d.years.length > 0 && (
                                        <span className="num shrink-0 text-s text-ink-3">{datasetYearRange(d)}</span>
                                      )}
                                    </button>
                                  </li>
                                )
                              })}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )
                  })()}
                </li>
              )
            })}
          </ul>
        </section>

        <details aria-label="Spelling corrections" className="group/spell mt-8 text-s text-ink-2">
          <summary className="cursor-pointer">
            <span className="num">{formatCount(PRESENTATION_TEXT_RULES.length)}</span> spellings corrected
            <span className="text-link group-open/spell:hidden"> · Show</span>
            <span className="hidden text-link group-open/spell:inline"> · Hide</span>
          </summary>
          <p className="mt-1 max-w-[72ch]">
            Recurring misspellings in the sources are corrected where they are shown. The sources&apos; own files are
            not changed; title and unit changes for a dataset are listed in its record above.
          </p>
          <ul className="mt-2 grid gap-x-5 gap-y-1 border-y border-rule py-2 sm:grid-cols-2 xl:grid-cols-3">
            {PRESENTATION_TEXT_RULES.map((rule) => (
              <li key={rule.from} className="flex min-w-0 items-baseline gap-1.5">
                <span className="shrink-0 text-ink-3">{rule.from}</span>
                <span aria-hidden="true" className="text-ink-3">→</span>
                <span className="font-semibold text-ink">{rule.to}</span>
              </li>
            ))}
          </ul>
        </details>

        <p className="mt-6 text-s text-ink-3">
          Publisher and source links open in a new tab. The National Data Archive&apos;s studies are listed on its source page.
        </p>
        </>
        )}
      </div>
    </div>
  )
}
