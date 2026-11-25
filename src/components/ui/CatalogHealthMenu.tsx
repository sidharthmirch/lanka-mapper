'use client'

import { useState } from 'react'
import { CircularProgress, Popover } from '@mui/material'
import SyncIcon from '@mui/icons-material/Sync'
import type { PipelineJobStatus } from '@/types'
import { formatCount } from '@/lib/formatDataValue'
import {
  formatAge,
  formatDataDay,
  formatDataTime,
  jobFreshness,
  parseDataTime,
  worstJobState,
  type FreshnessState,
} from '@/lib/freshness'
import { usePipelineStatus } from '@/hooks/usePipelineStatus'

interface CatalogHealthMenuProps {
  counts: { total: number; ldflk: number; nuuuwan: number; local: number }
  /** When this browser last loaded the catalog. */
  lastSync: number | null
  loading: boolean
  onSync: () => void
}

const STATE_COPY: Record<FreshnessState, { label: string; color: string }> = {
  current: { label: 'Up to date', color: 'var(--good)' },
  stale: { label: 'Out of date', color: 'var(--amber)' },
  failed: { label: 'Failed', color: 'var(--bad)' },
  unknown: { label: 'Unknown', color: 'var(--ink-3)' },
}

function StateDot({ state }: { state: FreshnessState }) {
  const { color } = STATE_COPY[state]
  // Filled for up to date; hollow otherwise, so state never rests on colour alone.
  return state === 'current'
    ? <span aria-hidden className="inline-block h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: color }} />
    : <span aria-hidden className="inline-block h-[7px] w-[7px] shrink-0 rounded-full border-[1.5px]" style={{ borderColor: color }} />
}

function JobRow({ job }: { job: PipelineJobStatus }) {
  const freshness = jobFreshness(job)
  const snapshot = parseDataTime(job.lastSuccessAt)
  const data = parseDataTime(job.dataAsOf)
  const isCeb = job.id === 'ceb-generation'
  return (
    <li className="border-t border-[var(--border)] py-2 first:border-t-0">
      <div className="flex items-center gap-2">
        <StateDot state={freshness.state} />
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-[var(--ink)]">{job.label}</span>
        <span className="text-[11.5px] font-semibold" style={{ color: STATE_COPY[freshness.state].color }}>
          {STATE_COPY[freshness.state].label}
        </span>
      </div>
      <p className="mt-0.5 pl-[15px] text-[11.5px] leading-snug text-[var(--ink-2)]">
        {isCeb
          ? data ? <>Latest reading <span className="date">{formatDataTime(data)}</span> SLT</> : 'No reading time'
          : snapshot ? <>Snapshot <span className="date">{formatDataTime(snapshot)}</span></> : 'No successful snapshot'}
        {freshness.ageMs !== null && freshness.state !== 'current' ? ` (${formatAge(freshness.ageMs)} old)` : ''}
        {!isCeb && data ? <> · upstream changed <span className="date">{formatDataTime(data, false)}</span></> : null}
      </p>
      {job.message && <p className="mt-0.5 pl-[15px] text-[11.5px] leading-snug text-[var(--amber)]">{job.message}</p>}
    </li>
  )
}

/**
 * The one home for catalog and feed health. The header shows a single dot,
 * the dataset count and the catalog snapshot date; the popover explains each
 * scheduled snapshot and holds the only "Sync" action (a live refetch from
 * upstream, bypassing the same-origin snapshot).
 */
export default function CatalogHealthMenu({ counts, lastSync, loading, onSync }: CatalogHealthMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const { status, loaded } = usePipelineStatus()
  const jobs = status?.jobs ?? []
  const feedState: FreshnessState = loaded ? worstJobState(jobs) : 'unknown'
  const catalogJobs = jobs.filter((j) => j.id.startsWith('catalog-'))
  // The catalog is as old as its oldest snapshot.
  const snapshotDates = catalogJobs.map((j) => parseDataTime(j.lastSuccessAt)).filter((d): d is Date => d !== null)
  const catalogSnapshot = snapshotDates.length
    ? new Date(Math.min(...snapshotDates.map((d) => d.getTime())))
    : null
  const loadedAt = lastSync ? formatDataTime(new Date(lastSync)) : null
  const open = Boolean(anchor)

  return (
    <>
      <button
        type="button"
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Catalog status: ${formatCount(counts.total)} datasets${catalogSnapshot ? `, snapshot as of ${formatDataDay(catalogSnapshot)}` : ''}, feeds ${STATE_COPY[feedState].label.toLowerCase()}`}
        className="flex min-h-[32px] items-center gap-1.5 rounded-md px-2 py-1 text-[var(--ink-2)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--ink)]"
      >
        {loading ? <CircularProgress size={10} thickness={6} sx={{ color: 'var(--ink-3)' }} /> : <StateDot state={feedState} />}
        {counts.total === 0 && loading ? (
          <span className="text-[11.5px]">Loading</span>
        ) : (
          <>
            <span className="num text-[11.5px] font-medium">{formatCount(counts.total)}</span>
            <span className="hidden text-[11.5px] sm:inline">datasets</span>
          </>
        )}
        {catalogSnapshot && (
          <span className="hidden text-[11.5px] text-[var(--ink-3)] xl:inline">· as of <span className="date">{formatDataDay(catalogSnapshot)}</span></span>
        )}
      </button>
      <Popover
        open={open}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { mt: 0.75, width: 348, maxWidth: 'calc(100vw - 24px)', border: '1px solid var(--border)', backgroundColor: 'var(--surface)', boxShadow: 'var(--shadow-lg)' } } }}
      >
        <div role="dialog" aria-label="Catalog and feed status" className="p-3.5 text-[var(--ink)]">
          <h2 className="text-[13px] font-semibold">Dataset catalog</h2>
          <p className="mt-1 text-[12px] leading-snug text-[var(--ink-2)]">
            <span className="num">{formatCount(counts.total)}</span> datasets: LDFLK <span className="num">{formatCount(counts.ldflk)}</span>,
            Lanka Data Search <span className="num">{formatCount(counts.nuuuwan)}</span>, curated GOV.LK <span className="num">{formatCount(counts.local)}</span>.
          </p>
          <p className="mt-1 text-[12px] leading-snug text-[var(--ink-2)]">
            {catalogSnapshot
              ? <>Snapshot as of <span className="date">{formatDataTime(catalogSnapshot)}</span>{loadedAt ? <>, loaded here at <span className="date">{loadedAt}</span></> : null}.</>
              : loadedAt ? <>Loaded in this browser at <span className="date">{loadedAt}</span>.</> : 'Not loaded yet.'}
          </p>
          <button
            type="button"
            onClick={onSync}
            disabled={loading}
            className="mt-2.5 flex min-h-[32px] items-center gap-1.5 rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-progress disabled:opacity-60"
          >
            {loading ? <CircularProgress size={11} thickness={6} sx={{ color: 'currentColor' }} /> : <SyncIcon sx={{ fontSize: 14 }} />}
            {loading ? 'Syncing…' : 'Sync dataset catalog'}
          </button>
          <p className="mt-1 text-[11px] leading-snug text-[var(--ink-3)]">Refetches the catalog live from upstream instead of the snapshot.</p>

          <h2 className="mt-4 text-[13px] font-semibold">Scheduled snapshots</h2>
          {!loaded ? (
            <p className="mt-1 text-[12px] text-[var(--ink-3)]">Checking…</p>
          ) : jobs.length === 0 ? (
            <p className="mt-1 text-[12px] leading-snug text-[var(--ink-2)]">
              No feed status has been published, so snapshot ages are unknown. Panels built on snapshots show the time of their own reading.
            </p>
          ) : (
            <ul className="mt-1">
              {jobs.map((job) => <JobRow key={job.id} job={job} />)}
            </ul>
          )}
        </div>
      </Popover>
    </>
  )
}
