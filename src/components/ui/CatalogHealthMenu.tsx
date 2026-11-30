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
  loading: boolean
}

const STATE_COPY: Record<FreshnessState, { label: string; warn: boolean }> = {
  current: { label: 'Up to date', warn: false },
  stale: { label: 'Out of date', warn: true },
  failed: { label: 'Failed', warn: true },
  unknown: { label: 'Unknown', warn: false },
}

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

function JobRow({ job }: { job: PipelineJobStatus }) {
  const freshness = jobFreshness(job)
  const snapshot = parseDataTime(job.lastSuccessAt)
  const data = parseDataTime(job.dataAsOf)
  const isCeb = job.id === 'ceb-generation'
  const tone = STATE_COPY[freshness.state].warn ? 'text-warn' : 'text-ink-2'
  return (
    <li className="border-t border-rule py-2 first:border-t-0">
      <div className="flex items-center gap-2">
        <StateIcon state={freshness.state} className={tone} />
        <span className="min-w-0 flex-1 truncate text-s font-semibold text-ink">{job.label}</span>
        <span className={`text-s font-semibold ${tone}`}>{STATE_COPY[freshness.state].label}</span>
      </div>
      <p className="mt-0.5 pl-6 text-s text-ink-2">
        {isCeb
          ? data ? <>Latest reading <span className="num">{formatDataTime(data)}</span> SLT</> : 'No reading time'
          : snapshot ? <>Updated <span className="num">{formatDataTime(snapshot)}</span></> : 'Not updated yet'}
        {freshness.ageMs !== null && freshness.state !== 'current' ? ` (${formatAge(freshness.ageMs)} old)` : ''}
        {!isCeb && data ? <>, source last changed <span className="num">{formatDataTime(data, false)}</span></> : null}
      </p>
      {job.message && <p className="mt-0.5 pl-6 text-s text-warn">{job.message}</p>}
    </li>
  )
}

/**
 * Catalog and feed health. The rail shows one state icon, the dataset count and
 * the date the catalog was last updated; the popover lists when each source was
 * last updated. The site is rebuilt when the daily pipeline publishes new data,
 * so there is nothing to refresh from the browser.
 */
export default function CatalogHealthMenu({ counts, loading }: CatalogHealthMenuProps) {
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
  const open = Boolean(anchor)

  return (
    <>
      <button
        type="button"
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Catalog status: ${formatCount(counts.total)} datasets${catalogSnapshot ? `, last updated ${formatDataDay(catalogSnapshot)}` : ''}, feeds ${STATE_COPY[feedState].label.toLowerCase()}`}
        className="flex min-h-[32px] items-center gap-1.5 rounded px-2 py-1 text-s text-rail-ink-2 hover:bg-rail-hover hover:text-rail-ink active:bg-rail-rule"
      >
        {loading ? <CircularProgress size={12} thickness={6} sx={{ color: 'currentColor' }} /> : <StateIcon state={feedState} />}
        {counts.total === 0 && loading ? (
          <span>Loading</span>
        ) : (
          <>
            <span className="num font-semibold text-rail-ink">{formatCount(counts.total)}</span>
            <span className="hidden sm:inline">datasets</span>
          </>
        )}
        {catalogSnapshot && (
          <span className="hidden xl:inline">updated <span className="num">{formatDataDay(catalogSnapshot)}</span></span>
        )}
      </button>
      <Popover
        open={open}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { mt: 0.75, width: 348, maxWidth: 'calc(100vw - 24px)' } } }}
      >
        <div role="dialog" aria-label="Catalog and feed status" className="p-3 text-ink">
          <h2 className="font-semi text-m font-bold">Dataset catalog</h2>
          <p className="mt-1 text-s text-ink-2">
            <span className="num">{formatCount(counts.total)}</span> datasets: Lanka Data Foundation <span className="num">{formatCount(counts.ldflk)}</span>,
            Lanka Data Search <span className="num">{formatCount(counts.nuuuwan)}</span>, curated tables <span className="num">{formatCount(counts.local)}</span>.
          </p>
          <p className="mt-1 text-s text-ink-2">
            {catalogSnapshot
              ? <>Last updated <span className="num">{formatDataTime(catalogSnapshot)}</span>. The site picks up new data when it is published, about once a day.</>
              : 'The update time has not been published.'}
          </p>

          <h2 className="mt-4 font-semi text-m font-bold">Last updated, by source</h2>
          {!loaded ? (
            <p className="mt-1 text-s text-ink-3">Checking…</p>
          ) : jobs.length === 0 ? (
            <p className="mt-1 text-s text-ink-2">
              Update times have not been published.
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
