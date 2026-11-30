'use client'

import { useId, useMemo } from 'react'
import { formatShare, formatValue, measureUnitLabel } from '@/lib/formatDataValue'
import { extent } from 'd3-array'
import { scaleLinear } from 'd3-scale'
import { rankedAt, rankedMark } from '@/lib/plotLens'
import { hoverHandlers, LensCaption, lensYear, omittedText, YearSelect, type LensViewProps } from './lensShared'

/**
 * Ranked: every series at one year, largest first, on a common zero baseline
 * (D5, D11, D15, D39). Index points have no true zero, so they get dots. The
 * selected region sits on the plate; pinned regions are outlined dashed.
 */
export default function PlotRanked({ seriesData, years, measure, profile, selectedKey, compared, hoveredKey, currentYear, onSelectRegion, onYearChange, summaryId, title }: LensViewProps) {
  const selectId = useId()
  const year = lensYear(years, currentYear)
  const ranked = useMemo(() => (year === undefined ? null : rankedAt(seriesData, year)), [seriesData, year])
  if (!ranked || year === undefined) return null
  const mark = rankedMark(measure)
  const domain = ranked.rows.map((r) => r.value)
  // Positions as percentages of the track, from a zero that is always in the domain.
  const [lo = 0, hi = 0] = extent([0, ...domain])
  const pct = scaleLinear().domain([lo, hi === lo ? lo + 1 : hi]).range([0, 100])
  const zeroPct = pct(0)
  // A share of the whole only for additive parts of one whole, every part recorded (AGENTS.md: no totals otherwise).
  const partValues = profile.parts.map((n) => seriesData[n]?.[year])
  const total = measure.additive && profile.partsOfWhole && partValues.every((v) => typeof v === 'number' && Number.isFinite(v))
    ? (partValues as number[]).reduce((s, v) => s + v, 0)
    : null
  const isPart = new Set(profile.parts)
  const unit = measureUnitLabel(measure, 'axis')

  return (
    <>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <span className="unit">{unit || 'value'}{mark === 'bar' ? ' · bars start at zero' : ' · dots: index points have no zero'}</span>
        <YearSelect id={selectId} years={years} year={year} onChange={onYearChange} />
      </div>
      <div
        className="flex-1 sm:min-h-0 sm:overflow-y-auto"
        data-testid="plot-canvas"
        role="figure"
        aria-label={`Ranked ${mark === 'bar' ? 'bars' : 'dots'}: ${title}, ${year}`}
        aria-describedby={summaryId}
      >
        <ol className="space-y-px">
          {ranked.rows.map((r) => {
            const isSelected = r.name === selectedKey
            const isCompared = compared.has(r.name)
            const isHovered = r.name === hoveredKey
            const pos = pct(r.value)
            const left = Math.min(pos, zeroPct)
            const width = Math.abs(pos - zeroPct)
            return (
              <li key={r.name}>
                <button
                  type="button"
                  onClick={() => onSelectRegion(r.name)}
                  {...hoverHandlers(r.name)}
                  aria-pressed={isSelected}
                  data-hovered={isHovered || undefined}
                  className={`grid min-h-[26px] w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 py-0.5 sm:py-0 rounded px-1 text-left text-s sm:grid-cols-[2rem_minmax(6rem,14rem)_1fr_auto] ${
                    isHovered ? 'bg-fill outline outline-1 outline-ink' : isCompared ? 'outline-dashed outline-1 outline-ink' : 'hover:bg-fill'
                  }`}
                >
                  <span className={`plate num row-start-1 ${isSelected ? 'plate-current' : 'plate-ink'}`}>{r.rank}</span>
                  <span className={`row-start-1 truncate ${isSelected ? 'font-bold text-ink' : 'text-ink-2'}`} title={r.name}>{r.name}</span>
                  <span aria-hidden className="relative col-span-2 col-start-2 row-start-2 block h-3 sm:col-span-1 sm:col-start-3 sm:row-start-1">
                    {lo < 0 && <span className="absolute inset-y-[-3px] w-px bg-ink-3" style={{ left: `${zeroPct}%` }} />}
                    {mark === 'bar' ? (
                      <span
                        className={`absolute inset-y-0 rounded-[1px] ${isSelected ? 'border border-plate-edge bg-plate' : 'bg-rule-strong'}`}
                        style={{ left: `${left}%`, width: width > 0 ? `max(${width}%, 1px)` : 0 }}
                      />
                    ) : (
                      <span
                        className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${isSelected ? 'border border-plate-edge bg-plate' : 'bg-ink-2'}`}
                        style={{ left: `${pos}%` }}
                      />
                    )}
                  </span>
                  <span className={`num col-start-3 row-start-1 text-right sm:col-start-4 ${isSelected ? 'font-bold text-ink' : 'text-ink-2'}`}>
                    {formatValue(r.value, measure, 'inline', { withUnit: false, domain })}
                    {total && isPart.has(r.name) ? <span className="unit"> · {formatShare(r.value / total)}</span> : null}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      </div>
      <LensCaption>
        {ranked.rows.length} of {ranked.total} with a value in {year}
        {total ? ' · after each value, its share of the total' : ''}
        {ranked.omitted.count > 0 ? ` · not drawn: ${omittedText(ranked.omitted.names)}` : ''}
        {ranked.missing.length > 0 ? ` · no value in ${year}: ${omittedText(ranked.missing)}` : ''}
      </LensCaption>
    </>
  )
}
