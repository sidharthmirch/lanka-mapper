'use client'

import { useState } from 'react'
import { CircularProgress, Popover } from '@mui/material'
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline'
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined'
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline'
import HelpOutlineIcon from '@mui/icons-material/HelpOutline'
import type { PipelineJobStatus } from '@/types'
import { formatCount } from '@/lib/formatDataValue'
import {
  CADENCE_WORD,
  formatDataDay,
  formatDataTime,
  jobFreshness,
  parseDataTime,
  worstJobState,
  type FreshnessState,
} from '@/lib/freshness'
import { usePipelineStatus } from '@/hooks/usePipelineStatus'
import { useAppStore } from '@/store'

interface CatalogHealthMenuProps {
  counts: { total: number; ldflk: number; nuuuwan: number; local: number }
  loading: boolean
}

const STATE_COPY: Record<FreshnessState, { label: string; warn: boolean }> = {
  current: { label: 'Up to date', warn: false },
  stale: { label: 'Late', warn: true },
  failed: { label: 'Check failed', warn: true },
  unknown: { label: 'Not known', warn: false },
}

/** Each feed by the name the rest of the app uses (the status file's labels are the pipeline's). */
const FEED_NAME: Record<string, string> = {
  'catalog-ldflk': 'Lanka Data Foundation',
  'catalog-nuuuwan': 'Lanka Data Search',
  'population-cbsl': 'Population estimates (Central Bank)',
  'ceb-generation': 'Electricity generation mix (CEB)',
}
const feedName = (job: PipelineJobStatus) => FEED_NAME[job.id] ?? job.label

const STATE_ICON = {
  current: CheckCircleOutlineIcon,
  stale: WarningAmberOutlinedIcon,
  failed: ErrorOutlineIcon,
  unknown: HelpOutlineIcon,
} as const

/** State is carried by the icon's shape, so it still reads on the rail, where hue cannot. */
function StateIcon({ state, className }: { state: FreshnessState; className?: string }) {
  const Icon = STATE_ICON[state]
  return <Icon aria-hidden className={className} sx={{ fontSize: 16 }} />
}

/** One feed: its last update (the date its lateness is measured from) and, when late, what was expected. */
function JobRow({ job }: { job: PipelineJobStatus }) {
  const freshness = jobFreshness(job)
  const changed = parseDataTime(job.dataAsOf)
  const isCeb = job.id === 'ceb-generation'
  const late = freshness.state === 'stale'
  const tone = STATE_COPY[freshness.state].warn ? 'text-warn' : 'text-ink-2'
  return (
    <li className="border-t border-rule py-2 first:border-t-0">
      <div className="flex items-center gap-2">
        <StateIcon state={freshness.state} className={tone} />
        <span className="min-w-0 flex-1 truncate text-s font-semibold text-ink">{feedName(job)}</span>
        <span className={`text-s font-semibold ${tone}`}>
          {late ? `Late: expected ${CADENCE_WORD[job.cadence]}` : STATE_COPY[freshness.state].label}
        </span>
      </div>
      <p className="mt-0.5 pl-6 text-s text-ink-2">
        {freshness.asOf
          ? <>{isCeb ? 'Latest reading' : 'Last updated'} <span className="num">{formatDataTime(freshness.asOf)}</span></>
          : 'No update recorded yet'}
        {!isCeb && changed ? <>; the source last changed <span className="num">{formatDataTime(changed, false)}</span></> : null}
      </p>
      {freshness.state === 'failed' && <p className="mt-0.5 pl-6 text-s text-warn" title={job.message ?? undefined}>The last check did not succeed; the figures shown are from the last good one.</p>}
    </li>
  )
}

/** "Lanka Data Search has not updated since 25 Nov 2026." for each late or failed feed. */
function lateSentences(jobs: readonly PipelineJobStatus[]): string[] {
  return jobs.flatMap((job) => {
    const f = jobFreshness(job)
    if (f.state !== 'stale' && f.state !== 'failed') return []
    const since = f.asOf ? formatDataTime(f.asOf, false) : null
    if (job.id === 'ceb-generation') return [since ? `The latest electricity reading is from ${since}.` : 'No electricity reading has been recorded.']
    return [since ? `${feedName(job)} has not updated since ${since}.` : `${feedName(job)} has not updated yet.`]
  })
}

/**
 * Catalog and feed health. The rail shows the dataset count, the date the
 * catalog was last updated and, only when a source is late, a warning icon;
 * the popover says which source is late and when each was last updated. The site is rebuilt when the daily pipeline publishes new data,
 * so there is nothing to refresh from the browser.
 */
export default function CatalogHealthMenu({ counts: providerCounts, loading }: CatalogHealthMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const { status, loaded } = usePipelineStatus()
  // Count what the catalog shows (after reviewed removals), so these match the Sources tab.
  const manifest = useAppStore((s) => s.datasetManifest)
  const counts = manifest.length
    ? {
        total: manifest.length,
        ldflk: manifest.filter((d) => d.source === 'ldflk').length,
        nuuuwan: manifest.filter((d) => d.source === 'nuuuwan').length,
        local: manifest.filter((d) => d.source === 'local').length,
      }
    : providerCounts
  const jobs = status?.jobs ?? []
  const feedState: FreshnessState = loaded ? worstJobState(jobs) : 'unknown'
  const late = lateSentences(jobs)
  const lateCount = late.length
  const catalogJobs = jobs.filter((j) => j.id.startsWith('catalog-'))
  // The catalog is as old as its oldest snapshot.
  const snapshotDates = catalogJobs.map((j) => parseDataTime(j.lastSuccessAt)).filter((d): d is Date => d !== null)
  const catalogSnapshot = snapshotDates.length
    ? new Date(Math.min(...snapshotDates.map((d) => d.getTime())))
    : null
  const open = Boolean(anchor)

  return (
    <>
      <button
        type="button"
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Catalog status: ${formatCount(counts.total)} datasets${catalogSnapshot ? `, last updated ${formatDataDay(catalogSnapshot)}` : ''}${lateCount ? `, ${lateCount} ${lateCount === 1 ? 'source' : 'sources'} late` : ''}`}
        className="flex min-h-[32px] items-center gap-1.5 rounded px-2 py-1 text-s text-rail-ink-2 hover:bg-rail-hover hover:text-rail-ink active:bg-rail-rule"
      >
        {/* A warning only when a source is past its allowed age; otherwise no signal to read. */}
        {loading
          ? <CircularProgress size={12} thickness={6} sx={{ color: 'currentColor' }} />
          : feedState === 'stale' || feedState === 'failed' ? <StateIcon state={feedState} /> : null}
        {counts.total === 0 && loading ? (
          <span>Loading</span>
        ) : (
          <>
            <span className="num font-semibold text-rail-ink">{formatCount(counts.total)}</span>
            <span className="hidden sm:inline">datasets</span>
          </>
        )}
        {catalogSnapshot && (
          <span className="hidden xl:inline">last updated <span className="num">{formatDataDay(catalogSnapshot)}</span></span>
        )}
      </button>
      <Popover
        open={open}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Catalog status', sx: { mt: 0.75, width: 348, maxWidth: 'calc(100vw - 24px)' } } }}
      >
        <div className="p-3 text-ink">
          <h2 className="font-semi text-m font-bold">Dataset catalog</h2>
          <p className="mt-1 text-s text-ink-2">
            <span className="num">{formatCount(counts.total)}</span> datasets: Lanka Data Foundation <span className="num">{formatCount(counts.ldflk)}</span>,
            Lanka Data Search <span className="num">{formatCount(counts.nuuuwan)}</span>, and <span className="num">{formatCount(counts.local)}</span> tables
            from data.gov.lk, the census and the Central Bank.
          </p>
          {late.length > 0 ? (
            <div className="mt-1 text-s text-ink-2">
              {late.map((line) => <p key={line} className="font-semibold text-warn">{line}</p>)}
              <p className="mt-0.5">The figures shown are from the last update.</p>
            </div>
          ) : (
            <p className="mt-1 text-s text-ink-2">
              {catalogSnapshot
                ? <>Last updated <span className="num">{formatDataTime(catalogSnapshot)}</span>. The site checks its sources for new figures every day.</>
                : 'No update has been recorded yet.'}
            </p>
          )}

          <h2 className="mt-4 font-semi text-m font-bold">By source</h2>
          {!loaded ? (
            <p className="mt-1 text-s text-ink-3">Checking…</p>
          ) : jobs.length === 0 ? (
            <p className="mt-1 text-s text-ink-2">
              No update has been recorded yet.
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
