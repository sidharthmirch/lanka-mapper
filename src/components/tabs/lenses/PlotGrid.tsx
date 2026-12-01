'use client'

import { useId, useMemo, useState } from 'react'

import { formatValue, measureUnitLabel } from '@/lib/formatDataValue'
import { classColors, noDataSwatchCss } from '@/lib/mapPalette'
import { classIndexFor, classifySeries, classLabels } from '@/lib/classify'
import { getGradientScheme } from '@/lib/uiThemePresets'
import { seriesYearMatrix, type MatrixOrder } from '@/lib/plotLens'
import { useAppStore } from '@/store'
import { hoverEnter, hoverLeave } from '@/store/hover'
import { onRadioGroupKeyDown } from '@/lib/radioGroupKeys'
import { slotScale, useElementSize } from '@/components/charts/chartKit'
import { clip, LensCaption, NoDataPattern, omittedText, type LensViewProps } from './lensShared'

const MAX_ROWS = 40
const ROW_H = 20

/**
 * Grid: every series × year as one cell, coloured by the map's sequential
 * scheme in classes pooled over the window (R5.1), so a colour means the same
 * value in every year. No-data cells carry the map's hatch, never a palette
 * colour (R7.1, D82). Rows are ordered by value (D11), by name, or for months
 * by the calendar. Hover a cell to read it; click to select the row and move
 * the year there.
 */
export default function PlotGrid(props: LensViewProps) {
  const { seriesData, years, measure, profile, selectedKey, compared, hoveredKey, currentYear, onSelectRegion, onYearChange, isDark, summaryId, title, labelOf } = props
  const gradientPresetId = useAppStore((s) => s.gradientPresetId)
  const patternId = useId().replace(/:/g, '')
  const [order, setOrder] = useState<MatrixOrder>(profile.seriesKind === 'months' ? 'calendar' : 'value')
  const [readout, setReadout] = useState<{ name: string; year: number; value: number | null } | null>(null)
  const [ref, { width, height }] = useElementSize<HTMLDivElement>()
  const matrix = useMemo(() => seriesYearMatrix(seriesData, years, order), [seriesData, years, order])
  const classification = useMemo(
    () => classifySeries(matrix.values, { level: matrix.rows.length > 9 ? 'district' : 'province', sourceDecimals: measure.sourceDecimals }),
    [matrix, measure.sourceDecimals],
  )
  const colors = classification ? classColors(classification, getGradientScheme(gradientPresetId)) : []
  const fmtLegend = (v: number) => formatValue(v, measure, 'legend', { domain: matrix.values })
  const labels = classification ? classLabels(classification, fmtLegend) : []
  const rows = matrix.rows.slice(0, MAX_ROWS)
  const omitted = matrix.rows.slice(MAX_ROWS).map((r) => r.name)
  const narrow = width < 520
  const labelW = narrow ? 92 : 160
  const cellW = Math.max(6, (width - labelW - 4) / Math.max(1, years.length))
  const everyK = Math.max(1, Math.ceil(34 / cellW))
  const top = 20
  const rowH = Math.max(ROW_H, Math.min(34, Math.floor((height - top - 4) / Math.max(1, rows.length))))
  const h = top + rows.length * rowH
  const col = slotScale(years, labelW, labelW + cellW * years.length)
  const row = slotScale(rows.map((r) => r.name), top, h)
  const colX = (yr: number) => col(yr) ?? labelW

  const leave = (name: string) => {
    hoverLeave(name, 'plot')
    setReadout(null)
  }

  return (
    <>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-s text-ink-2" aria-live="polite">
          {readout
            ? <><span className="font-semibold text-ink">{readout.name}, {readout.year}:</span> <span className="num">{readout.value === null ? 'no value' : formatValue(readout.value, measure, 'tooltip', { domain: matrix.values })}</span></>
            : <span className="unit">{measureUnitLabel(measure, 'axis') || 'value'} · point at a cell to read it</span>}
        </span>
        <div role="radiogroup" aria-label="Row order" onKeyDown={onRadioGroupKeyDown} className="flex gap-1">
          {([profile.seriesKind === 'months' ? 'calendar' : 'value', 'name'] as const).map((o) => (
            <button
              type="button"
              key={o}
              role="radio"
              aria-checked={order === o}
              onClick={() => setOrder(o)}
              data-touch-target
              className={`min-h-[28px] rounded border px-2 text-s focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus ${order === o ? 'option-on' : 'border-transparent bg-fill font-semibold text-ink-2 hover:bg-rule hover:text-ink active:bg-rule-strong'}`}
            >
              {o === 'value' ? 'By value' : o === 'calendar' ? 'By month' : 'By name'}
            </button>
          ))}
        </div>
      </div>
      <div ref={ref} className="flex-1 sm:min-h-0 sm:overflow-y-auto overflow-x-hidden" data-testid="plot-canvas" role="figure" aria-label={`Grid of ${rows.length} series by ${years.length} years: ${title}`} aria-describedby={summaryId}>
        {width > 0 && (
          <svg width={width} height={h} className="block" onMouseLeave={() => setReadout(null)}>
            <defs><NoDataPattern id={patternId} isDark={isDark} /></defs>
            {years.map((yr, j) => (j % everyK === 0 || yr === currentYear) && (
              <text key={yr} x={colX(yr) + cellW / 2} y={13} textAnchor="middle" fontSize={11} fontWeight={yr === currentYear ? 700 : 400} fill={yr === currentYear ? 'var(--ink)' : 'var(--ink-3)'} className="num">{yr}</text>
            ))}
            {rows.map((r) => {
              const yTop = row(r.name) ?? top
              const isSelected = r.name === selectedKey
              const isHovered = r.name === hoveredKey
              return (
                <g key={r.name}>
                  <text x={labelW - 6} y={yTop + rowH / 2 + 4} textAnchor="end" fontSize={12} fontWeight={isSelected ? 700 : 400} fill={isSelected || isHovered ? 'var(--ink)' : 'var(--ink-2)'}>
                    {clip(labelOf(r.name), narrow ? 11 : 22)}
                  </text>
                  {isSelected && <rect x={0} y={yTop + 2} width={4} height={rowH - 4} fill="var(--plate)" stroke="var(--plate-edge)" />}
                  {r.cells.map((v, j) => {
                    const cls = v === null ? null : classification ? classIndexFor(v, classification) : null
                    return (
                      <rect
                        key={years[j]}
                        x={colX(years[j])}
                        y={yTop + 1}
                        width={Math.max(1, cellW - 1)}
                        height={rowH - 2}
                        fill={v === null || cls === null ? `url(#${patternId})` : colors[cls]}
                        onMouseEnter={() => { hoverEnter(r.name, 'plot'); setReadout({ name: r.name, year: years[j], value: v }) }}
                        onMouseLeave={() => leave(r.name)}
                        onClick={() => { onSelectRegion(r.name); onYearChange(years[j]) }}
                        style={{ cursor: 'pointer' }}
                      />
                    )
                  })}
                  {(isSelected || isHovered || compared.has(r.name)) && (
                    <rect x={labelW - 1} y={yTop} width={cellW * years.length + 1} height={rowH} fill="none" stroke="var(--ink)" strokeWidth={isSelected || isHovered ? 2 : 1} strokeDasharray={compared.has(r.name) && !isSelected && !isHovered ? '4 3' : undefined} pointerEvents="none" />
                  )}
                </g>
              )
            })}
            {years.includes(currentYear) && (
              <rect x={colX(currentYear)} y={top - 2} width={cellW} height={rows.length * rowH + 2} fill="none" stroke="var(--ink)" strokeWidth={1} pointerEvents="none" />
            )}
          </svg>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1" aria-label="Colour classes">
        {labels.map((l, i) => (
          <span key={l.text} className="flex items-center gap-1 text-s text-ink-2">
            <span aria-hidden className="h-3 w-4 rounded border border-rule" style={{ background: colors[i] }} />
            <span className="num">{l.text}</span>
          </span>
        ))}
        <span className="flex items-center gap-1 text-s text-ink-2">
          <span aria-hidden className="h-3 w-4 rounded border border-rule" style={{ background: noDataSwatchCss(isDark) }} />
          No value ({matrix.missingCells})
        </span>
      </div>
      <LensCaption>
        Classes are pooled over {years[0]}–{years[years.length - 1]}, so a colour means the same in every year; outlined column = {currentYear}
        {omitted.length > 0 ? ` · not drawn (${omitted.length}): ${omittedText(omitted)}` : ''}
      </LensCaption>
    </>
  )
}
