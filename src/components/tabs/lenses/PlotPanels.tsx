'use client'

import { useMemo, useState } from 'react'

import { formatValue, measureUnitLabel } from '@/lib/formatDataValue'
import { lineSegments } from '@/lib/lineGaps'
import { smallMultiplePanels, type PanelScale } from '@/lib/plotLens'
import { onRadioGroupKeyDown } from '@/lib/radioGroupKeys'
import { hoverHandlers, LensCaption, linear, mutedInk, omittedText, type LensViewProps } from './lensShared'

const W = 160
const H = 56

/**
 * Panels: one small line per series, largest first. Shared scale compares
 * size; own scale compares shape; the switch says which (D43). Lines break at
 * missing years (D17); the shared year is a thin reference line. The
 * selected panel's name sits on the plate.
 */
export default function PlotPanels(props: LensViewProps) {
  const { seriesData, years, measure, profile, colorOf, selectedKey, compared, hoveredKey, currentYear, onSelectRegion, isDark, summaryId, title, labelOf } = props
  const [scale, setScale] = useState<PanelScale>('shared')
  const layout = useMemo(() => smallMultiplePanels(seriesData, profile.seriesNames, years, scale), [seriesData, profile.seriesNames, years, scale])
  const x = linear(years[0], years[years.length - 1] ?? years[0] + 1, 4, W - 4)
  const muted = mutedInk(isDark)
  const shared = layout.panels[0]?.domain
  const allValues = layout.panels.flatMap((p) => p.points.flatMap((pt) => (pt.value === null ? [] : [pt.value])))
  const fmt = (v: number) => formatValue(v, measure, 'inline', { withUnit: false, domain: allValues })
  const zeroBased = measure.additive && (shared ? shared[0] >= 0 : true)

  return (
    <>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="unit">
          {measureUnitLabel(measure, 'axis') || 'value'}
          {scale === 'shared' && shared ? ` · every panel ${fmt(zeroBased ? Math.min(0, shared[0]) : shared[0])}–${fmt(shared[1])}` : ' · each panel on its own scale: compare shapes, not sizes'}
        </span>
        <div role="radiogroup" aria-label="Panel scale" onKeyDown={onRadioGroupKeyDown} className="flex gap-1">
          {(['shared', 'independent'] as const).map((s) => (
            <button
              type="button"
              key={s}
              role="radio"
              aria-checked={scale === s}
              onClick={() => setScale(s)}
              data-touch-target
              className={`min-h-[28px] rounded border px-2 text-s focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus ${scale === s ? 'option-on' : 'border-transparent bg-fill font-semibold text-ink-2 hover:bg-rule hover:text-ink active:bg-rule-strong'}`}
            >
              {s === 'shared' ? 'Shared scale' : 'Own scale'}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 sm:min-h-0 sm:overflow-y-auto" data-testid="plot-canvas" role="figure" aria-label={`Small multiples, ${scale} scale: ${title}`} aria-describedby={summaryId}>
        <ul className="grid gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))]">
          {layout.panels.map((p) => {
            const isSelected = p.name === selectedKey
            const isHovered = p.name === hoveredKey
            const isCompared = compared.has(p.name)
            const d = p.domain ?? [0, 1]
            const d0 = scale === 'shared' && zeroBased ? Math.min(0, d[0]) : d[0]
            const y = linear(d0, d[1] === d0 ? d0 + 1 : d[1], H - 4, 4)
            const values = Object.fromEntries(p.points.flatMap((pt) => (pt.value === null ? [] : [[pt.year, pt.value]])))
            const { segments, isolated } = lineSegments(years, values)
            const latest = [...p.points].reverse().find((pt) => pt.value !== null)
            const stroke = colorOf.get(p.name) ?? (isSelected ? 'var(--ink)' : 'var(--ink-2)')
            return (
              <li key={p.name}>
                <button
                  type="button"
                  onClick={() => onSelectRegion(p.name)}
                  {...hoverHandlers(p.name)}
                  aria-pressed={isSelected}
                  className={`block w-full rounded border p-1.5 text-left ${isHovered ? 'border-ink bg-fill' : isCompared ? 'border-dashed border-ink' : 'border-rule hover:border-ink'}`}
                >
                  <span className="flex items-baseline justify-between gap-1.5">
                    <span className={`truncate text-s ${isSelected ? 'rounded bg-plate px-1 font-bold text-plate-ink' : 'font-semibold text-ink'}`} title={p.name}>{labelOf(p.name)}</span>
                    {latest && <span className="num shrink-0 text-s text-ink-2">{fmt(latest.value as number)}</span>}
                  </span>
                  <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-1 block h-14 w-full" aria-hidden>
                    {currentYear >= years[0] && currentYear <= years[years.length - 1] && (
                      <line x1={x(currentYear)} x2={x(currentYear)} y1={0} y2={H} stroke={muted} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
                    )}
                    {scale === 'shared' && zeroBased && <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="var(--rule-strong)" vectorEffect="non-scaling-stroke" />}
                    {segments.map((seg) => (
                      <polyline key={seg[0]} points={seg.map((yr) => `${x(yr)},${y(values[yr])}`).join(' ')} fill="none" stroke={stroke} strokeWidth={isSelected || isHovered ? 2.5 : 1.5} vectorEffect="non-scaling-stroke" />
                    ))}
                    {isolated.map((yr) => <circle key={yr} cx={x(yr)} cy={y(values[yr])} r={1.8} fill={stroke} />)}
                  </svg>
                  {scale === 'independent' && p.domain && (
                    <span className="num block text-s text-ink-3">{fmt(p.domain[0])}–{fmt(p.domain[1])}</span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
      <LensCaption>
        {layout.panels.length} panels, {years[0]}–{years[years.length - 1]}, largest first; dashed line = {currentYear}
        {layout.omitted.count > 0 ? ` · not drawn (${layout.omitted.count}): ${omittedText(layout.omitted.names)}` : ''}
      </LensCaption>
    </>
  )
}
