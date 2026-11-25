'use client'

import type { MeasureSpec } from '@/types'
import type { RegionModel } from '@/lib/regionModel'
import { formatValue, measureUnitLabel } from '@/lib/formatDataValue'
import { useAnimatedScalar } from '@/hooks/useAnimatedScalar'

interface SnapshotStatsProps {
  model: RegionModel
  measure: MeasureSpec
  playbackActive: boolean
  frameMs: number
  onSelect: (name: string) => void
}

function Figure({ value, measure, domain, derived, playbackActive, frameMs }: {
  value: number
  measure: MeasureSpec
  domain: number[]
  derived?: boolean
  playbackActive: boolean
  frameMs: number
}) {
  const animated = useAnimatedScalar(value, playbackActive, frameMs)
  return <span className="num">{formatValue(animated, measure, 'table', { domain, derived })}</span>
}

/**
 * The year at a glance: total (additive measures only), the spread, and who
 * sits at each end. Every figure shares the series precision; the unit is
 * named once in the header.
 */
export default function SnapshotStats({ model, measure, playbackActive, frameMs, onSelect }: SnapshotStatsProps) {
  const unit = measureUnitLabel(measure, 'table')
  const noun = model.level === 'province' ? 'provinces' : 'districts'
  const top = model.rows[0]
  const bottom = model.rows[model.rows.length - 1]
  const coverage = model.count === model.expectedCount
    ? `${model.count} ${noun}`
    : `${model.count} of ${model.expectedCount} ${noun} reported`

  return (
    <section aria-labelledby="snapshot-heading" className="rounded-md border border-[var(--border)]">
      <header className="flex items-baseline justify-between gap-3 border-b border-[var(--border)] px-3 py-2">
        <h3 id="snapshot-heading" className="text-[12.5px] font-semibold text-[var(--ink)]">
          <span className="num">{model.year}</span> <span className="font-normal text-[var(--ink-2)]">· {coverage}</span>
        </h3>
        {unit && <span className="unit">{unit}</span>}
      </header>
      <dl className="divide-y divide-rule/70 text-[12.5px]">
        {model.total !== null ? (
          <div className="flex items-baseline justify-between gap-3 px-3 py-2">
            <dt className="text-[var(--ink-2)]">Total</dt>
            <dd className="text-[16px] font-semibold text-[var(--ink)]">
              <Figure value={model.total} measure={measure} domain={model.domain} playbackActive={playbackActive} frameMs={frameMs} />
            </dd>
          </div>
        ) : (
          <div className="flex items-baseline justify-between gap-3 px-3 py-2">
            <dt className="text-[var(--ink-2)]">
              Mean of {noun}
              <span className="block text-[11px] text-[var(--ink-3)]">Unweighted; not a national rate</span>
            </dt>
            <dd className="text-[16px] font-semibold text-[var(--ink)]">
              <Figure value={model.mean} measure={measure} domain={model.domain} derived playbackActive={playbackActive} frameMs={frameMs} />
            </dd>
          </div>
        )}
        {[
          ['Highest', top],
          ['Lowest', bottom],
        ].map(([label, row]) => {
          const r = row as typeof top
          return (
            <div key={label as string} className="flex items-baseline gap-3 px-3 py-1.5">
              <dt className="w-16 shrink-0 text-[var(--ink-2)]">{label as string}</dt>
              <dd className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onSelect(r.name)}
                  className="min-w-0 truncate text-left font-semibold text-[var(--ink)] underline decoration-[var(--border-2)] underline-offset-[3px] hover:text-[var(--accent)] hover:decoration-[var(--accent)]"
                >
                  {r.name}
                </button>
                <span className="text-[var(--ink)]">
                  <Figure value={r.value} measure={measure} domain={model.domain} playbackActive={playbackActive} frameMs={frameMs} />
                </span>
              </dd>
            </div>
          )
        })}
        <div className="flex items-baseline justify-between gap-3 px-3 py-1.5">
          <dt className="text-[var(--ink-2)]">Median</dt>
          <dd className="text-[var(--ink)]">
            <Figure value={model.median} measure={measure} domain={model.domain} derived playbackActive={playbackActive} frameMs={frameMs} />
          </dd>
        </div>
      </dl>
    </section>
  )
}
