'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import {
  CatalogProviderPills,
  type CatalogUpstreamProvider,
} from '@/components/ui/CatalogProviderPills'
import NadaArchive from './NadaArchive'
import type { AppTab, DatasetManifestEntry, MeasureSpec } from '@/types'
import { PRESENTATION_TEXT_RULES } from '@/lib/presentationText'
import { sourceFullLabel } from '@/lib/sourceLabels'
import { measureUnitLabel } from '@/lib/formatDataValue'
import { formatDataTime, formatObservationPeriod, parseDataTime } from '@/lib/freshness'
import { getPurgedDatasets } from '@/services/dataService'

const LDFLK_PORTAL = 'https://ldflk.github.io/datasets/'
const LDFLK_REPO = 'https://github.com/LDFLK/datasets'
const LDS_PORTAL = 'https://nuuuwan.github.io/lanka_data_search/'
const LDS_REPO = 'https://github.com/nuuuwan/lanka_data_timeseries'
const LDS_PAPER = 'https://arxiv.org/abs/2510.04124'
const GOV_PORTAL = 'https://data.gov.lk/'
const CBSL_STATS = 'https://www.cbsl.gov.lk/en/statistics'

interface UpstreamSource {
  name: string
  description: string
  provider: CatalogUpstreamProvider
  /** Official agency / institution site. */
  url: string
  /**
   * How catalog datasets are linked back to this agency:
   * `sourceIds` matches nuuuwan/LDS `secondarySource` (the source_id, e.g. CBSL,
   * IMF); `keywords` matches LDFLK dataset names (which encode the agency).
   */
  sourceIds?: string[]
  keywords?: string[]
  /** Matches every curated `source: 'local'` dataset (data.gov.lk / CBSL). */
  matchLocal?: boolean
}

const UPSTREAM_SOURCES: UpstreamSource[] = ([
  {
    name: 'Asian Development Bank',
    description: 'Multilateral development finance, projects, and economic indicators.',
    provider: 'lds',
    url: 'https://www.adb.org/countries/sri-lanka/main',
    sourceIds: ['adb'],
  },
  {
    name: 'Central Bank of Sri Lanka',
    description: 'Monetary and financial statistics, reserves, and macroeconomic series.',
    provider: 'lds',
    url: 'https://www.cbsl.gov.lk/',
    sourceIds: ['cbsl'],
  },
  {
    name: 'Department of Immigration and Emigration',
    description:
      'Immigration statistics including asylum seekers, deportations, and visa-related data.',
    provider: 'ldflk',
    url: 'https://www.immigration.gov.lk/',
    keywords: ['asylum', 'deportation', 'refugee', 'refused entry', 'immigration', 'emigration'],
  },
  {
    name: 'Department of Motor Traffic, Sri Lanka',
    description: 'Vehicle registrations and motor traffic administrative data.',
    provider: 'lds',
    url: 'https://dmt.gov.lk/',
    sourceIds: ['dmtlk', 'dmt'],
    keywords: ['motor traffic', 'vehicle'],
  },
  {
    name: 'Government Gazette, Sri Lanka',
    description: 'Official government documents, acts, and legal notices.',
    provider: 'ldflk',
    url: 'https://documents.gov.lk/',
    keywords: ['gazette'],
  },
  {
    name: 'International Monetary Fund',
    description: 'Cross-country macroeconomic and financial data relevant to Sri Lanka.',
    provider: 'lds',
    url: 'https://www.imf.org/en/Countries/LKA',
    sourceIds: ['imf'],
  },
  {
    name: 'Ministry of Foreign Affairs',
    description: 'Diplomatic communications, media releases, and cadre management data.',
    provider: 'ldflk',
    url: 'https://mfa.gov.lk/',
    keywords: ['ministry', 'mission', 'foreign affairs', 'cadre', 'legal division', 'staff of', 'president ', 'prime minister', 'news from other'],
  },
  {
    name: 'Sri Lanka Open Data (data.gov.lk)',
    description:
      'National open-data portal (and CBSL ESS tables): district and provincial census, labour, poverty, crime and economic series curated into this catalog.',
    provider: 'gov',
    url: 'https://data.gov.lk/',
    matchLocal: true,
  },
  {
    name: 'Sri Lanka Bureau of Foreign Employment',
    description:
      'Foreign employment registrations, departures, remittances, and complaints data.',
    provider: 'ldflk',
    url: 'https://www.slbfe.lk/',
    keywords: ['slbfe', 'remittance', 'foreign exchange earnings', 'complaints'],
  },
  {
    name: 'Sri Lanka Tourism Development Authority',
    description: 'Tourism statistics, arrivals, accommodations, and revenue data.',
    provider: 'both',
    url: 'https://www.sltda.gov.lk/',
    sourceIds: ['sltda'],
    keywords: ['accommodation', 'tourist', 'tourism', 'occupancy', 'arrival', 'resort', 'source market', 'receipts', 'attraction', 'visitors'],
  },
  {
    name: 'World Bank',
    description: 'Development indicators and series published by the World Bank.',
    provider: 'lds',
    url: 'https://www.worldbank.org/en/country/srilanka',
    sourceIds: ['world_bank', 'worldbank', 'wb'],
  },
] as UpstreamSource[]).sort((a, b) => a.name.localeCompare(b.name))

function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Datasets in the catalog attributable to this agency. */
function datasetsForAgency(manifest: DatasetManifestEntry[], agency: UpstreamSource): DatasetManifestEntry[] {
  return manifest.filter((d) => {
    if (agency.matchLocal && d.source === 'local') return true
    if (d.secondarySource && agency.sourceIds?.includes(d.secondarySource.toLowerCase())) return true
    if (agency.keywords && d.source === 'ldflk') {
      const hay = `${d.name} ${d.description ?? ''} ${d.path}`.toLowerCase()
      if (agency.keywords.some((k) => hay.includes(k))) return true
    }
    return false
  })
}

function yearLabel(years: number[]): string {
  if (years.length === 0) return ''
  if (years.length === 1) return `${years[0]}`
  return `${years[0]}–${years[years.length - 1]}`
}

interface Catalogue {
  name: string
  provides: string
  licence: { label: string; href?: string }
  links: Array<{ label: string; href: string }>
}

const CATALOGUES: Catalogue[] = [
  {
    name: 'Lanka Data Foundation (LDFLK)',
    provides: 'Open datasets and documentation from the Lanka Data Foundation catalog.',
    licence: { label: 'Apache-2.0', href: 'https://github.com/LDFLK/datasets/blob/main/LICENSE' },
    links: [
      { label: 'Browse datasets', href: LDFLK_PORTAL },
      { label: 'Contribute on GitHub', href: LDFLK_REPO },
    ],
  },
  {
    name: 'Lanka Data Search (LDS)',
    provides: "Search and discovery over nuuuwan's consolidated Lankan data timeseries.",
    licence: { label: 'See the repository', href: LDS_REPO },
    links: [
      { label: 'Open Lanka Data Search', href: LDS_PORTAL },
      { label: 'nuuuwan/lanka_data_timeseries', href: LDS_REPO },
      { label: 'Pipeline paper, arXiv:2510.04124', href: LDS_PAPER },
    ],
  },
  {
    name: 'Sri Lanka Open Data (data.gov.lk) and CBSL',
    provides: 'District and provincial census, labour, poverty and crime tables curated from the national open-data portal and CBSL. (sldpi.lk is not a live host; data.gov.lk is the national portal.)',
    licence: { label: 'Not specified by the publisher; cited as the source' },
    links: [
      { label: 'Browse data.gov.lk', href: GOV_PORTAL },
      { label: 'CBSL statistics', href: CBSL_STATS },
    ],
  },
]

function ExternalLink({ href, children, className = '' }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`font-semibold text-link underline hover:decoration-2 ${className}`}>
      {children}
      <OpenInNewIcon sx={{ fontSize: 14, ml: '2px', verticalAlign: '-2px' }} aria-hidden />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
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

/** Provenance for the dataset on screen: who publishes it, what it measures, how fresh it is. */
function ActiveDatasetSource({ dataset, measure, agencyName, onOpenTab }: {
  dataset: DatasetManifestEntry
  measure: MeasureSpec
  agencyName: string | null
  onOpenTab: (tab: AppTab) => void
}) {
  const latest = formatObservationPeriod(dataset.latestObservation)
  const fetched = parseDataTime(dataset.fetchedAt)
  const unit = measureUnitLabel(measure, 'table')
  const sorted = [...dataset.years].sort((a, b) => a - b)
  const facts: Array<[string, string]> = [
    ['Published by', dataset.secondarySource || agencyName || sourceFullLabel(dataset.source)],
    ['Catalog', sourceFullLabel(dataset.source)],
    ['Coverage', sorted.length > 1 ? `${sorted.length} years, ${sorted[0]}–${sorted[sorted.length - 1]}` : `${sorted[0] ?? 'no years'}`],
    ['Geography', dataset.level === 'national' ? 'National' : `By ${dataset.level}`],
    ['Measures', `${KIND_LABEL[measure.kind]}${unit ? `, ${unit}` : ''}${measure.additive ? '' : '; regions are not summed'}`],
  ]
  if (latest) facts.push(['Latest observation', latest])
  if (fetched) facts.push(['Fetched', formatDataTime(fetched)])
  const qualityChanges = (dataset.presentationChanges ?? []).filter((c) => c.field === 'value')
  const displayChanges = (dataset.presentationChanges ?? []).filter((c) => c.field !== 'value')

  return (
    <section aria-labelledby="active-source-heading" data-testid="active-source" className="rounded border border-rule bg-surface p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="active-source-heading" className="font-semi text-l font-bold text-ink">{dataset.name}</h2>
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
      {dataset.description && (
        <p className="mt-2 max-w-[72ch] text-m text-ink-2">{dataset.description}</p>
      )}
      <dl className="mt-3 grid gap-x-6 gap-y-1 text-s sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label} className="flex gap-2 border-b border-rule pb-1">
            <dt className="w-32 shrink-0 text-ink-2">{label}</dt>
            <dd className="min-w-0 text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {dataset.citation && (
        <p className="mt-3 text-s text-ink-2">
          Cite as{' '}
          {dataset.citationUrl
            ? <ExternalLink href={dataset.citationUrl}>{dataset.citation}</ExternalLink>
            : <span className="text-ink">{dataset.citation}</span>}
        </p>
      )}
      {qualityChanges.length > 0 && (
        <div data-testid="data-quality-findings" className="mt-3 border-t border-rule pt-2">
          <h3 className="label">Reviewed upstream data issues (source files unchanged)</h3>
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
          <h3 className="label">Display adjustments (source values unchanged)</h3>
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

/**
 * Datasets the reviewed data-quality register removed from the catalog
 * (src/data/data-quality.json): listed with the reason, so nothing disappears
 * silently.
 */
function PurgedDatasets({ manifestSize }: { manifestSize: number }) {
  // Re-read when the catalog changes size (a sync rebuilds the purge list).
  const purged = useMemo(() => getPurgedDatasets(), [manifestSize]) // eslint-disable-line react-hooks/exhaustive-deps
  if (purged.length === 0) return null
  return (
    <section aria-labelledby="purged-heading" data-testid="purged-datasets" className="mt-8">
      <h2 id="purged-heading" className="font-semi text-l font-bold text-ink">Removed from the catalog</h2>
      <p className="mt-1 max-w-[72ch] text-s text-ink-2">
        These upstream datasets have nothing usable in them, so they are not offered for mapping or plotting.
      </p>
      <ul className="mt-2 divide-y divide-rule border-y border-rule text-s text-ink-2">
        {purged.map((p) => (
          <li key={`${p.datasetId}-${p.metric ?? ''}`} className="py-1.5">
            <span className="font-semibold text-ink">{p.name}</span>
            {p.metric ? <span>, {p.metric}</span> : null}
            <span> · {p.evidence}</span>
            <span className="block text-ink-3">{p.datasetId}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function SourcesContent({ datasetManifest, activeDataset, measure, onSelectDataset, onOpenTab }: SourcesContentProps) {
  const activeAgency = useMemo(
    () => (activeDataset ? UPSTREAM_SOURCES.find((agency) => datasetsForAgency([activeDataset], agency).length > 0) ?? null : null),
    [activeDataset],
  )
  // Open on the active dataset: its agency starts expanded.
  const [expanded, setExpanded] = useState<string | null>(activeAgency?.name ?? null)
  const topRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (activeAgency) setExpanded(activeAgency.name)
    topRef.current?.scrollTo({ top: 0 })
  }, [activeAgency])

  const connectedByAgency = useMemo(() => {
    const map = new Map<string, DatasetManifestEntry[]>()
    for (const agency of UPSTREAM_SOURCES) {
      map.set(
        agency.name,
        datasetsForAgency(datasetManifest, agency).sort((a, b) => a.name.localeCompare(b.name)),
      )
    }
    return map
  }, [datasetManifest])

  return (
    <div ref={topRef} className="h-full min-h-0 overflow-y-auto overscroll-contain px-3 py-4 text-ink sm:px-6">
      <div className="mx-auto max-w-[72rem]">
        {activeDataset && (
          <ActiveDatasetSource dataset={activeDataset} measure={measure} agencyName={activeAgency?.name ?? null} onOpenTab={onOpenTab} />
        )}

        <section aria-labelledby="catalogues-heading" className="mt-8">
          <h2 id="catalogues-heading" className="font-semi text-l font-bold text-ink">Data sources</h2>
          <p className="mt-1 max-w-[72ch] text-m text-ink-2">
            Lanka Mapper joins an open catalog from the{' '}
            <strong className="font-semibold text-ink">Lanka Data Foundation (LDFLK)</strong> with live series from{' '}
            <strong className="font-semibold text-ink">Lanka Data Search (LDS)</strong>, built on nuuuwan&apos;s timeseries
            work, plus a <strong className="font-semibold text-ink">curated layer</strong> of district and provincial tables
            from <strong className="font-semibold text-ink">data.gov.lk</strong> and the Central Bank.
          </p>
          <div className="mt-3 overflow-x-auto rounded border border-rule bg-surface">
            <table data-testid="catalogue-table" className="w-full min-w-[40rem] border-collapse text-left text-s">
              <thead>
                <tr className="border-b border-ink bg-fill">
                  <th scope="col" className="label px-3 py-1.5">Source</th>
                  <th scope="col" className="label px-3 py-1.5">What it provides</th>
                  <th scope="col" className="label px-3 py-1.5">Licence</th>
                  <th scope="col" className="label px-3 py-1.5">Links</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule align-top">
                {CATALOGUES.map((c) => (
                  <tr key={c.name}>
                    <th scope="row" className="w-[13rem] px-3 py-2 font-semibold text-ink">{c.name}</th>
                    <td className="px-3 py-2 text-ink-2">{c.provides}</td>
                    <td className="w-[11rem] px-3 py-2 text-ink-2">
                      {c.licence.href ? <ExternalLink href={c.licence.href}>{c.licence.label}</ExternalLink> : c.licence.label}
                    </td>
                    <td className="w-[15rem] px-3 py-2">
                      <ul className="space-y-0.5">
                        {c.links.map((l) => <li key={l.href}><ExternalLink href={l.href}>{l.label}</ExternalLink></li>)}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="adjustments-heading" className="mt-8">
          <h2 id="adjustments-heading" className="font-semi text-l font-bold text-ink">Presentation adjustments</h2>
          <p className="mt-1 max-w-[72ch] text-s text-ink-2">
            To keep maps, charts and tables readable, the corrections below are applied at presentation time, only where
            they occur. Source values are not rewritten; catalog-title and unit changes are listed beneath each affected
            dataset when you expand its source.
          </p>
          <ul className="mt-2 grid gap-x-5 gap-y-1 border-y border-rule py-2 text-s text-ink-2 sm:grid-cols-2 xl:grid-cols-3">
            {PRESENTATION_TEXT_RULES.map((rule) => (
              <li key={rule.from} className="flex min-w-0 items-baseline gap-1.5">
                <span className="shrink-0 text-ink-3">{rule.from}</span>
                <span aria-hidden="true" className="text-ink-3">→</span>
                <span className="font-semibold text-ink">{rule.to}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="agencies-heading" className="mt-8">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="agencies-heading" className="font-semi text-l font-bold text-ink">Upstream agencies and institutions</h2>
            <span className="num text-s text-ink-3">{UPSTREAM_SOURCES.length} sources</span>
          </div>
          <p className="mt-1 max-w-[72ch] text-s text-ink-2">
            Expand an agency to list the catalog datasets it feeds, and select one to open it. Attribution is inferred
            from each catalog&apos;s source tags and dataset names.
          </p>

          <ul className="mt-2 divide-y divide-rule border-y border-rule">
            {UPSTREAM_SOURCES.map((row) => {
              const connected = connectedByAgency.get(row.name) ?? []
              const isOpen = expanded === row.name
              const panelId = `agency-${row.name.replace(/\W+/g, '-').toLowerCase()}`
              return (
                <li key={row.name} className="py-2">
                  <div className="grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_auto] sm:items-baseline">
                    <div className="min-w-0">
                      <ExternalLink href={row.url} className="text-m">{row.name}</ExternalLink>
                      <span className="block truncate text-s text-ink-3">{hostLabel(row.url)}</span>
                    </div>
                    <p className="text-s text-ink-2">{row.description}</p>
                    <div className="flex items-center gap-2 sm:justify-end">
                      <CatalogProviderPills provider={row.provider} />
                      {connected.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setExpanded(isOpen ? null : row.name)}
                          aria-expanded={isOpen}
                          aria-controls={panelId}
                          className="flex min-h-[28px] shrink-0 items-center gap-1 rounded border border-rule-strong bg-surface px-2 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule aria-expanded:border-ink"
                        >
                          <span className="num">{connected.length}</span>
                          <span>{connected.length === 1 ? 'dataset' : 'datasets'}</span>
                          <ExpandMoreIcon sx={{ fontSize: 16, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 150ms ease' }} />
                        </button>
                      ) : (
                        <span className="shrink-0 text-s text-ink-3">No catalog datasets</span>
                      )}
                    </div>
                  </div>

                  {isOpen && connected.length > 0 && (() => {
                    // Group an agency's datasets under their parent category; ungrouped ones go last under "Other".
                    const groups = new Map<string, typeof connected>()
                    for (const d of connected) {
                      const key = d.category ?? 'Other'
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
                                <span className="num font-normal text-ink-3">{items.length}</span>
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
                                        {d.originalName && d.originalName !== d.name && (
                                          <span className="block truncate text-s text-ink-3" title={d.originalName}>{d.originalName}</span>
                                        )}
                                        {d.presentationChanges && d.presentationChanges.length > 0 && (
                                          <span className="mt-1 block rounded border border-rule bg-fill px-1.5 py-1 text-s text-ink-2">
                                            {d.presentationChanges.map((change) => (
                                              <span key={`${change.field}-${change.from}-${change.to}`} className="block">
                                                <span className="capitalize">{change.field}</span>: {change.from} → {change.to}
                                              </span>
                                            ))}
                                          </span>
                                        )}
                                      </span>
                                      <span className="shrink-0 text-s capitalize text-ink-3">{d.level}</span>
                                      {d.years.length > 0 && (
                                        <span className="num shrink-0 text-s text-ink-3">{yearLabel(d.years)}</span>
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

        <PurgedDatasets manifestSize={datasetManifest.length} />

        <NadaArchive />

        <p className="mt-8 text-s text-ink-3">
          Agency and catalog links open the publisher&apos;s site in a new tab.
        </p>
      </div>
    </div>
  )
}
