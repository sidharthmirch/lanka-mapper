'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { Popover } from '@mui/material'
import FilterListIcon from '@mui/icons-material/FilterList'
import { useShallow } from 'zustand/react/shallow'
import type { AppTab, DatasetManifestEntry } from '@/types'
import { useAppStore } from '@/store'
import { DATASET_DOMAINS, datasetDomainIds } from '@/lib/datasetDomains'
import {
  ALL_PUBLISHERS,
  activeFilterCount,
  compatibleWithTab,
  matchesFilters,
  publisherOf,
  toggleIn,
  type DatasetFilters,
} from '@/lib/datasetFilters'
import { formatCount } from '@/lib/formatDataValue'

const LEVELS: ReadonlyArray<{ id: DatasetManifestEntry['level']; label: string }> = [
  { id: 'district', label: 'District' },
  { id: 'province', label: 'Province' },
  { id: 'national', label: 'National' },
]

function Chip({ on, count, onClick, children }: { on: boolean; count: number; onClick: () => void; children: ReactNode }) {
  const empty = count === 0 && !on
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      disabled={empty}
      className={`inline-flex min-h-[28px] items-center gap-1.5 rounded border px-2 text-s font-semibold ${
        on ? 'option-on' : 'border-rule-strong bg-surface text-ink-2 hover:border-ink hover:text-ink active:bg-rule'
      } disabled:cursor-not-allowed disabled:border-rule disabled:text-ink-3 disabled:opacity-60`}
    >
      <span>{children}</span>
      <span className="num font-normal text-ink-3">{formatCount(count)}</span>
    </button>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-t border-rule pt-2 first:border-t-0 first:pt-0">
      <h3 className="label mb-1">{title}</h3>
      {hint && <p className="mb-1.5 text-s text-ink-3">{hint}</p>}
      <div className="flex flex-wrap gap-1">{children}</div>
    </section>
  )
}

/**
 * Narrows the catalog by how recent its data is, who published it, its topic
 * and the level it reports at. Each choice shows how many datasets it would
 * leave given the other choices (faceted counts), so a filter that empties the
 * view is visible before it is picked.
 */
export default function DatasetFiltersControl({ manifest, currentTab }: { manifest: DatasetManifestEntry[]; currentTab: AppTab }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const { filters, setFilters, clearFilters } = useAppStore(useShallow((s) => ({
    filters: s.datasetFilters,
    setFilters: s.setDatasetFilters,
    clearFilters: s.clearDatasetFilters,
  })))
  const active = activeFilterCount(filters)
  const nowYear = new Date().getFullYear()
  const recentOptions = [nowYear - 2, nowYear - 1, nowYear]

  // Faceted counts: each facet counted under every other active filter.
  const counts = useMemo(() => {
    const without = (patch: Partial<DatasetFilters>) => manifest.filter((d) => matchesFilters(d, { ...filters, ...patch }))
    const byPublisher = new Map<string, number>()
    for (const d of without({ publishers: [] })) byPublisher.set(publisherOf(d).id, (byPublisher.get(publisherOf(d).id) ?? 0) + 1)
    const byDomain = new Map<string, number>()
    for (const d of without({ domains: [] })) for (const id of datasetDomainIds(d)) byDomain.set(id, (byDomain.get(id) ?? 0) + 1)
    const byLevel = new Map<string, number>()
    for (const d of without({ levels: [] })) byLevel.set(d.level, (byLevel.get(d.level) ?? 0) + 1)
    const recentPool = without({ recentFrom: null })
    const byRecent = new Map<number | null, number>([[null, recentPool.length]])
    for (const y of recentOptions) byRecent.set(y, recentPool.filter((d) => matchesFilters(d, { ...filters, recentFrom: y })).length)
    const matching = manifest.filter((d) => matchesFilters(d, filters))
    return {
      byPublisher,
      byDomain,
      byLevel,
      byRecent,
      matching: matching.length,
      inView: matching.filter((d) => compatibleWithTab(currentTab, d)).length,
    }
    // recentOptions derives from nowYear only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, filters, currentTab])

  const viewNoun = currentTab === 'map' ? 'can be mapped' : currentTab === 'plots' ? 'can be plotted' : null

  return (
    <>
      <button
        type="button"
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchor)}
        aria-label={active ? `Dataset filters, ${active} active` : 'Dataset filters'}
        className={`flex h-[34px] shrink-0 items-center gap-1 rounded border px-2 text-s font-semibold ${
          active
            ? 'border-rail-ink bg-surface text-ink hover:bg-fill'
            : 'border-rail-rule bg-rail-hover text-rail-ink hover:border-rail-ink-2'
        }`}
      >
        <FilterListIcon aria-hidden sx={{ fontSize: 18 }} />
        <span className="hidden sm:inline">Filters</span>
        {active > 0 && <span className="num">{active}</span>}
      </button>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { width: 'min(26rem, calc(100vw - 1rem))', maxHeight: 'min(36rem, calc(100dvh - 5rem))' } } }}
      >
        <div role="dialog" aria-label="Dataset filters" className="space-y-2.5 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-semi text-m font-bold text-ink">Filter datasets</h2>
            <button
              type="button"
              onClick={clearFilters}
              disabled={active === 0}
              className="min-h-[28px] text-s font-semibold text-link underline underline-offset-[3px] disabled:text-ink-3 disabled:no-underline"
            >
              Clear all
            </button>
          </div>
          <p className="text-s text-ink-2" aria-live="polite">
            <span className="num font-semibold text-ink">{formatCount(counts.matching)}</span> of <span className="num">{formatCount(manifest.length)}</span> datasets {counts.matching === 1 ? 'matches' : 'match'}
            {viewNoun && <>, <span className="num font-semibold text-ink">{formatCount(counts.inView)}</span> {viewNoun}</>}.
            Search, the inspector’s list and Random dataset use the same filter.
          </p>

          <Section title="Latest data" hint="Keeps datasets whose newest observation is this recent.">
            <Chip on={filters.recentFrom === null} count={counts.byRecent.get(null) ?? 0} onClick={() => setFilters({ recentFrom: null })}>Any year</Chip>
            {recentOptions.map((y) => (
              <Chip key={y} on={filters.recentFrom === y} count={counts.byRecent.get(y) ?? 0} onClick={() => setFilters({ recentFrom: filters.recentFrom === y ? null : y })}>
                {y === nowYear ? `${y}` : `${y} or later`}
              </Chip>
            ))}
          </Section>

          <Section title="Reports by">
            {LEVELS.map((l) => (
              <Chip key={l.id} on={filters.levels.includes(l.id)} count={counts.byLevel.get(l.id) ?? 0} onClick={() => setFilters({ levels: toggleIn(filters.levels, l.id) })}>
                {l.label}
              </Chip>
            ))}
          </Section>

          <Section title="Topic">
            {DATASET_DOMAINS.filter((d) => (counts.byDomain.get(d.id) ?? 0) > 0 || filters.domains.includes(d.id)).map((d) => (
              <Chip key={d.id} on={filters.domains.includes(d.id)} count={counts.byDomain.get(d.id) ?? 0} onClick={() => setFilters({ domains: toggleIn(filters.domains, d.id) })}>
                {d.label}
              </Chip>
            ))}
          </Section>

          <Section title="Source">
            {ALL_PUBLISHERS.filter((p) => (counts.byPublisher.get(p.id) ?? 0) > 0 || filters.publishers.includes(p.id)).map((p) => (
              <Chip key={p.id} on={filters.publishers.includes(p.id)} count={counts.byPublisher.get(p.id) ?? 0} onClick={() => setFilters({ publishers: toggleIn(filters.publishers, p.id) })}>
                {p.label}
              </Chip>
            ))}
          </Section>
        </div>
      </Popover>
    </>
  )
}
