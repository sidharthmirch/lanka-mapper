'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import { useAppStore } from '@/store'
import type { AppTab, DatasetManifestEntry } from '@/types'
import { formatCount } from '@/lib/formatDataValue'
import {
  INVENTORY_REASONS,
  fetchSourceDetail,
  filterEntries,
  getSourceDetail,
  groupByReason,
  listSources,
  type AppSurface,
  type NotPulledEntry,
  type PulledEntry,
  type SourceDetail,
  type SourceSection,
  type SourceSummary,
  type UpstreamListing,
  type WithheldAction,
  type WithheldEntry,
} from '@/lib/sourceInventory'
import NadaArchive from './NadaArchive'

const BUTTON = 'inline-flex min-h-[30px] items-center gap-1 rounded border border-rule-strong bg-surface px-2.5 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule'
const INPUT = 'min-w-0 flex-1 rounded border border-rule-strong bg-surface px-2.5 py-1.5 text-m text-ink placeholder:text-ink-3 hover:border-ink focus-visible:border-focus focus-visible:outline-offset-0'
const PAGE = 25

const LISTING_LABEL: Record<UpstreamListing, string> = {
  complete: 'Complete',
  partial: 'Partial',
  unavailable: 'Unavailable',
}

const LISTING_MEANING: Record<UpstreamListing, string> = {
  complete: 'The full upstream listing was checked, so "Not pulled" below is exhaustive.',
  partial: 'Only part of the upstream listing could be checked, so "Not pulled" below is not exhaustive.',
  unavailable: 'The upstream listing could not be enumerated; "Not pulled" lists only tables known from documents.',
}

const SECTION_LABEL: Record<SourceSection, string> = {
  pulled: 'Pulled',
  withheld: 'Withheld or flagged',
  'not-pulled': 'Not pulled',
}

const ACTION_LABEL: Record<WithheldAction, string> = {
  purge: 'Removed',
  withhold: 'Withheld',
  flag: 'Flagged',
  note: 'Note',
  'parse-drop': 'Left out by the parser',
}
const ACTION_ORDER: WithheldAction[] = ['purge', 'withhold', 'flag', 'note', 'parse-drop']
/** Red is for purged, withheld and suspect values only. */
const WARN_ACTIONS = new Set<WithheldAction>(['purge', 'withhold', 'flag'])

const SURFACE_LABEL: Record<AppSurface, string> = {
  map: 'Map',
  plots: 'Plots',
  table: 'Table',
  denominator: 'Rate denominator',
  overlay: 'Map overlay',
  archive: 'Archive list',
  'live-panel': 'Live power panel',
}

function levelLabel(level: PulledEntry['level']): string {
  if (!level) return ''
  if (level === 'point') return 'Points'
  if (level === 'line') return 'Lines'
  if (level === 'polygon') return 'Polygons'
  return level[0].toUpperCase() + level.slice(1)
}

function yearsLabel(years: PulledEntry['years']): string {
  if (!years) return ''
  return years.first === years.last ? `${years.first}` : `${years.first}–${years.last}`
}

function scopeLabel(e: WithheldEntry): string {
  const parts: string[] = []
  if (e.metric) parts.push(e.metric)
  if (e.region) parts.push(e.region)
  if (e.year !== undefined) parts.push(e.untilYear !== undefined && e.untilYear !== e.year ? `${e.year}–${e.untilYear}` : `${e.year}`)
  return parts.join(', ')
}

function ExternalLink({ href, children, className = '' }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`font-semibold text-link underline hover:decoration-2 ${className}`}>
      {children}
      <OpenInNewIcon sx={{ fontSize: 14, ml: '2px', verticalAlign: '-2px' }} aria-hidden />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}

function Upstream({ entry }: { entry: { upstream: { id: string; url?: string; repo?: string } } }) {
  const { id, url, repo } = entry.upstream
  return (
    <span className="block text-s text-ink-3 [overflow-wrap:anywhere]">
      {repo && repo !== id ? <span>{repo}: </span> : null}
      {url ? <ExternalLink href={url} className="font-normal">{id}</ExternalLink> : <span>{id}</span>}
    </span>
  )
}

/** "Show 25 more" paging: long lists render in pages, not all at once. */
function usePaged<T>(items: readonly T[], resetKey: string) {
  const [limit, setLimit] = useState(PAGE)
  useEffect(() => setLimit(PAGE), [resetKey])
  const shown = items.slice(0, limit)
  const rest = items.length - shown.length
  const more = rest > 0
    ? (
      <div className="flex flex-wrap items-center gap-2 py-2">
        <button type="button" onClick={() => setLimit((n) => n + PAGE)} className={BUTTON}>
          Show {formatCount(Math.min(PAGE, rest))} more
        </button>
        {rest > PAGE && <button type="button" onClick={() => setLimit(items.length)} className={BUTTON}>Show all {formatCount(items.length)}</button>}
        <span className="num text-s text-ink-3">{formatCount(shown.length)} of {formatCount(items.length)} shown</span>
      </div>
      )
    : null
  return { shown, more }
}

// ---------------------------------------------------------------------------
// Source list
// ---------------------------------------------------------------------------

function Count({ n, label }: { n: number; label: string }) {
  return (
    <span className="flex items-baseline gap-1">
      <span className="num font-semibold text-ink">{formatCount(n)}</span>
      <span className="text-ink-2">{label}</span>
    </span>
  )
}

export function SourceList() {
  const setSourceView = useAppStore((s) => s.setSourceView)
  const sources = useMemo(() => listSources(), [])
  return (
    <section aria-labelledby="inventory-heading" data-testid="source-list" className="mt-8">
      <h2 id="inventory-heading" className="font-semi text-l font-bold text-ink">Data sources</h2>
      <p className="mt-1 max-w-[72ch] text-m text-ink-2">
        Every source the app draws on. Open one to see the exact tables we pulled, the ones we withhold or flag, and
        the tables that exist upstream that we did not pull, with the reason for each.
      </p>
      <ul className="mt-3 divide-y divide-rule border-y border-rule">
        {sources.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => setSourceView({ id: s.id })}
              data-testid={`source-row-${s.id}`}
              aria-label={`${s.name}: ${formatCount(s.counts.pulled)} pulled, ${formatCount(s.counts.withheld)} withheld or flagged, ${formatCount(s.counts.notPulled)} not pulled. Upstream listing ${LISTING_LABEL[s.upstreamListing].toLowerCase()}.`}
              className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-1 py-2.5 text-left hover:bg-fill active:bg-rule md:grid-cols-[minmax(0,1fr)_auto_auto]"
            >
              <span className="min-w-0">
                <span className="block text-m font-semibold text-ink group-hover:underline">{s.name}</span>
                <span className="block text-s text-ink-3">{s.publisher}</span>
              </span>
              <span className="col-start-1 row-start-2 flex flex-wrap gap-x-4 gap-y-0.5 text-s md:col-start-2 md:row-start-1 md:justify-end">
                <Count n={s.counts.pulled} label="pulled" />
                <Count n={s.counts.withheld} label="withheld or flagged" />
                <Count n={s.counts.notPulled} label="not pulled" />
                <span className="text-ink-3">Listing {LISTING_LABEL[s.upstreamListing].toLowerCase()}</span>
              </span>
              <ChevronRightIcon sx={{ fontSize: 20 }} className="col-start-2 row-span-2 row-start-1 text-ink-3 group-hover:text-ink md:col-start-3 md:row-span-1" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

interface DetailProps {
  sourceId: string
  section?: SourceSection
  datasetManifest: DatasetManifestEntry[]
  activeDatasetId: string | null
  onOpenTab: (tab: AppTab) => void
}

type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; detail: SourceDetail }

function SectionHeading({ id, title, count, children }: { id: string; title: string; count: number; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-ink pb-1">
      <h3 id={id} className="font-semi text-l font-bold text-ink">
        {title} <span className="num font-normal text-ink-3">{formatCount(count)}</span>
      </h3>
      {children}
    </div>
  )
}

function FilterBox({ value, onChange, label, count, total }: { value: string; onChange: (v: string) => void; label: string; count: number; total: number }) {
  return (
    <div className="mt-2 flex items-center gap-2">
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Filter" aria-label={label} className={INPUT} />
      <span className="num shrink-0 text-s text-ink-3">{formatCount(count)} of {formatCount(total)}</span>
    </div>
  )
}

function PulledSection({ entries, manifest, activeDatasetId, onOpen }: {
  entries: PulledEntry[]
  manifest: Map<string, DatasetManifestEntry>
  activeDatasetId: string | null
  onOpen: (dataset: DatasetManifestEntry, tab: AppTab) => void
}) {
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => filterEntries(entries, query), [entries, query])
  const { shown, more } = usePaged(filtered, query)
  return (
    <section aria-labelledby="sec-pulled" data-testid="section-pulled" className="mt-6">
      <SectionHeading id="sec-pulled" title="Pulled" count={entries.length} />
      <p className="mt-1 max-w-[72ch] text-s text-ink-2">The tables we ship, with where each comes from and where it appears.</p>
      {entries.length > PAGE && <FilterBox value={query} onChange={setQuery} label="Filter pulled tables" count={filtered.length} total={entries.length} />}
      {filtered.length === 0 ? (
        <p className="py-3 text-s text-ink-3">{entries.length === 0 ? 'Nothing pulled from this source.' : `No pulled table matches “${query}”.`}</p>
      ) : (
        <ul className="mt-1 divide-y divide-rule">
          {shown.map((e) => {
            const dataset = e.datasetId ? manifest.get(e.datasetId) : undefined
            const facts = [levelLabel(e.level), yearsLabel(e.years), e.rows !== undefined ? `${formatCount(e.rows)} ${e.upstream.series ? 'series' : 'rows'}` : ''].filter(Boolean)
            const roles = e.appearsIn.filter((s) => !['map', 'plots', 'table'].includes(s))
            return (
              <li key={e.id} className="grid gap-x-4 gap-y-1 py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <div className="min-w-0">
                  <span className="block text-m font-semibold text-ink">
                    {e.title}
                    {dataset && dataset.id === activeDatasetId ? <span className="font-normal text-ink-3"> (on screen)</span> : null}
                  </span>
                  <Upstream entry={e} />
                  {facts.length > 0 && <span className="num block text-s text-ink-2">{facts.join(' · ')}</span>}
                  {roles.length > 0 && <span className="block text-s text-ink-2">Used as {roles.map((r) => SURFACE_LABEL[r].toLowerCase()).join(', ')}</span>}
                  {e.note && <span className="block text-s text-ink-3">{e.note}</span>}
                  {e.upstream.series && e.upstream.series.length > 0 && (
                    <details className="mt-0.5 text-s">
                      <summary className="cursor-pointer text-link hover:underline">{formatCount(e.upstream.series.length)} upstream {e.upstream.series.length === 1 ? 'series' : 'series'}</summary>
                      <ul className="mt-1 max-h-48 overflow-y-auto overscroll-contain border-l border-rule pl-2 text-ink-2">
                        {e.upstream.series.map((s) => <li key={s}>{s}</li>)}
                      </ul>
                    </details>
                  )}
                </div>
                {dataset ? (
                  <nav aria-label={`Open ${e.title}`} className="flex flex-wrap gap-1.5 sm:justify-end">
                    {dataset.hasGeo && <button type="button" onClick={() => onOpen(dataset, 'map')} className={BUTTON}>Map</button>}
                    {dataset.hasTime && <button type="button" onClick={() => onOpen(dataset, 'plots')} className={BUTTON}>Plots</button>}
                    <button type="button" onClick={() => onOpen(dataset, 'table')} className={BUTTON}>Table</button>
                  </nav>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
      {more}
    </section>
  )
}

function WithheldSection({ entries }: { entries: WithheldEntry[] }) {
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => filterEntries(entries, query), [entries, query])
  const groups = useMemo(() => ACTION_ORDER.map((a) => ({ action: a, entries: filtered.filter((e) => e.action === a) })).filter((g) => g.entries.length > 0), [filtered])
  return (
    <section aria-labelledby="sec-withheld" data-testid="section-withheld" className="mt-8">
      <SectionHeading id="sec-withheld" title="Withheld or flagged" count={entries.length} />
      <p className="mt-1 max-w-[72ch] text-s text-ink-2">
        Tables we pulled but removed, values we withhold or mark as suspect, reviewed notes, and rows the parser leaves out.
        The upstream files are never edited.
      </p>
      {entries.length > PAGE && <FilterBox value={query} onChange={setQuery} label="Filter withheld or flagged entries" count={filtered.length} total={entries.length} />}
      {entries.length === 0 && <p className="py-3 text-s text-ink-3">Nothing withheld or flagged for this source.</p>}
      {entries.length > 0 && filtered.length === 0 && <p className="py-3 text-s text-ink-3">No entry matches “{query}”.</p>}
      {groups.map((g) => <WithheldGroup key={g.action} action={g.action} entries={g.entries} resetKey={query} />)}
    </section>
  )
}

function WithheldGroup({ action, entries, resetKey }: { action: WithheldAction; entries: WithheldEntry[]; resetKey: string }) {
  const { shown, more } = usePaged(entries, resetKey)
  const warn = WARN_ACTIONS.has(action)
  return (
    <div className="mt-3">
      <h4 className="label flex items-baseline gap-1.5">
        <span className={warn ? 'text-warn' : ''}>{ACTION_LABEL[action]}</span>
        <span className="num font-normal text-ink-3">{formatCount(entries.length)}</span>
      </h4>
      <ul className="mt-1 divide-y divide-rule border-t border-rule">
        {shown.map((e) => {
          const scope = scopeLabel(e)
          return (
            <li key={e.id} className="py-1.5 text-s">
              <span className="block font-semibold text-ink">{e.title}</span>
              {scope && <span className="num block text-ink-2">{scope}</span>}
              <span className="block text-ink-2">
                <span className={warn ? 'font-semibold text-warn' : 'font-semibold text-ink'}>{INVENTORY_REASONS[e.reason].label}.</span> {e.explanation}
              </span>
              {e.duplicateOf && <span className="block text-ink-3">Same as {e.duplicateOf}</span>}
              {e.items && e.items.length > 0 && (
                <span className="block break-words text-ink-3">{e.action === 'purge' ? 'Upstream files: ' : 'Left out: '}{e.items.join(', ')}</span>
              )}
              {e.reviewedAt && <span className="num block text-ink-3">Reviewed {e.reviewedAt}</span>}
            </li>
          )
        })}
      </ul>
      {more}
    </div>
  )
}

function NotPulledSection({ entries }: { entries: NotPulledEntry[] }) {
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => filterEntries(entries, query), [entries, query])
  const groups = useMemo(() => groupByReason(filtered), [filtered])
  return (
    <section aria-labelledby="sec-not-pulled" data-testid="section-not-pulled" className="mt-8">
      <SectionHeading id="sec-not-pulled" title="Not pulled" count={entries.length} />
      <p className="mt-1 max-w-[72ch] text-s text-ink-2">Tables that exist upstream but are not in the app, grouped by why.</p>
      {entries.length > 0 && <FilterBox value={query} onChange={setQuery} label="Filter tables not pulled" count={filtered.length} total={entries.length} />}
      {entries.length === 0 && <p className="py-3 text-s text-ink-3">No upstream table is known that we did not pull.</p>}
      {entries.length > 0 && filtered.length === 0 && <p className="py-3 text-s text-ink-3">No table matches “{query}”.</p>}
      {groups.map((g) => <ReasonGroupList key={g.reason} reason={g.reason} entries={g.entries} resetKey={query} />)}
    </section>
  )
}

function ReasonGroupList({ reason, entries, resetKey }: { reason: NotPulledEntry['reason']; entries: NotPulledEntry[]; resetKey: string }) {
  const { shown, more } = usePaged(entries, resetKey)
  const meta = INVENTORY_REASONS[reason]
  const undecided = reason === 'not-yet-reviewed'
  return (
    <div className="mt-4" data-testid={`reason-${reason}`}>
      <h4 className="font-semi text-m font-bold text-ink">
        {undecided ? 'Not yet reviewed: undecided' : meta.label} <span className="num font-normal text-ink-3">{formatCount(entries.length)}</span>
      </h4>
      <p className="max-w-[72ch] text-s text-ink-2">{meta.definition}</p>
      <ul className="mt-1 divide-y divide-rule border-t border-rule">
        {shown.map((e) => (
          <li key={e.id} className="py-1.5 text-s">
            <span className="block font-semibold text-ink">
              {e.title}
              {e.count && e.count > 1 ? <span className="num font-normal text-ink-3"> ({formatCount(e.count)} files or rows)</span> : null}
            </span>
            <Upstream entry={e} />
            <span className="block text-ink-2">{e.explanation}</span>
            {e.hints && e.hints.length > 0 && <span className="block text-ink-3">{e.hints.join('; ')}</span>}
            {e.rule && <span className="block break-words text-ink-3">Excluded by {e.rule.name} in {e.rule.file}</span>}
            {e.decidedAt && <span className="num block text-ink-3">Decided {e.decidedAt}</span>}
          </li>
        ))}
      </ul>
      {more}
    </div>
  )
}

export function SourceDetailView({ sourceId, section, datasetManifest, activeDatasetId, onOpenTab }: DetailProps) {
  const setSourceView = useAppStore((s) => s.setSourceView)
  const source: SourceSummary | undefined = useMemo(() => listSources().find((s) => s.id === sourceId), [sourceId])
  const cached = getSourceDetail(sourceId)
  const [state, setState] = useState<LoadState>(cached ? { status: 'ready', detail: cached } : { status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const headingRef = useRef<HTMLHeadingElement | null>(null)

  useEffect(() => {
    let live = true
    const hit = getSourceDetail(sourceId)
    if (hit) {
      setState({ status: 'ready', detail: hit })
      return undefined
    }
    setState({ status: 'loading' })
    fetchSourceDetail(sourceId)
      .then((detail) => live && setState({ status: 'ready', detail }))
      .catch((e: unknown) => live && setState({ status: 'error', message: e instanceof Error ? e.message : String(e) }))
    return () => { live = false }
  }, [sourceId, attempt])

  // Focus the heading when a source opens, so keyboard and screen-reader users land on it.
  useEffect(() => { headingRef.current?.focus() }, [sourceId])

  // A section in the URL scrolls into view once the detail is loaded.
  useEffect(() => {
    if (state.status !== 'ready' || !section) return
    document.getElementById(`sec-${section}`)?.scrollIntoView({ block: 'start' })
  }, [state.status, section])

  const manifest = useMemo(() => new Map(datasetManifest.map((d) => [d.id, d])), [datasetManifest])

  if (!source) return null
  // Load the dataset while still on this page (loadDataset sets it synchronously, so the URL
  // records this source page with the new dataset), then switch tab: Back returns here.
  const open = (dataset: DatasetManifestEntry, tab: AppTab) => {
    if (dataset.id !== activeDatasetId) {
      const store = useAppStore.getState()
      const year = dataset.years.includes(store.currentYear) ? store.currentYear : dataset.years[dataset.years.length - 1]
      void store.loadDataset(dataset.id, year)
    }
    onOpenTab(tab)
  }
  const counts = { pulled: source.counts.pulled, withheld: source.counts.withheld, 'not-pulled': source.counts.notPulled }

  return (
    <article aria-labelledby="source-detail-heading" data-testid="source-detail" data-source={source.id}>
      <button type="button" onClick={() => setSourceView(null)} className={BUTTON}>
        <ArrowBackIcon sx={{ fontSize: 16 }} aria-hidden />
        All sources
      </button>

      <header className="mt-3">
        <h2 id="source-detail-heading" ref={headingRef} tabIndex={-1} className="font-semi text-title font-bold text-ink outline-none">{source.name}</h2>
        <p className="mt-0.5 max-w-[72ch] text-s text-ink-2">{source.publisher}</p>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-s sm:grid-cols-2">
          <div className="flex gap-2 border-b border-rule pb-1">
            <dt className="w-28 shrink-0 text-ink-2">Licence</dt>
            <dd className="min-w-0 text-ink">
              {source.licence.url ? <ExternalLink href={source.licence.url}>{source.licence.label}</ExternalLink> : source.licence.label}
              <span className="block text-ink-3">{source.licence.basis}</span>
            </dd>
          </div>
          <div className="flex gap-2 border-b border-rule pb-1">
            <dt className="w-28 shrink-0 text-ink-2">Publisher site</dt>
            <dd className="min-w-0 text-ink [overflow-wrap:anywhere]">
              {/^https?:/.test(source.homepage) ? <ExternalLink href={source.homepage}>{source.homepage.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</ExternalLink> : source.homepage}
            </dd>
          </div>
          <div className="flex gap-2 border-b border-rule pb-1 sm:col-span-2">
            <dt className="w-28 shrink-0 text-ink-2">How we get it</dt>
            <dd className="min-w-0 text-ink">{source.fetch.method}</dd>
          </div>
        </dl>

        <div data-testid="listing-status" className="mt-3 border-l-2 border-ink py-1 pl-3">
          <p className="text-m text-ink">
            <span className="font-semibold">Upstream listing: {LISTING_LABEL[source.upstreamListing].toLowerCase()}.</span>{' '}
            {LISTING_MEANING[source.upstreamListing]}
          </p>
          <p className="mt-0.5 max-w-[80ch] text-s text-ink-2">{source.listingNote}</p>
          {source.listingAsOf && <p className="num mt-0.5 text-s text-ink-3">Listing as of {source.listingAsOf.slice(0, 10)}</p>}
        </div>

        <nav aria-label="Sections" className="mt-3 flex flex-wrap gap-1.5">
          {(Object.keys(SECTION_LABEL) as SourceSection[]).map((s) => (
            <a
              key={s}
              href={`#sec-${s}`}
              aria-current={section === s ? 'true' : undefined}
              onClick={(ev) => {
                ev.preventDefault()
                setSourceView({ id: source.id, section: s })
                document.getElementById(`sec-${s}`)?.scrollIntoView({ block: 'start' })
              }}
              className={`inline-flex min-h-[30px] items-center gap-1.5 rounded border px-2.5 text-s font-semibold no-underline ${section === s ? 'plate-current' : 'border-rule-strong bg-surface text-ink hover:border-ink hover:bg-fill'}`}
            >
              <span>{SECTION_LABEL[s]}</span>
              <span className="num">{formatCount(counts[s])}</span>
            </a>
          ))}
        </nav>
      </header>

      {state.status === 'loading' && <p role="status" className="py-8 text-center text-s text-ink-3">Loading the tables for {source.name}…</p>}
      {state.status === 'error' && (
        <div role="alert" data-testid="source-detail-error" className="mt-6 border-l-2 border-warn py-1 pl-3 text-s text-ink-2">
          <p><span className="font-semibold text-warn">The table list could not be loaded.</span> {state.message}</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className={`${BUTTON} mt-2`}>Try again</button>
        </div>
      )}
      {state.status === 'ready' && (
        <>
          <PulledSection entries={state.detail.pulled} manifest={manifest} activeDatasetId={activeDatasetId} onOpen={open} />
          {source.id === 'nada' && <NadaArchive />}
          <WithheldSection entries={state.detail.withheld} />
          <NotPulledSection entries={state.detail.notPulled} />
        </>
      )}
    </article>
  )
}
