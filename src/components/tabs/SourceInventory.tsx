'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import ExternalLink from '@/components/ui/ExternalLink'
import { yearSpan } from '@/lib/timelineLabels'
import { datasetYearRange } from '@/lib/datasetRecency'
import { useAppStore } from '@/store'
import type { AppTab, DatasetManifestEntry } from '@/types'
import { formatCount } from '@/lib/formatDataValue'
import { formatDataTime, parseDataTime } from '@/lib/freshness'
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

/** Whether the "Left out" list is complete, in a reader's words. */
const LISTING_LABEL: Record<UpstreamListing, string> = {
  complete: 'Left-out list complete',
  partial: 'Left-out list may be incomplete',
  unavailable: 'Left-out list incomplete',
}

const LISTING_MEANING: Record<UpstreamListing, string> = {
  complete: 'Everything this source publishes was checked, so the list under Left out is complete.',
  partial: 'Only part of what this source publishes could be checked, so the list under Left out may be incomplete.',
  unavailable: "This source's own list of tables could not be read, so Left out names only tables known from other documents.",
}

const SECTION_LABEL: Record<SourceSection, string> = {
  pulled: 'Tables shown',
  withheld: 'Withheld or flagged',
  'not-pulled': 'Left out',
}

const ACTION_LABEL: Record<WithheldAction, string> = {
  purge: 'Removed after review',
  withhold: 'Withheld',
  flag: 'Marked as suspect',
  note: 'Notes',
  'parse-drop': 'Left out when read',
}
const ACTION_ORDER: WithheldAction[] = ['purge', 'withhold', 'flag', 'note', 'parse-drop']
/** Red is for purged, withheld and suspect values only. */
const WARN_ACTIONS = new Set<WithheldAction>(['purge', 'withhold', 'flag'])
/** Long lists of near-identical rows start closed. */
const COLLAPSED_ACTIONS = new Set<WithheldAction>(['parse-drop'])

/** What a table is used for besides the map, plots and table. */
const ROLE_LABEL: Record<Exclude<AppSurface, 'map' | 'plots' | 'table'>, string> = {
  denominator: 'working out rates per person or per km²',
  overlay: 'a map layer',
  archive: 'the archive list below',
  'live-panel': 'the generation mix panel on the map',
}

/** Review notes are written as clauses ("every district reports 0 km"); start them as sentences. */
function sentenceCase(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text
}

function readerDate(raw: string | undefined): string | null {
  const date = parseDataTime(raw)
  return date ? formatDataTime(date, false) : null
}

/** File paths, script and function names, commits: real provenance, one click away. */
function TechnicalDetail({ children }: { children: ReactNode }) {
  return (
    <details className="mt-0.5 text-s text-ink-3">
      <summary className="cursor-pointer text-ink-2 hover:text-ink hover:underline">Technical detail</summary>
      <div className="mt-1 space-y-0.5 border-l border-rule pl-2 [overflow-wrap:anywhere]">{children}</div>
    </details>
  )
}

function levelLabel(level: PulledEntry['level']): string {
  // Map layers say what they hold in their count ("25 shapes"), so only regional levels are named.
  if (!level || level === 'point' || level === 'line' || level === 'polygon') return ''
  return level[0].toUpperCase() + level.slice(1)
}

function yearsLabel(years: PulledEntry['years']): string {
  if (!years) return ''
  return datasetYearRange({ years: [years.first, years.last] })
}

function scopeLabel(e: WithheldEntry): string {
  const parts: string[] = []
  if (e.metric) parts.push(e.metric)
  if (e.region) parts.push(e.region)
  if (e.year !== undefined) parts.push(yearSpan(e.year, e.untilYear ?? e.year))
  return parts.join(', ')
}

/** The source's own page for an entry, when it has one. */
function SourcePage({ url }: { url?: string }) {
  if (!url) return null
  return <span className="block text-s"><ExternalLink href={url} className="font-normal">Source page</ExternalLink></span>
}

/** Where an entry lives in the source: repository and path, technical. */
function UpstreamLine({ upstream }: { upstream: { id: string; repo?: string } }) {
  const { id, repo } = upstream
  return <p>{repo && repo !== id ? `${repo}: ` : ''}{id}</p>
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

// Source list

/** "57 tables shown · 6 withheld or flagged · 57 left out": the one summary of a source. */
export function sourceCountsLine(counts: SourceSummary['counts']): string {
  return [
    `${formatCount(counts.pulled)} ${counts.pulled === 1 ? 'table' : 'tables'} shown`,
    `${formatCount(counts.withheld)} withheld or flagged`,
    `${formatCount(counts.notPulled)} left out`,
  ].join(' · ')
}

export function SourceList() {
  const setSourceView = useAppStore((s) => s.setSourceView)
  const sources = useMemo(() => listSources(), [])
  return (
    <section aria-labelledby="inventory-heading" data-testid="source-list" className="mt-8">
      <h2 id="inventory-heading" className="font-semi text-l font-bold text-ink">Where the data comes from</h2>
      <p className="mt-1 max-w-[72ch] text-m text-ink-2">
        The collections and sites this site reads. Open one for its licence, the tables shown here, the figures
        withheld or flagged, and what was left out and why.
      </p>
      <ul className="mt-3 divide-y divide-rule border-y border-rule">
        {sources.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => setSourceView({ id: s.id })}
              data-testid={`source-row-${s.id}`}
              aria-label={`${s.name}: ${sourceCountsLine(s.counts)}.${s.upstreamListing === 'complete' ? '' : ` ${LISTING_LABEL[s.upstreamListing]}.`}`}
              className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-1 py-2.5 text-left hover:bg-fill active:bg-rule md:grid-cols-[minmax(0,1fr)_auto_auto]"
            >
              <span className="min-w-0">
                <span className="block text-m font-semibold text-ink group-hover:underline">{s.name}</span>
                <span className="block text-s text-ink-3">{s.publisher}</span>
              </span>
              <span className="col-start-1 row-start-2 flex flex-wrap gap-x-4 gap-y-0.5 text-s md:col-start-2 md:row-start-1 md:justify-end md:text-right">
                <span className="num text-ink-2">{sourceCountsLine(s.counts)}</span>
                {s.upstreamListing !== 'complete' && <span className="text-ink-3">{LISTING_LABEL[s.upstreamListing]}</span>}
              </span>
              <ChevronRightIcon sx={{ fontSize: 20 }} className="col-start-2 row-span-2 row-start-1 text-ink-3 group-hover:text-ink md:col-start-3 md:row-span-1" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

// Detail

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
      <SectionHeading id="sec-pulled" title={SECTION_LABEL.pulled} count={entries.length} />
      <p className="mt-1 max-w-[72ch] text-s text-ink-2">Each table this site shows from this source, its years, and where it appears.</p>
      {entries.length > PAGE && <FilterBox value={query} onChange={setQuery} label="Filter tables shown" count={filtered.length} total={entries.length} />}
      {filtered.length === 0 ? (
        <p className="py-3 text-s text-ink-3">{entries.length === 0 ? 'No table from this source is shown.' : `No table matches “${query}”.`}</p>
      ) : (
        <ul className="mt-1 divide-y divide-rule">
          {shown.map((e) => {
            const dataset = e.datasetId ? manifest.get(e.datasetId) : undefined
            const facts = [levelLabel(e.level), yearsLabel(e.years), e.rows !== undefined ? `${formatCount(e.rows)} ${e.rowsLabel ?? 'rows'}` : ''].filter(Boolean)
            const roles = e.appearsIn.filter((s): s is keyof typeof ROLE_LABEL => s in ROLE_LABEL)
            return (
              <li key={e.id} className="grid gap-x-4 gap-y-1 py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <div className="min-w-0">
                  <span className="block text-m font-semibold text-ink">
                    {e.title}
                    {dataset && dataset.id === activeDatasetId ? <span className="font-normal text-ink-3"> (on screen)</span> : null}
                  </span>
                  {facts.length > 0 && <span className="num block text-s text-ink-2">{facts.join(' · ')}</span>}
                  {roles.length > 0 && <span className="block text-s text-ink-2">Used for {roles.map((r) => ROLE_LABEL[r]).join(' and ')}</span>}
                  {e.note && <span className="block max-w-[80ch] text-s text-ink-2">{e.note}</span>}
                  {e.link && <span className="block text-s"><ExternalLink href={e.link.url}>{e.link.label}</ExternalLink></span>}
                  <SourcePage url={e.upstream.url} />
                  {e.upstream.series && e.upstream.series.length > 0 && (
                    <details className="mt-0.5 text-s">
                      <summary className="cursor-pointer text-link hover:underline">{formatCount(e.upstream.series.length)} series in this table</summary>
                      <ul className="mt-1 max-h-48 overflow-y-auto overscroll-contain border-l border-rule pl-2 text-ink-2">
                        {e.upstream.series.map((s) => <li key={s}>{s}</li>)}
                      </ul>
                    </details>
                  )}
                  <TechnicalDetail>
                    <UpstreamLine upstream={e.upstream} />
                    {e.detail && <p>{e.detail}</p>}
                    {e.inputs && e.inputs.length > 0 && <p>Built from: {e.inputs.join('; ')}</p>}
                  </TechnicalDetail>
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

function WithheldSection({ entries, manifest }: { entries: WithheldEntry[]; manifest: Map<string, DatasetManifestEntry> }) {
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => filterEntries(entries, query), [entries, query])
  const groups = useMemo(() => ACTION_ORDER.map((a) => ({ action: a, entries: filtered.filter((e) => e.action === a) })).filter((g) => g.entries.length > 0), [filtered])
  return (
    <section aria-labelledby="sec-withheld" data-testid="section-withheld" className="mt-8">
      <SectionHeading id="sec-withheld" title={SECTION_LABEL.withheld} count={entries.length} />
      <p className="mt-1 max-w-[72ch] text-s text-ink-2">
        Tables removed after review, figures withheld or marked as suspect, reviewed notes, and rows left out when the
        source is read. The source&apos;s own files are never changed.
      </p>
      {entries.length > PAGE && <FilterBox value={query} onChange={setQuery} label="Filter withheld or flagged entries" count={filtered.length} total={entries.length} />}
      {entries.length === 0 && <p className="py-3 text-s text-ink-3">Nothing withheld or flagged for this source.</p>}
      {entries.length > 0 && filtered.length === 0 && <p className="py-3 text-s text-ink-3">No entry matches “{query}”.</p>}
      {groups.map((g) => <WithheldGroup key={g.action} action={g.action} entries={g.entries} resetKey={query} manifest={manifest} />)}
    </section>
  )
}

function WithheldGroup({ action, entries, resetKey, manifest }: { action: WithheldAction; entries: WithheldEntry[]; resetKey: string; manifest: Map<string, DatasetManifestEntry> }) {
  const { shown, more } = usePaged(entries, resetKey)
  const warn = WARN_ACTIONS.has(action)
  const heading = (
    <>
      <span className={warn ? 'text-warn' : ''}>{ACTION_LABEL[action]}</span>
      <span className="num font-normal text-ink-3">{formatCount(entries.length)}</span>
    </>
  )
  const list = (
    <>
      <ul className="mt-1 divide-y divide-rule border-t border-rule">
        {shown.map((e) => {
          const scope = scopeLabel(e)
          const reviewed = readerDate(e.reviewedAt)
          return (
            <li key={e.id} className="py-1.5 text-s">
              <span className="block font-semibold text-ink">{e.title}</span>
              {scope && <span className="num block text-ink-2">{scope}</span>}
              <span className="block text-ink-2">
                <span className={warn ? 'font-semibold text-warn' : 'font-semibold text-ink'}>{INVENTORY_REASONS[e.reason].label}.</span> {sentenceCase(e.explanation)}
              </span>
              {e.duplicateOf && <span className="block text-ink-3">Same figures as {manifest.get(e.duplicateOf)?.name ?? e.duplicateOf}</span>}
              {e.items && e.items.length > 0 && e.action !== 'purge' && (
                <span className="block break-words text-ink-3">Left out: {e.items.join(', ')}</span>
              )}
              {reviewed && <span className="num block text-ink-3">Reviewed {reviewed}</span>}
              {e.action === 'purge' && e.items && e.items.length > 0 && (
                <TechnicalDetail><p>Source files: {e.items.join(', ')}</p></TechnicalDetail>
              )}
            </li>
          )
        })}
      </ul>
      {more}
    </>
  )
  if (COLLAPSED_ACTIONS.has(action)) {
    return (
      <details className="group/coll mt-3">
        <summary className="label flex cursor-pointer items-baseline gap-1.5 hover:underline">
          {heading}
          <span className="font-normal text-link group-open/coll:hidden">Show</span>
          <span className="hidden font-normal text-link group-open/coll:inline">Hide</span>
        </summary>
        {list}
      </details>
    )
  }
  return (
    <div className="mt-3">
      <h4 className="label flex items-baseline gap-1.5">{heading}</h4>
      {list}
    </div>
  )
}

function NotPulledSection({ entries }: { entries: NotPulledEntry[] }) {
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => filterEntries(entries, query), [entries, query])
  const groups = useMemo(() => groupByReason(filtered), [filtered])
  return (
    <section aria-labelledby="sec-not-pulled" data-testid="section-not-pulled" className="mt-8">
      <SectionHeading id="sec-not-pulled" title={SECTION_LABEL['not-pulled']} count={entries.length} />
      <p className="mt-1 max-w-[72ch] text-s text-ink-2">What this source publishes that is not on this site, grouped by why.</p>
      {entries.length > 0 && <FilterBox value={query} onChange={setQuery} label="Filter tables left out" count={filtered.length} total={entries.length} />}
      {entries.length === 0 && <p className="py-3 text-s text-ink-3">Nothing this source publishes is known to be left out.</p>}
      {entries.length > 0 && filtered.length === 0 && <p className="py-3 text-s text-ink-3">No table matches “{query}”.</p>}
      {groups.map((g) => <ReasonGroupList key={g.reason} reason={g.reason} entries={g.entries} resetKey={query} />)}
    </section>
  )
}

function ReasonGroupList({ reason, entries, resetKey }: { reason: NotPulledEntry['reason']; entries: NotPulledEntry[]; resetKey: string }) {
  const { shown, more } = usePaged(entries, resetKey)
  const meta = INVENTORY_REASONS[reason]
  const list = (
    <>
      <p className="max-w-[72ch] text-s text-ink-2">{meta.definition}</p>
      <ul className="mt-1 divide-y divide-rule border-t border-rule">
        {shown.map((e) => {
          const decided = readerDate(e.decidedAt)
          return (
            <li key={e.id} className="py-1.5 text-s">
              <span className="block font-semibold text-ink">
                {e.title}
                {e.count && e.count > 1 ? <span className="num font-normal text-ink-3"> ({formatCount(e.count)} items)</span> : null}
              </span>
              <span className="block text-ink-2">{e.explanation}</span>
              {e.hints && e.hints.length > 0 && <span className="block text-ink-3">{e.hints.join('; ')}</span>}
              {decided && <span className="num block text-ink-3">Decided {decided}</span>}
              <SourcePage url={e.upstream.url} />
              <TechnicalDetail>
                <UpstreamLine upstream={e.upstream} />
                {e.rule && <p>Rule: {e.rule.name} in {e.rule.file}</p>}
              </TechnicalDetail>
            </li>
          )
        })}
      </ul>
      {more}
    </>
  )
  // Long runs of near-identical undecided tables start closed.
  if (reason === 'not-yet-reviewed') {
    return (
      <details className="group/coll mt-4" data-testid={`reason-${reason}`}>
        <summary className="flex cursor-pointer items-baseline gap-1.5 font-semi text-m font-bold text-ink hover:underline">
          {meta.label} <span className="num font-normal text-ink-3">{formatCount(entries.length)}</span>
          <span className="text-s font-normal text-link group-open/coll:hidden">Show</span>
          <span className="hidden text-s font-normal text-link group-open/coll:inline">Hide</span>
        </summary>
        {list}
      </details>
    )
  }
  return (
    <div className="mt-4" data-testid={`reason-${reason}`}>
      <h4 className="font-semi text-m font-bold text-ink">
        {meta.label} <span className="num font-normal text-ink-3">{formatCount(entries.length)}</span>
      </h4>
      {list}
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
  const onScreen = activeDatasetId ? manifest.get(activeDatasetId) : undefined
  const checked = readerDate(source.listingAsOf ?? undefined)
  const homepage = /^https?:/.test(source.homepage) ? source.homepage : null
  const technical = source.fetch.technical || source.listingDetail || source.fetch.scripts.length > 0

  return (
    <article aria-labelledby="source-detail-heading" data-testid="source-detail" data-source={source.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => setSourceView(null)} className={BUTTON}>
          <ArrowBackIcon sx={{ fontSize: 16 }} aria-hidden />
          All sources
        </button>
        {onScreen && (
          // The bar above still names the dataset on screen; say so, so it is not read as this page's subject.
          <p data-testid="source-detail-on-screen" className="text-s text-ink-3">
            The bar above shows the dataset on screen, <span className="text-ink-2">{onScreen.name}</span>. This page is about a source.
          </p>
        )}
      </div>

      <header className="mt-3">
        <p className="label">Source</p>
        <h2 id="source-detail-heading" ref={headingRef} tabIndex={-1} className="font-semi text-title font-bold text-ink outline-none">{source.name}</h2>
        <p className="mt-0.5 max-w-[72ch] text-s text-ink-2">{source.publisher}</p>
        <p className="num mt-2 text-m text-ink">{sourceCountsLine(source.counts)}</p>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-s sm:grid-cols-2">
          <div className="flex gap-2 border-b border-rule pb-1">
            <dt className="w-28 shrink-0 text-ink-2">Licence</dt>
            <dd className="min-w-0 text-ink">
              {source.licence.url ? <ExternalLink href={source.licence.url}>{source.licence.label}</ExternalLink> : source.licence.label}
              <span className="block text-ink-3">{source.licence.basis}</span>
              {source.licence.terms && (
                <ul className="mt-1 list-disc space-y-1 pl-4 text-ink-3">
                  {source.licence.terms.map((term) => <li key={term}>{term}</li>)}
                </ul>
              )}
              {source.licence.notice && (
                <details className="mt-1 text-ink-3">
                  <summary className="cursor-pointer text-ink-2 hover:text-ink hover:underline">Full notice</summary>
                  <p className="mt-1 border-l border-rule pl-2">{source.licence.notice}</p>
                </details>
              )}
            </dd>
          </div>
          <div className="flex gap-2 border-b border-rule pb-1">
            <dt className="w-28 shrink-0 text-ink-2">Website</dt>
            <dd className="min-w-0 text-ink [overflow-wrap:anywhere]">
              {homepage
                ? <ExternalLink href={homepage}>{homepage.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</ExternalLink>
                : <span className="text-ink-2">No official page recorded</span>}
            </dd>
          </div>
          <div className="flex gap-2 border-b border-rule pb-1 sm:col-span-2">
            <dt className="w-28 shrink-0 text-ink-2">How the site gets it</dt>
            <dd className="min-w-0 text-ink">{source.fetch.method}</dd>
          </div>
        </dl>

        <div data-testid="listing-status" className="mt-3 border-l-2 border-ink py-1 pl-3">
          <p className="text-m text-ink">
            <span className="font-semibold">{LISTING_LABEL[source.upstreamListing]}.</span>{' '}
            {LISTING_MEANING[source.upstreamListing]}
          </p>
          <p className="mt-0.5 max-w-[80ch] text-s text-ink-2">{source.listingNote}</p>
          {checked && <p className="num mt-0.5 text-s text-ink-3">List as of {checked}</p>}
        </div>

        {technical && (
          <TechnicalDetail>
            {source.fetch.technical && <p>{source.fetch.technical}</p>}
            {source.listingDetail && <p>{source.listingDetail}</p>}
            {source.fetch.scripts.length > 0 && <p>Scripts: {source.fetch.scripts.join(', ')}</p>}
            {source.fetch.upstream.length > 0 && <p>Read from: {source.fetch.upstream.join(', ')}</p>}
            {source.fetch.snapshots && source.fetch.snapshots.length > 0 && <p>Stored as: {source.fetch.snapshots.join(', ')}</p>}
            {source.fetch.pipelineJob && <p>Pipeline job: {source.fetch.pipelineJob}</p>}
          </TechnicalDetail>
        )}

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
              className={`inline-flex min-h-[30px] items-center gap-1.5 rounded border px-2.5 text-s font-semibold no-underline ${section === s ? 'option-on' : 'border-rule-strong bg-surface text-ink hover:border-ink hover:bg-fill'}`}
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
          <p><span className="font-semibold text-warn">The table list could not be loaded.</span> Check the connection and try again.</p>
          <TechnicalDetail><p>{state.message}</p></TechnicalDetail>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className={`${BUTTON} mt-2`}>Try again</button>
        </div>
      )}
      {state.status === 'ready' && (
        <>
          <PulledSection entries={state.detail.pulled} manifest={manifest} activeDatasetId={activeDatasetId} onOpen={open} />
          {source.id === 'nada' && <NadaArchive />}
          <WithheldSection entries={state.detail.withheld} manifest={manifest} />
          <NotPulledSection entries={state.detail.notPulled} />
        </>
      )}
    </article>
  )
}
