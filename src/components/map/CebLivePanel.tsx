'use client'

import { useEffect, useState } from 'react'
import type { MeasureSpec } from '@/types'
import { formatShare, formatValue } from '@/lib/formatDataValue'
import {
  assessFreshness,
  CEB_MAX_AGE_MS,
  findPipelineJob,
  formatAge,
  formatDataTime,
  jobFreshness,
} from '@/lib/freshness'
import { usePipelineStatus } from '@/hooks/usePipelineStatus'
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined'
import { FloatingPanelControls } from '@/components/map/FloatingPanel'

const PUBLIC_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

interface CebSource {
  name: string
  label: string
  color: string
  clean: boolean
  mw: number
  pct: number
}

interface CebData {
  fetchedAt: string
  asOf: string
  source: string
  totalMW: number
  cleanPct: number
  sources: CebSource[]
}

const MEGAWATTS: MeasureSpec = { kind: 'quantity', unit: 'MW', scale: 1, additive: true, sourceDecimals: 1 }

/**
 * National generation mix from the CEB Generation Summary. CEB publishes a
 * daily curve; a scheduled job bakes its last 15-minute reading into static
 * JSON. That is a published reading, not a live feed, so the panel names the
 * reading time and warns once the latest day is more than 36 hours old
 * (computed here, not trusted from the job's own status).
 */
/** `docked`: drawn inside the map's layers panel, without its own card. */
export default function CebLivePanel({ docked = false }: { docked?: boolean }) {
  const card = docked ? 'w-full' : 'pointer-events-auto w-[min(272px,calc(100vw-1.5rem))] rounded border bg-surface p-2.5 shadow-float'
  const [data, setData] = useState<CebData | null>(null)
  const [failed, setFailed] = useState(false)
  const { status: pipeline } = usePipelineStatus()
  // Floating on the map, the heading row ends with the panel's move and close buttons.
  const heading = (
    <div className="-mr-1 -mt-1 flex items-center gap-1">
      <h3 className="min-w-0 flex-1 font-semi text-m font-bold text-ink">Generation mix</h3>
      <FloatingPanelControls />
    </div>
  )

  useEffect(() => {
    let cancelled = false
    void fetch(`${PUBLIC_BASE_PATH}/data/ceb-generation.json`, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<CebData>) : Promise.reject(new Error('no data'))))
      .then((d) => {
        if (!cancelled) setData(d)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (failed) {
    return (
      <div className={`${card} border-rule text-s text-ink-2`}>
        {!docked && heading}
        <p className="text-m font-semibold text-ink">Generation mix unavailable</p>
        <p className="mt-1">The CEB snapshot could not be loaded. Close this panel and try again later.</p>
      </div>
    )
  }
  if (!data) {
    return (
      <div role="status" className={`${card} border-rule text-s text-ink-2`}>
        {!docked && heading}
        <p>Loading the latest CEB reading…</p>
      </div>
    )
  }

  const job = findPipelineJob(pipeline, 'ceb-generation')
  const freshness = job
    ? jobFreshness(job)
    : assessFreshness({ asOf: data.asOf, maxAgeMs: CEB_MAX_AGE_MS })
  const reading = freshness.asOf ?? null
  const readingText = reading ? `${formatDataTime(reading)} SLT` : data.asOf
  const outOfDate = freshness.state === 'stale' || freshness.state === 'failed'
  const top = data.sources.filter((s) => s.mw > 0).slice(0, 6)
  const domain = data.sources.map((s) => s.mw)

  return (
    <div
      data-freshness={freshness.state}
      className={`${card} ${outOfDate ? 'border-warn' : 'border-rule'}`}
    >
      {!docked && heading}
      <p className="num text-s text-ink-2">{readingText}</p>
      <p className={`mt-0.5 flex items-start gap-1 text-s ${outOfDate ? 'text-warn' : 'text-ink-2'}`}>
        {outOfDate && <WarningAmberOutlinedIcon aria-hidden sx={{ fontSize: 14, mt: '1px' }} />}
        {freshness.state === 'failed'
          ? `Refresh failed${job?.message ? `: ${job.message}` : ''}. Showing the last published day.`
          : freshness.state === 'stale' && freshness.ageMs !== null
            ? `Out of date: this reading is ${formatAge(freshness.ageMs)} old.`
            : 'Last reading of the latest day CEB published.'}
      </p>

      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="num text-l font-bold text-ink">
          {formatValue(data.totalMW, MEGAWATTS, 'table')}
        </span>
        <span className="unit">MW</span>
        <span className="num ml-auto text-s font-semibold text-ink-2">
          {formatShare(data.cleanPct / 100)} renewable
        </span>
      </div>

      <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded border border-rule" aria-hidden>
        {data.sources
          .filter((s) => s.pct > 0)
          .map((s) => (
            <span key={s.name} title={`${s.label} ${formatShare(s.pct / 100)}`} style={{ width: `${s.pct}%`, background: s.color }} />
          ))}
      </div>

      <table className="mt-2 w-full text-s">
        <caption className="sr-only">Generation by source in megawatts and share of total</caption>
        <thead className="sr-only">
          <tr><th scope="col">Source</th><th scope="col">MW</th><th scope="col">Share</th></tr>
        </thead>
        <tbody>
          {top.map((s) => (
            <tr key={s.name}>
              <td className="py-0.5">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded" style={{ background: s.color }} />
                  <span className="truncate text-ink-2">{s.label}</span>
                </span>
              </td>
              <td className="num py-0.5 text-right text-ink-3">{formatValue(s.mw, MEGAWATTS, 'table', { domain })}</td>
              <td className="num w-14 py-0.5 text-right font-semibold text-ink">{formatShare(s.pct / 100)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mt-2 border-t border-rule pt-1.5 text-s text-ink-3">
        CEB Generation Summary, national total. Times are Sri Lanka time.
      </p>
    </div>
  )
}
