'use client'

import { useMemo } from 'react'
import { formatValue, measureUnitLabel, niceTicks } from '@/lib/formatDataValue'
import { dodgeLabels, stripColumns } from '@/lib/plotLens'
import { extent } from 'd3-array'
import { line } from 'd3-shape'
import { slotScale, tickScale, useElementSize, ValueGrid } from '@/components/charts/chartKit'
import { clip, hoverHandlers, LensCaption, mutedInk, pressable, type LensViewProps } from './lensShared'

/** Stable horizontal offset for a dot, so the same region sits in the same place every year. */
function jitter(name: string): number {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0
  return ((h >>> 0) % 1000) / 1000 - 0.5
}

/**
 * Spread: every region as a dot in each year, with the median as a tick and
 * n under the column (D84). The selected region is the plate-yellow dot, and
 * it and the picked regions are joined across years and labelled at the last
 * column (D37); everything else stays grey. Clicking a column moves the year.
 */
export default function PlotStrip(props: LensViewProps) {
  const { seriesData, years, measure, colorOf, selectedKey, compared, hoveredKey, currentYear, onSelectRegion, onYearChange, isDark, summaryId, title, labelOf } = props
  const [ref, { width, height }] = useElementSize<HTMLDivElement>()
  const columns = useMemo(() => stripColumns(seriesData, years), [seriesData, years])
  const values = columns.flatMap((c) => c.points.map((p) => p.value))
  if (values.length === 0) return null
  const [lo = 0, hi = 0] = extent(values)
  const { ticks, step } = niceTicks(lo, hi, 5, measure.additive && lo >= 0)
  const narrow = width < 520
  const m = { top: 12, bottom: 40, left: 56, right: narrow ? 84 : 140 }
  const h = Math.max(260, height)
  const plotW = Math.max(60, width - m.left - m.right)
  const column = slotScale(columns.map((_, i) => i), m.left, m.left + plotW)
  const band = column.bandwidth()
  const cx = (i: number) => (column(i) ?? m.left) + band / 2
  const y = tickScale(ticks, h - m.bottom, m.top)
  const muted = mutedInk(isDark)
  const fmtAxis = (v: number) => formatValue(v, measure, 'axis', { step, domain: ticks })
  const traced = Array.from(new Set([...Array.from(colorOf.keys()), ...(selectedKey ? [selectedKey] : []), ...Array.from(compared)]))
  const lastCol = columns.length - 1
  const labelled = traced.filter((n) => Number.isFinite(seriesData[n]?.[columns[lastCol].year]))
  const labelY = dodgeLabels(labelled.map((n) => y(seriesData[n][columns[lastCol].year])), 14, m.top, h - m.bottom)
  const spread = Math.min(band * 0.55, 46)
  const dotX = (i: number, name: string) => cx(i) + jitter(name) * spread
  const fitted = ticks[0] > 0 || ticks[ticks.length - 1] < 0

  return (
    <>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <span className="unit">{measureUnitLabel(measure, 'axis') || 'value'}{fitted ? ` · axis starts at ${fmtAxis(ticks[0])}, not zero` : ''}</span>
        <span className="text-s text-ink-3">one dot per region · tick = median · click a column to move the year</span>
      </div>
      <div ref={ref} className="min-h-[280px] flex-1" data-testid="plot-canvas" role="figure" aria-label={`Dot strip by year: ${title}`} aria-describedby={summaryId}>
        {width > 0 && (
          <svg width={width} height={h} className="block overflow-visible">
            <ValueGrid ticks={ticks} y={y} x0={m.left} x1={m.left + plotW} format={fmtAxis} />
            {columns.map((c, i) => (
              <g key={c.year}>
                <rect
                  x={cx(i) - band / 2} y={m.top} width={band} height={h - m.top - m.bottom}
                  fill={c.year === currentYear ? 'var(--fill)' : 'transparent'}
                  {...pressable(`Show ${c.year}`, () => onYearChange(c.year))}
                />
                <text x={cx(i)} y={h - m.bottom + 16} textAnchor="middle" fontSize={12} fontWeight={c.year === currentYear ? 700 : 400} fill="var(--ink)" className="num">{c.year}</text>
                <text x={cx(i)} y={h - m.bottom + 31} textAnchor="middle" fontSize={11} fill="var(--ink-3)" className="num">n {c.n}</text>
              </g>
            ))}
            {traced.map((name) => {
              // Joined across the years it has, skipping a missing year: columns are data years, not time.
              const pts = columns.flatMap((c, i) => (Number.isFinite(seriesData[name]?.[c.year]) ? [[dotX(i, name), y(seriesData[name][c.year])] as [number, number]] : []))
              return pts.length > 1
                ? <path key={`t-${name}`} d={line()(pts) ?? ''} fill="none" stroke={colorOf.get(name) ?? 'var(--ink)'} strokeWidth={name === selectedKey ? 2 : 1.25} strokeDasharray={compared.has(name) ? '5 3' : undefined} pointerEvents="none" />
                : null
            })}
            {columns.map((c, i) => (
              <g key={`d-${c.year}`}>
                {c.points.map((p) => {
                  const isSelected = p.name === selectedKey
                  const isHovered = p.name === hoveredKey
                  const hue = colorOf.get(p.name)
                  const r = isSelected ? 5.5 : hue || isHovered ? 4.5 : 3.5
                  return (
                    // Every region sits in every column; only the last column takes Tab, so a region is one stop, not one per year.
                    <g
                      key={p.name}
                      {...(i === lastCol
                        ? pressable(`Select ${p.name}`, () => onSelectRegion(p.name))
                        : { onClick: () => onSelectRegion(p.name), style: { cursor: 'pointer' } })}
                      {...hoverHandlers(p.name)}
                    >
                      <circle cx={dotX(i, p.name)} cy={y(p.value)} r={9} fill="transparent" />
                      <circle
                        cx={dotX(i, p.name)} cy={y(p.value)} r={r}
                        fill={isSelected ? 'var(--plate)' : hue ?? muted}
                        fillOpacity={hue || isSelected || isHovered ? 1 : 0.75}
                        stroke={isSelected || isHovered ? 'var(--ink)' : 'none'}
                        strokeWidth={1.5}
                      >
                        <title>{`${p.name}, ${c.year}: ${formatValue(p.value, measure, 'tooltip', { domain: values })}`}</title>
                      </circle>
                    </g>
                  )
                })}
                {c.median !== null && (
                  <line x1={cx(i) - spread / 2 - 8} x2={cx(i) + spread / 2 + 8} y1={y(c.median)} y2={y(c.median)} stroke="var(--ink)" strokeWidth={2} pointerEvents="none" />
                )}
              </g>
            ))}
            {labelled.map((name, i) => (
              <text key={`l-${name}`} x={m.left + plotW + 6} y={labelY[i] + 4} fontSize={12} fontWeight={name === selectedKey ? 700 : 400} fill="var(--ink)" className="num">
                {clip(labelOf(name), narrow ? 10 : 18)} {formatValue(seriesData[name][columns[lastCol].year], measure, 'inline', { withUnit: false, domain: values })}
              </text>
            ))}
          </svg>
        )}
      </div>
      <LensCaption>
        Joined and labelled: the selected, pinned and picked regions. Columns are data years in order, not to time scale.
      </LensCaption>
    </>
  )
}
