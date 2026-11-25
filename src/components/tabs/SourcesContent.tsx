'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Link, Typography } from '@mui/material'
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
    description: 'Vehicle registrations and motor traffic–related administrative data.',
    provider: 'lds',
    url: 'https://dmt.gov.lk/',
    sourceIds: ['dmtlk', 'dmt'],
    keywords: ['motor traffic', 'vehicle'],
  },
  {
    name: 'Government Gazette — Sri Lanka',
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
    name: 'Sri Lanka Open Data — data.gov.lk',
    description:
      'National open-data portal (and CBSL ESS tables) — district & provincial census, labour, poverty, crime, and economic series curated into this catalog.',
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
    description: 'Development indicators and World Bank–published series.',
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

const portalLinkSx = {
  fontWeight: 600,
  fontSize: '12.5px',
  color: 'var(--accent)',
  textDecorationColor: 'color-mix(in oklab, var(--accent) 45%, transparent)',
  '&:hover': { color: 'var(--accent-light)' },
} as const

function PortalCard({
  title,
  blurb,
  links,
}: {
  title: string
  blurb: string
  links: Array<{ label: string; href: string }>
}) {
  return (
    <Box className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-4">
      <span className="term-label">{title}</span>
      <Typography variant="body2" className="mt-2 text-[13px] leading-relaxed text-[var(--ink-2)]">
        {blurb}
      </Typography>
      <Box className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
        {links.map((l) => (
          <Link key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" underline="hover" sx={portalLinkSx}>
            {l.label}
          </Link>
        ))}
      </Box>
    </Box>
  )
}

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
function ActiveDatasetCard({ dataset, measure, agencyName, onOpenTab }: {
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
    ['Coverage', sorted.length > 1 ? `${sorted.length} years, ${sorted[0]}–${sorted[sorted.length - 1]}` : `${sorted[0] ?? '—'}`],
    ['Geography', dataset.level === 'national' ? 'National' : `By ${dataset.level}`],
    ['Measures', `${KIND_LABEL[measure.kind]}${unit ? `, ${unit}` : ''}${measure.additive ? '' : '; regions are not summed'}`],
  ]
  if (latest) facts.push(['Latest observation', latest])
  if (fetched) facts.push(['Fetched', formatDataTime(fetched)])
  const qualityChanges = (dataset.presentationChanges ?? []).filter((c) => c.field === 'value')
  const displayChanges = (dataset.presentationChanges ?? []).filter((c) => c.field !== 'value')

  return (
    <section aria-labelledby="active-source-heading" data-testid="active-source" className="mt-4 rounded-md border border-[var(--accent)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] text-[var(--ink-3)]">On screen now</p>
          <h2 id="active-source-heading" className="text-[16px] font-semibold leading-snug text-[var(--ink)]">{dataset.name}</h2>
          {dataset.originalName && dataset.originalName !== dataset.name && (
            <p className="text-[12px] text-[var(--ink-3)]">Catalog title: {dataset.originalName}</p>
          )}
        </div>
        <nav aria-label="Open this dataset" className="flex flex-wrap gap-1.5">
          {dataset.hasGeo && <button type="button" onClick={() => onOpenTab('map')} className="min-h-[30px] rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]">Show on map</button>}
          {dataset.hasTime && <button type="button" onClick={() => onOpenTab('plots')} className="min-h-[30px] rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]">Plot</button>}
          <button type="button" onClick={() => onOpenTab('table')} className="min-h-[30px] rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]">Table</button>
        </nav>
      </div>
      {dataset.description && (
        <p className="mt-2 max-w-[72ch] text-[13px] leading-relaxed text-[var(--ink-2)]">{dataset.description}</p>
      )}
      <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-[12.5px] sm:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label} className="flex gap-2">
            <dt className="w-32 shrink-0 text-[var(--ink-3)]">{label}</dt>
            <dd className="min-w-0 text-[var(--ink)]">{value}</dd>
          </div>
        ))}
      </dl>
      {dataset.citation && (
        <p className="mt-3 text-[12.5px] text-[var(--ink-2)]">
          Cite as{' '}
          <Link href={dataset.citationUrl} target="_blank" rel="noopener noreferrer" underline="hover" sx={portalLinkSx}>
            {dataset.citation}
          </Link>
        </p>
      )}
      {qualityChanges.length > 0 && (
        <div data-testid="data-quality-findings" className="mt-3 border-t border-[var(--border)] pt-2">
          <p className="text-[12px] font-semibold text-[var(--ink-2)]">Reviewed upstream data issues (source files unchanged)</p>
          <ul className="mt-1 space-y-0.5 text-[12px] text-[var(--ink-2)]">
            {qualityChanges.map((change) => (
              <li key={`${change.from}-${change.to}`}>
                <span className="mono">{change.from}</span> → <span className="font-medium text-[var(--ink)]">{change.to}</span>
                <span className="text-[var(--ink-3)]"> · {change.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {displayChanges.length > 0 && (
        <div className="mt-3 border-t border-[var(--border)] pt-2">
          <p className="text-[12px] font-semibold text-[var(--ink-2)]">Display adjustments (source values unchanged)</p>
          <ul className="mt-1 space-y-0.5 text-[12px] text-[var(--ink-2)]">
            {displayChanges.map((change) => (
              <li key={`${change.field}-${change.from}-${change.to}`}>
                <span className="capitalize">{change.field}</span>: <span className="mono">{change.from || '(blank)'}</span> → <span className="font-medium text-[var(--ink)]">{change.to || '(none)'}</span>
                <span className="text-[var(--ink-3)]"> · {change.reason}</span>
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
    <section aria-labelledby="purged-heading" data-testid="purged-datasets" className="mt-8 rounded-md border border-[var(--border)] bg-[var(--surface)] p-4">
      <h2 id="purged-heading" className="text-[13px] font-semibold text-[var(--ink)]">Removed from the catalog</h2>
      <p className="mt-1 max-w-[72ch] text-[12px] leading-relaxed text-[var(--ink-3)]">
        These upstream datasets have nothing usable in them, so they are not offered for mapping or plotting.
      </p>
      <ul className="mt-2 space-y-1 text-[12px] text-[var(--ink-2)]">
        {purged.map((p) => (
          <li key={`${p.datasetId}-${p.metric ?? ''}`}>
            <span className="font-medium text-[var(--ink)]">{p.name}</span>
            {p.metric ? <span>, {p.metric}</span> : null}
            <span className="text-[var(--ink-3)]"> · {p.evidence}</span>
            <span className="mono block text-[11px] text-[var(--ink-3)]">{p.datasetId}</span>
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
    <Box ref={topRef} className="h-full min-h-0 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6" sx={{ color: 'var(--ink)' }}>
      {activeDataset && (
        <ActiveDatasetCard dataset={activeDataset} measure={measure} agencyName={activeAgency?.name ?? null} onOpenTab={onOpenTab} />
      )}
      <h2 className="term-label mt-8">Data sources</h2>
      <Typography variant="body2" className="mt-2 max-w-[64ch] text-[var(--text-body)] leading-relaxed text-[var(--ink-2)]">
        This terminal joins an open catalog from the{' '}
        <strong className="text-[var(--ink)]">Lanka Data Foundation (LDFLK)</strong> with live series from{' '}
        <strong className="text-[var(--ink)]">Lanka Data Search (LDS)</strong>, built on nuuuwan&apos;s timeseries
        work, plus a <strong className="text-[var(--ink)]">curated layer</strong> of district &amp; provincial tables
        from <strong className="text-[var(--ink)]">data.gov.lk</strong> and the Central Bank. Expand any agency to see
        the catalog datasets it feeds — click one to open it.
      </Typography>

      <Box className="mt-6 grid gap-4 lg:grid-cols-3">
        <PortalCard
          title="Lanka Data Foundation · LDFLK"
          blurb="Open datasets and documentation from the Lanka Data Foundation catalog."
          links={[
            { label: 'Browse datasets ↗', href: LDFLK_PORTAL },
            { label: 'Contribute on GitHub ↗', href: LDFLK_REPO },
          ]}
        />
        <PortalCard
          title="Lanka Data Search · LDS"
          blurb="Search and discovery over nuuuwan's consolidated Lankan data timeseries."
          links={[
            { label: 'Open Lanka Data Search ↗', href: LDS_PORTAL },
            { label: 'nuuuwan / lanka_data_timeseries ↗', href: LDS_REPO },
            { label: 'Pipeline paper · arXiv:2510.04124 ↗', href: LDS_PAPER },
          ]}
        />
        <PortalCard
          title="Sri Lanka Open Data · GOV.LK"
          blurb="District & provincial census, labour, poverty, and crime tables curated from the national open-data portal and CBSL. (sldpi.lk is not a live host; data.gov.lk is the national portal.)"
          links={[
            { label: 'Browse data.gov.lk ↗', href: GOV_PORTAL },
            { label: 'CBSL statistics ↗', href: CBSL_STATS },
          ]}
        />
      </Box>

      <Box className="mt-6 rounded-md border border-[var(--border)] bg-[var(--surface-2)] p-4">
        <Box className="flex items-baseline justify-between gap-3">
          <span className="term-label">PRESENTATION ADJUSTMENTS</span>
          <span className="mono text-[11px] text-[var(--ink-3)]">display only</span>
        </Box>
        <Typography variant="body2" className="mt-2 max-w-[76ch] text-[12.5px] leading-relaxed text-[var(--ink-2)]">
          To make maps, charts, and tables readable, this app applies the documented corrections below only when
          encountered, and only at presentation time. Source values are not rewritten; catalog-title and unit
          changes are listed beneath each affected dataset when you expand its source.
        </Typography>
        <ul className="mt-3 grid gap-x-5 gap-y-1.5 text-[11.5px] text-[var(--ink-2)] sm:grid-cols-2 xl:grid-cols-3">
          {PRESENTATION_TEXT_RULES.map((rule) => (
            <li key={rule.from} className="flex min-w-0 items-baseline gap-1.5">
              <span className="mono shrink-0 text-[var(--ink-3)]">{rule.from}</span>
              <span aria-hidden="true" className="text-[var(--ink-3)]">→</span>
              <span className="font-medium text-[var(--ink)]">{rule.to}</span>
            </li>
          ))}
        </ul>
      </Box>

      <Box className="mt-9 flex items-baseline justify-between gap-3">
        <span className="term-label">UPSTREAM AGENCIES &amp; INSTITUTIONS</span>
        <span className="mono text-[11px] text-[var(--ink-3)]">{UPSTREAM_SOURCES.length} sources</span>
      </Box>

      <Box className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {UPSTREAM_SOURCES.map((row) => {
          const connected = connectedByAgency.get(row.name) ?? []
          const isOpen = expanded === row.name
          return (
            <Box
              key={row.name}
              className="flex flex-col rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 transition-colors hover:border-[var(--border-2)]"
            >
              <Box className="flex items-start justify-between gap-2">
                <Link
                  href={row.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  underline="none"
                  className="group min-w-0"
                  aria-label={`${row.name} — official site (opens in new tab)`}
                  sx={{ color: 'var(--ink)', '&:hover': { color: 'var(--accent)' } }}
                >
                  <span className="inline-flex items-start gap-1 text-[13px] font-semibold leading-snug">
                    {row.name}
                    <OpenInNewIcon
                      sx={{ fontSize: 13, mt: '2px', flexShrink: 0, color: 'var(--ink-3)' }}
                      className="transition-colors group-hover:!text-[var(--accent)]"
                    />
                  </span>
                </Link>
                <CatalogProviderPills provider={row.provider} />
              </Box>
              <Typography variant="body2" className="mt-2 text-[12.5px] leading-relaxed text-[var(--ink-2)]">
                {row.description}
              </Typography>

              <Box className="mt-2.5 flex items-center justify-between gap-2">
                <span className="mono truncate text-[11px] text-[var(--ink-3)]">{hostLabel(row.url)}</span>
                {connected.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setExpanded(isOpen ? null : row.name)}
                    aria-expanded={isOpen}
                    className="flex shrink-0 items-center gap-1 rounded-[5px] border border-[var(--border-2)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ink-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <span className="mono tabular-nums">{connected.length}</span>
                    <span>{connected.length === 1 ? 'dataset' : 'datasets'}</span>
                    <ExpandMoreIcon sx={{ fontSize: 14, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease' }} />
                  </button>
                ) : (
                  <span className="mono shrink-0 text-[11px] text-[var(--ink-3)]">no catalog datasets</span>
                )}
              </Box>

              {isOpen && connected.length > 0 && (() => {
                // Group an agency's datasets under their parent category; ungrouped → "Other" (last).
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
                  <div className="mt-2 max-h-[260px] space-y-2 overflow-y-auto overscroll-contain border-t border-[var(--border)] pt-2">
                    {ordered.map(([cat, items]) => (
                      <div key={cat}>
                        {showHeadings && (
                          <div className="term-label mb-0.5 flex items-center gap-1.5 px-1.5">
                            <span>{cat}</span>
                            <span className="mono text-[11px] tabular-nums text-[var(--ink-3)]">{items.length}</span>
                          </div>
                        )}
                        <ul className="space-y-0.5">
                          {items.map((d) => (
                            <li key={d.id}>
                              <button
                                type="button"
                                onClick={() => onSelectDataset(d)}
                                aria-current={d.id === activeDataset?.id ? 'true' : undefined}
                                className={`group flex w-full items-center gap-2 rounded-[5px] px-1.5 py-1 text-left transition-colors hover:bg-[var(--surface-2)] ${d.id === activeDataset?.id ? 'bg-[var(--accent-soft)]' : ''}`}
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[12px] text-[var(--ink)] group-hover:text-[var(--accent)]">{d.name}</span>
                                  {d.originalName && d.originalName !== d.name && (
                                    <span className="block truncate text-[11px] text-[var(--ink-3)]" title={d.originalName}>{d.originalName}</span>
                                  )}
                                  {d.presentationChanges && d.presentationChanges.length > 0 && (
                                    <span className="mt-1 block rounded-[4px] border border-[var(--border)] bg-[var(--surface-2)] px-1.5 py-1 text-[11px] leading-relaxed text-[var(--ink-3)]">
                                      {d.presentationChanges.map((change) => (
                                        <span key={`${change.field}-${change.from}-${change.to}`} className="block">
                                          <span className="uppercase tracking-[0.05em]">{change.field}</span>: {change.from} → {change.to}
                                        </span>
                                      ))}
                                    </span>
                                  )}
                                </span>
                                <span className="mono shrink-0 text-[11px] uppercase tracking-[0.06em] text-[var(--ink-3)]">{d.level}</span>
                                {d.years.length > 0 && (
                                  <span className="mono shrink-0 text-[11px] tabular-nums text-[var(--ink-3)]">{yearLabel(d.years)}</span>
                                )}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )
              })()}
            </Box>
          )
        })}
      </Box>

      <PurgedDatasets manifestSize={datasetManifest.length} />

      <NadaArchive />

      <Typography variant="caption" className="mt-8 block text-[11px] leading-relaxed text-[var(--ink-3)]">
        Links open official agency sites in a new tab. Dataset attribution is inferred from each catalog&apos;s
        source tags and dataset names; click a listed dataset to open it on the map, plots, or table.
      </Typography>
    </Box>
  )
}
