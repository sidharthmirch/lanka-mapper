'use client'

import { useMemo, useState } from 'react'
import { formatShare, formatValue, measureUnitLabel, niceTicks } from '@/lib/formatDataValue'
import { seriesPalette } from '@/lib/seriesPalette'
import { dodgeLabels, LINE_CAP, OTHER_BAND, stackLayout } from '@/lib/plotLens'
import { orderSeriesByMagnitude } from '@/lib/seriesOrder'
import { max } from 'd3-array'
import { bandPath, slotScale, tickScale, useElementSize, ValueGrid, yearScale } from '@/components/charts/chartKit'
import { clip, hoverHandlers, LensCaption, mutedInk, pressable, type LensViewProps } from './lensShared'

/** Annual and evenly spaced: an area reads honestly; otherwise bars, so nothing is drawn between observations (D17). */
function drawAsBars(years: readonly number[]): boolean {
  if (years.length <= 8) return true
  for (let i = 2; i < years.length; i++) if (years[i] - years[i - 1] !== years[1] - years[0]) return true
  return false
}

/**
 * Stacked / Shares. Only for additive parts of a verified whole (plotLens.ts
 * decides; AGENTS.md: non-additive measures never stack). Up to five picked
 * parts sit at the bottom in hue, the first on the aligned baseline (D34);
 * every other part is one grey band, so the top edge is still the whole (D4).
 * Years with a part missing are left out, never stacked short (D82). Bands are
 * labelled directly at the right (D37). Shares say the total is hidden (D19).
 */
export default function PlotStack(props: LensViewProps & { mode: 'absolute' | 'share' }) {
  const { seriesData, years, measure, profile, picked, colorOf, selectedKey, hoveredKey, currentYear, onSelectRegion, onYearChange, isDark, summaryId, title, mode, labelOf } = props
  const [ref, { width, height }] = useElementSize<HTMLDivElement>()
  const [readYear, setReadYear] = useState<number | null>(null)
  const front = useMemo(() => {
    const inParts = picked.filter((n) => profile.parts.includes(n))
    return inParts.length ? inParts : orderSeriesByMagnitude(seriesData as Record<string, Record<number, number>>, profile.parts).slice(0, LINE_CAP)
  }, [picked, profile.parts, seriesData])
  const stack = useMemo(() => stackLayout(seriesData, years, profile.parts, front, mode), [seriesData, years, profile.parts, front, mode])
  const palette = seriesPalette(isDark)
  const muted = mutedInk(isDark)
  const hue = (key: string, i: number) => (key === OTHER_BAND ? muted : colorOf.get(key) ?? palette[i % palette.length])
  const bars = drawAsBars(stack.years)
  if (stack.years.length === 0) return null

  const totals = stack.years.map((y) => stack.totals[y])
  const { ticks, step } = mode === 'share' ? { ticks: [0, 0.25, 0.5, 0.75, 1], step: 0.25 } : niceTicks(0, max(totals) ?? 0, 5, true)
  const fmtAxis = (v: number) => (mode === 'share' ? formatShare(v, 0) : formatValue(v, measure, 'axis', { step, domain: ticks }))
  const fmtValue = (v: number) => (mode === 'share' ? formatShare(v) : formatValue(v, measure, 'inline', { withUnit: false, domain: totals }))
  const narrow = width < 520
  // On a phone the labels move under the chart (top band first) so the bars keep their width.
  const below = width > 0 && width < 400
  const m = { top: 14, bottom: 26, left: 56, right: below ? 8 : narrow ? 96 : 170 }
  const bandName = (key: string, members: number) => (key === OTHER_BAND ? `Other (${members})` : labelOf(key))
  const valueAt = (b: (typeof stack.bands)[number]) => (b.points.find((pt) => pt.year === shownYear) ?? b.points[b.points.length - 1]).value
  const h = Math.max(260, height)
  const plotW = Math.max(60, width - m.left - m.right)
  const y = tickScale(ticks, h - m.bottom, m.top)
  // Bars: one slot per stacked year, the bar 72% of it. Areas: calendar years to scale.
  const slot = slotScale(stack.years, m.left, m.left + plotW, 0.28)
  const bandW = slot.step()
  const barW = slot.bandwidth()
  const timeX = yearScale(stack.years, m.left, m.left + plotW)
  const xOf = bars ? (yr: number) => (slot(yr) ?? m.left) + barW / 2 : (yr: number) => timeX(yr)
  const last = stack.years[stack.years.length - 1]
  const labelY = dodgeLabels(stack.bands.map((b) => {
    const p = b.points[b.points.length - 1]
    return y((p.y0 + p.y1) / 2)
  }), 14, m.top, h - m.bottom)
  const shownYear = readYear ?? (stack.years.includes(currentYear) ? currentYear : last)

  return (
    <>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <span className="unit">
          {mode === 'share' ? 'share of the whole each year · the total itself is hidden' : `${measureUnitLabel(measure, 'axis') || 'value'} · stacked from zero; the top edge is the total`}
        </span>
        <span className="text-s text-ink-2" aria-live="polite">
          <span className="num font-semibold text-ink">{shownYear}</span>
          {mode === 'absolute' ? <> · total <span className="num">{formatValue(stack.totals[shownYear], measure, 'inline', { domain: totals })}</span></> : null}
        </span>
      </div>
      <div ref={ref} className="min-h-[280px] flex-1" data-testid="plot-canvas" role="figure" aria-label={`${mode === 'share' ? '100% stacked' : 'Stacked'} ${bars ? 'bars' : 'area'}: ${title}`} aria-describedby={summaryId}>
        {width > 0 && (
          <svg width={width} height={h} className="block overflow-visible" onMouseLeave={() => setReadYear(null)}>
            <ValueGrid ticks={ticks} y={y} x0={m.left} x1={m.left + plotW} format={fmtAxis} solidZero />
            {stack.bands.map((b, i) => {
              const color = hue(b.key, i)
              const single = b.key !== OTHER_BAND
              const isHovered = single && b.key === hoveredKey
              const isSelected = single && b.key === selectedKey
              const events = single ? { onClick: () => onSelectRegion(b.key), ...hoverHandlers(b.key), style: { cursor: 'pointer' } } : {}
              return (
                <g key={b.key} {...events} opacity={hoveredKey && single && !isHovered && !isSelected ? 0.75 : 1}>
                  {bars
                    ? b.points.map((p) => (
                      <rect key={p.year} x={slot(p.year)} width={barW} y={y(p.y1)} height={Math.max(0, y(p.y0) - y(p.y1))} fill={color} stroke="var(--surface)" strokeWidth={1} onMouseEnter={() => setReadYear(p.year)} />
                    ))
                    : (() => {
                      // A skipped year breaks the area: nothing is drawn between complete years across a gap (D82).
                      const at = new Map(b.points.map((p) => [p.year, p]))
                      const d = bandPath(years, (yr) => at.has(yr), xOf, (yr) => y(at.get(yr)!.y0), (yr) => y(at.get(yr)!.y1))
                      return <path d={d} fill={color} stroke="var(--surface)" strokeWidth={1} />
                    })()}
                  {(isSelected || isHovered) && bars && b.points.map((p) => (
                    <rect key={`o-${p.year}`} x={slot(p.year)} width={barW} y={y(p.y1)} height={Math.max(0, y(p.y0) - y(p.y1))} fill="none" stroke="var(--ink)" strokeWidth={2} pointerEvents="none" />
                  ))}
                </g>
              )
            })}
            {stack.years.includes(currentYear) && (
              <line x1={xOf(currentYear)} x2={xOf(currentYear)} y1={m.top} y2={h - m.bottom} stroke="var(--ink)" strokeDasharray="4 3" pointerEvents="none" />
            )}
            {stack.years.map((yr) => (
              <rect key={`hit-${yr}`} x={xOf(yr) - (bars ? bandW : plotW / Math.max(1, stack.years.length - 1)) / 2} y={m.top} width={bars ? bandW : plotW / Math.max(1, stack.years.length - 1)} height={h - m.top - m.bottom} fill="transparent" onMouseEnter={() => setReadYear(yr)}
                onClick={(e) => {
                  onYearChange(yr)
                  // These rects sit over the area bands, so the band under the pointer is selected here.
                  const top = e.currentTarget.ownerSVGElement?.getBoundingClientRect().top ?? 0
                  const py = e.clientY - top
                  const band = stack.bands.find((b) => b.key !== OTHER_BAND && b.points.some((p) => p.year === yr && py >= y(p.y1) && py <= y(p.y0)))
                  if (band) onSelectRegion(band.key)
                }}
                style={{ cursor: 'pointer' }}
                pointerEvents={bars ? 'none' : 'all'}
              />
            ))}
            {stack.years.filter((yr, i) => i === 0 || i === stack.years.length - 1 || i % Math.max(1, bars ? Math.ceil(36 / bandW) : Math.ceil(stack.years.length / 6)) === 0).map((yr) => (
              <text key={`x-${yr}`} x={xOf(yr)} y={h - m.bottom + 16} textAnchor="middle" fontSize={12} fontWeight={yr === currentYear ? 700 : 400} fill="var(--ink-2)" className="num" {...pressable(`Show ${yr}`, () => onYearChange(yr))}>{yr}</text>
            ))}
            {!below && stack.bands.map((b, i) => {
              const name = bandName(b.key, b.members.length)
              return (
                <g key={`l-${b.key}`} fontSize={12} className="num">
                  <rect x={m.left + plotW + 6} y={labelY[i] - 5} width={10} height={10} fill={hue(b.key, i)} />
                  <text x={m.left + plotW + 20} y={labelY[i] + 4} fill="var(--ink)" fontWeight={b.key === selectedKey ? 700 : 400}>
                    {clip(name, narrow ? 9 : 16)} {fmtValue(valueAt(b))}
                  </text>
                </g>
              )
            })}
          </svg>
        )}
      </div>
      {below && (
        <ul className="mt-1.5 space-y-0.5" aria-label={`Parts, ${shownYear}`}>
          {[...stack.bands].reverse().map((b) => (
            <li key={b.key} className="flex items-center gap-1.5 text-s text-ink">
              <span aria-hidden className="h-2.5 w-2.5 shrink-0" style={{ background: hue(b.key, stack.bands.indexOf(b)) }} />
              <span className={`min-w-0 flex-1 truncate ${b.key === selectedKey ? 'font-bold' : ''}`}>{bandName(b.key, b.members.length)}</span>
              <span className="num text-ink-2">{fmtValue(valueAt(b))}</span>
            </li>
          ))}
        </ul>
      )}
      <LensCaption>
        Coloured: {front.map(labelOf).join(', ')}; grey: the other {Math.max(0, profile.parts.length - front.length)} parts. Labels give {shownYear}.
        {profile.totalSeries ? ` "${profile.totalSeries}" is the published total and is not stacked.` : ''}
        {stack.skipped.length ? ` Left out, a part has no value: ${stack.skipped.join(', ')}.` : ''}
      </LensCaption>
    </>
  )
}
