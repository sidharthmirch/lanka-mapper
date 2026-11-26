'use client'

import { useMemo } from 'react'
import { formatValue, niceTicks } from '@/lib/formatDataValue'
import { lineSegments, needsObservationMarkers } from '@/lib/lineGaps'
import { dodgeLabels, INDEXED_MEASURE, indexToBase } from '@/lib/plotLens'
import { useAppStore } from '@/store'
import ChangeBaseSelect from '@/components/ui/ChangeBaseSelect'
import { clip, hoverHandlers, LensCaption, linear, mutedInk, omittedText, pressable, useElementSize, type LensViewProps } from './lensShared'

/**
 * Indexed: each picked series as 100 at a common base year, so growth compares
 * across series of very different size without a second axis (D41). The
 * reference line at 100 is the base; lines break at missing years (D17) and
 * end in a direct label (D37).
 */
export default function PlotIndexed(props: LensViewProps) {
  const { seriesData, years, picked, colorOf, selectedKey, compared, hoveredKey, currentYear, onSelectRegion, onYearChange, isDark, summaryId, title, labelOf } = props
  const [ref, { width, height }] = useElementSize<HTMLDivElement>()
  const changeBase = useAppStore((s) => s.changeBase)
  const indexed = useMemo(() => indexToBase(seriesData, picked, years, changeBase), [seriesData, picked, years, changeBase])
  if (!indexed) {
    return <p className="flex-1 text-m text-ink-2">Pick at least two series in the inspector that share a year with positive values.</p>
  }
  const names = Object.keys(indexed.values)
  const all = names.flatMap((n) => Object.values(indexed.values[n]))
  const { ticks, step } = niceTicks(Math.min(100, ...all), Math.max(100, ...all), 5)
  const narrow = width < 520
  const m = { top: 14, bottom: 26, left: 52, right: narrow ? 92 : 160 }
  const h = Math.max(260, height)
  const x = linear(years[0], years[years.length - 1] === years[0] ? years[0] + 1 : years[years.length - 1], m.left, Math.max(m.left + 60, width - m.right))
  const y = linear(ticks[0], ticks[ticks.length - 1], h - m.bottom, m.top)
  const muted = mutedInk(isDark)
  const fmt = (v: number) => formatValue(v, INDEXED_MEASURE, 'table', { domain: all })
  const fmtAxis = (v: number) => formatValue(v, INDEXED_MEASURE, 'table', { step, domain: ticks })
  const markAll = needsObservationMarkers(years)
  const ends = names.map((n) => {
    const yrs = years.filter((yr) => Number.isFinite(indexed.values[n][yr]))
    const yr = yrs[yrs.length - 1]
    return { name: n, year: yr, value: indexed.values[n][yr] }
  })
  const labelY = dodgeLabels(ends.map((e) => y(e.value)), 14, m.top, h - m.bottom)
  const xTicks = years.filter((yr, i) => i === 0 || i === years.length - 1 || i % Math.ceil(years.length / 6) === 0)

  return (
    <>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <span className="unit">index, {indexed.baseYear} = 100 for each series</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-s text-ink-3">compares growth, not size · 200 = doubled since {indexed.baseYear}</span>
          <ChangeBaseSelect label="Base year" />
        </span>
      </div>
      <div ref={ref} className="min-h-[280px] flex-1" data-testid="plot-canvas" role="figure" aria-label={`Indexed lines, ${indexed.baseYear} = 100: ${title}`} aria-describedby={summaryId}>
        {width > 0 && (
          <svg width={width} height={h} className="block overflow-visible">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={x(years[0])} x2={x(years[years.length - 1])} y1={y(t)} y2={y(t)} stroke="var(--rule)" strokeDasharray="2 4" />
                <text x={m.left - 6} y={y(t) + 4} textAnchor="end" fontSize={12} fill="var(--ink-2)" className="num">{fmtAxis(t)}</text>
              </g>
            ))}
            <line x1={x(years[0])} x2={x(years[years.length - 1])} y1={y(100)} y2={y(100)} stroke="var(--ink-2)" strokeWidth={1.5} />
            {years.includes(currentYear) && <line x1={x(currentYear)} x2={x(currentYear)} y1={m.top} y2={h - m.bottom} stroke={muted} strokeDasharray="4 3" />}
            {xTicks.map((yr) => (
              <text key={yr} x={x(yr)} y={h - m.bottom + 16} textAnchor="middle" fontSize={12} fill="var(--ink-2)" className="num" {...pressable(`Show ${yr}`, () => onYearChange(yr))}>{yr}</text>
            ))}
            {names.map((n) => {
              const { segments, isolated } = lineSegments(years, indexed.values[n])
              const color = colorOf.get(n) ?? 'var(--ink)'
              const isSelected = n === selectedKey
              const isHovered = n === hoveredKey
              const faded = Boolean(hoveredKey) && !isHovered && !isSelected
              const marks = markAll ? years.filter((yr) => Number.isFinite(indexed.values[n][yr])) : isolated
              return (
                <g key={n} {...pressable(`Select ${n}`, () => onSelectRegion(n))} {...hoverHandlers(n)} opacity={faded ? 0.5 : 1}>
                  {segments.map((seg) => (
                    <g key={seg[0]}>
                      <polyline points={seg.map((yr) => `${x(yr)},${y(indexed.values[n][yr])}`).join(' ')} fill="none" stroke="transparent" strokeWidth={12} />
                      <polyline points={seg.map((yr) => `${x(yr)},${y(indexed.values[n][yr])}`).join(' ')} fill="none" stroke={color} strokeWidth={isSelected || isHovered ? 3 : 2} strokeDasharray={compared.has(n) ? '6 3' : undefined} />
                    </g>
                  ))}
                  {marks.map((yr) => <circle key={yr} cx={x(yr)} cy={y(indexed.values[n][yr])} r={2.5} fill={color} />)}
                </g>
              )
            })}
            {ends.map((e, i) => (
              <text key={`l-${e.name}`} x={x(years[years.length - 1]) + 8} y={labelY[i] + 4} fontSize={12} fontWeight={e.name === selectedKey ? 700 : 400} fill="var(--ink)" className="num">
                {clip(labelOf(e.name), narrow ? 9 : 17)} {fmt(e.value)}
              </text>
            ))}
          </svg>
        )}
      </div>
      <LensCaption>
        {indexed.baseYear === changeBase
          ? `Base year ${indexed.baseYear}, as chosen.`
          : `Base year ${indexed.baseYear}: the first year every drawn series has a positive value.`}
        {indexed.omitted.count > 0
          ? ` Not drawn, no positive value in ${indexed.baseYear === changeBase ? indexed.baseYear : 'a shared year'}: ${omittedText(indexed.omitted.names)}.`
          : ''}
      </LensCaption>
    </>
  )
}
