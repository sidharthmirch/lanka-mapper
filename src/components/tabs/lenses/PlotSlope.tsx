'use client'

import { useMemo } from 'react'
import { formatValue, measureUnitLabel, niceTicks } from '@/lib/formatDataValue'
import { dodgeLabels, slopeEndpoints, slopePairs } from '@/lib/plotLens'
import { clip, hoverHandlers, LensCaption, linear, mutedInk, omittedText, pressable, useElementSize, type LensViewProps } from './lensShared'

const LABEL_GAP = 14

/**
 * Slope: every series from the first to the last year of the window (D17).
 * The picked, selected and pinned series carry a hue and a direct label at
 * both ends (D37); the rest are grey context. Additive non-negative measures
 * start at zero; others fit and say so (D40).
 */
export default function PlotSlope(props: LensViewProps) {
  const { seriesData, years, measure, picked, colorOf, selectedKey, compared, hoveredKey, onSelectRegion, isDark, summaryId, title, labelOf } = props
  const [ref, { width, height }] = useElementSize<HTMLDivElement>()
  const ends = useMemo(() => slopeEndpoints(seriesData, years), [seriesData, years])
  const slope = useMemo(() => (ends ? slopePairs(seriesData, ends[0], ends[1]) : null), [seriesData, ends])
  if (!ends || !slope) return null

  const values = slope.rows.flatMap((r) => [r.start, r.end])
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const { ticks, step } = niceTicks(lo, hi, 5, measure.additive && lo >= 0)
  const narrow = width < 520
  const labelChars = narrow ? 11 : 20
  const labelW = narrow ? 92 : 150
  // On narrow screens the left end carries only the value; the name is at the right end.
  const m = { top: 26, bottom: 12, left: narrow ? 44 : labelW, right: labelW }
  const h = Math.max(240, height)
  const x0 = m.left
  const x1 = Math.max(m.left + 60, width - m.right)
  const y = linear(ticks[0], ticks[ticks.length - 1], h - m.bottom, m.top)
  const muted = mutedInk(isDark)
  const emphasised = (n: string) => n === selectedKey || compared.has(n) || n === hoveredKey || colorOf.has(n)
  const colorFor = (n: string) => colorOf.get(n) ?? (n === selectedKey || n === hoveredKey ? 'var(--ink)' : muted)
  // The largest rise and fall are labelled too, so the extremes are never anonymous (D21).
  const byChange = [...slope.rows].sort((a, b) => b.change - a.change)
  const extremes = new Set([byChange[0], byChange[byChange.length - 1]].filter((r) => r && r.change !== 0).map((r) => r.name))
  const labelled = slope.rows.filter((r) => emphasised(r.name) || extremes.has(r.name))
  const fmt = (v: number) => formatValue(v, measure, 'inline', { withUnit: false, domain: values })
  const leftY = dodgeLabels(labelled.map((r) => y(r.start)), LABEL_GAP, m.top, h - m.bottom)
  const rightY = dodgeLabels(labelled.map((r) => y(r.end)), LABEL_GAP, m.top, h - m.bottom)
  const order = [...slope.rows].sort((a, b) => Number(emphasised(a.name)) - Number(emphasised(b.name)))
  const fitted = ticks[0] > 0 || ticks[ticks.length - 1] < 0

  return (
    <>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <span className="unit">{measureUnitLabel(measure, 'axis') || 'value'}{fitted ? ` · axis starts at ${formatValue(ticks[0], measure, 'axis', { step, domain: ticks })}, not zero` : ''}</span>
        <span className="text-s text-ink-3">{ends[0]} → {ends[1]} · change the years with Plot years in the inspector</span>
      </div>
      <div ref={ref} className="min-h-[260px] flex-1" data-testid="plot-canvas" role="figure" aria-label={`Slope chart: ${title}, ${ends[0]} to ${ends[1]}`} aria-describedby={summaryId}>
        {width > 0 && (
          <svg width={width} height={h} className="block overflow-visible">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={x0} x2={x1} y1={y(t)} y2={y(t)} stroke="var(--rule)" strokeDasharray="2 4" />
                <text x={(x0 + x1) / 2} y={y(t) - 3} textAnchor="middle" fontSize={11} fill="var(--ink-3)">{formatValue(t, measure, 'axis', { step, domain: ticks })}</text>
              </g>
            ))}
            {[x0, x1].map((x, i) => (
              <g key={x}>
                <line x1={x} x2={x} y1={m.top - 6} y2={h - m.bottom} stroke="var(--rule-strong)" />
                <text x={x} y={m.top - 12} textAnchor="middle" fontSize={12} fontWeight={700} fill="var(--ink)" className="num">{ends[i]}</text>
              </g>
            ))}
            {order.map((r) => {
              const on = emphasised(r.name)
              const isSelected = r.name === selectedKey
              const faded = Boolean(hoveredKey) && r.name !== hoveredKey && !isSelected
              return (
                <g key={r.name} {...pressable(`Select ${r.name}`, () => onSelectRegion(r.name))} {...hoverHandlers(r.name)}>
                  <line x1={x0} x2={x1} y1={y(r.start)} y2={y(r.end)} stroke="transparent" strokeWidth={12} />
                  <line
                    x1={x0} x2={x1} y1={y(r.start)} y2={y(r.end)}
                    stroke={colorFor(r.name)}
                    strokeWidth={isSelected || r.name === hoveredKey ? 3 : on ? 2 : 1}
                    strokeOpacity={faded ? 0.45 : on ? 1 : 0.7}
                    strokeDasharray={compared.has(r.name) ? '6 3' : undefined}
                  />
                  <circle cx={x0} cy={y(r.start)} r={on ? 3.5 : 2} fill={colorFor(r.name)} />
                  <circle cx={x1} cy={y(r.end)} r={on ? 3.5 : 2} fill={colorFor(r.name)} />
                </g>
              )
            })}
            {labelled.map((r, i) => {
              const weight = r.name === selectedKey ? 700 : 400
              return (
                <g key={`l-${r.name}`} fontSize={12} fontWeight={weight} fill={emphasised(r.name) ? 'var(--ink)' : 'var(--ink-2)'} className="num">
                  <text x={x0 - 8} y={leftY[i] + 4} textAnchor="end">{narrow ? fmt(r.start) : `${clip(labelOf(r.name), labelChars)} ${fmt(r.start)}`}</text>
                  <text x={x1 + 8} y={rightY[i] + 4}>{fmt(r.end)} {clip(labelOf(r.name), labelChars)}</text>
                </g>
              )
            })}
          </svg>
        )}
      </div>
      <LensCaption>
        {slope.rows.length} series with a value in both years · coloured: {picked.length ? picked.join(', ') : 'none picked'} (pick in the inspector)
        {slope.omitted.count > 0 ? ` · not in both years: ${omittedText(slope.omitted.names)}` : ''}
      </LensCaption>
    </>
  )
}
