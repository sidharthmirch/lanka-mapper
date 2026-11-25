'use client'

import { useState } from 'react'
import type { MeasureSpec } from '@/types'
import { formatValue, measureUnitLabel } from '@/lib/formatDataValue'
import { classLabels, symbolLegendValues, symbolRadius, type Classification } from '@/lib/classify'
import { legendFormatter } from '@/lib/displayedValues'
import { noDataSwatchCss, SYMBOL_STYLE } from '@/lib/mapPalette'
import type { DisplayMode } from '@/lib/normalize'
import SuspectMark from '@/components/ui/SuspectMark'

interface MapColorLegendProps {
  display: DisplayMode
  /** The displayed measure (derived for a rate). */
  measure: MeasureSpec
  /** The published measure: circle values. */
  rawMeasure: MeasureSpec
  /** Fixed breaks over all years; null for symbols. */
  classification: Classification | null
  /** One colour per class, lowest first. */
  colors: string[]
  /** Regions per class for the year on screen, lowest first. */
  counts: number[]
  noDataCount: number
  level: 'district' | 'province'
  /** Values on screen; legend ends share their precision. */
  domain: number[]
  /** Metric name when the dataset has several. */
  metricLabel?: string | null
  /** "Population: 2012 census", when normalised. */
  denominatorCaption?: string | null
  /** Curated caveat from the map decision. */
  note?: string
  /** Shown while a value flagged suspect is on screen (it is left out of the scale). */
  suspectCaption?: string | null
  /** Circle scale: largest raw value over all years and the largest radius at this zoom. */
  rawMax: number
  rMax: number
  /** Raw totals drawn as circles over the rate choropleth. */
  showTotals: boolean
  isDark: boolean
  /** Phones: a compact strip, expandable to full rows (R10.5). */
  compact: boolean
}

function NestedCircles({ rawMax, rMax, measure, isDark, overlay }: {
  rawMax: number
  rMax: number
  measure: MeasureSpec
  isDark: boolean
  overlay: boolean
}) {
  const values = symbolLegendValues(rawMax)
  if (values.length === 0) return null
  const style = overlay
    ? (isDark ? SYMBOL_STYLE.overlayDark : SYMBOL_STYLE.overlayLight)
    : (isDark ? SYMBOL_STYLE.dark : SYMBOL_STYLE.light)
  const radii = values.map((v) => symbolRadius(v, rawMax, rMax))
  const top = radii[0]
  const labelX = top * 2 + 10
  const LABEL_GAP = 13
  // Labels sit level with each circle's top, pushed down just enough never to overlap (R8.6).
  const labelYs: number[] = []
  for (const r of radii) {
    const want = top * 2 + 1 - 2 * r
    labelYs.push(labelYs.length ? Math.max(want, labelYs[labelYs.length - 1] + LABEL_GAP) : want)
  }
  const height = Math.max(top * 2 + 2, (labelYs[labelYs.length - 1] ?? 0) + 7)
  const base = top * 2 + 1
  return (
    <svg
      width={labelX + 64}
      height={Math.max(height, 18)}
      role="img"
      aria-label={`Circle sizes: ${values.map((v) => formatValue(v, measure, 'legend')).join(', ')}`}
      className="block overflow-visible"
    >
      {values.map((v, i) => {
        const r = radii[i]
        const cy = base - r
        const ly = labelYs[i]
        return (
          <g key={v}>
            <circle cx={top + 1} cy={cy} r={r} fill={style.fill} fillOpacity={style.opacity} stroke={style.stroke} strokeWidth={1.25} />
            <polyline points={`${top + 1},${cy - r} ${labelX - 9},${cy - r} ${labelX - 3},${ly}`} fill="none" stroke="var(--border-2)" strokeWidth={1} />
            <text x={labelX} y={ly} dominantBaseline="middle" className="num" fontSize={11.5} fill="var(--ink)">
              {formatValue(v, measure, 'legend')}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

/**
 * Classed map key (R4, R7.2, R8.6). Rows run highest first: swatch, the class
 * range, and how many regions sit in that class this year. Classes empty this
 * year still show, dimmed. Symbols get nested circles at their rendered size.
 */
export default function MapColorLegend({
  display,
  measure,
  rawMeasure,
  classification,
  colors,
  counts,
  noDataCount,
  level,
  domain,
  metricLabel,
  denominatorCaption,
  note,
  suspectCaption,
  rawMax,
  rMax,
  showTotals,
  isDark,
  compact,
}: MapColorLegendProps) {
  const [expanded, setExpanded] = useState(false)
  const symbols = display === 'symbols'
  const unit = measureUnitLabel(symbols ? rawMeasure : measure, 'legend')
  const caption = [metricLabel, unit].filter(Boolean).join(' · ')
  const noun = level === 'province' ? 'provinces' : 'districts'
  const hatch = noDataSwatchCss(isDark)
  const labels = classification ? classLabels(classification, legendFormatter(classification, measure, domain)) : []
  const maxCount = Math.max(1, ...counts, noDataCount)
  const format = classification ? legendFormatter(classification, measure, domain) : null

  const header = (
    <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="term-label">Scale</span>
      {caption ? <span className="unit leading-snug">{caption}</span> : null}
    </div>
  )

  const captions = (
    <>
      {(denominatorCaption || note || suspectCaption) && (
        <div className="mt-1.5 space-y-0.5 text-[11px] leading-snug text-[var(--ink-3)]">
          {denominatorCaption && <p>{denominatorCaption}</p>}
          {note && <p>{note}</p>}
          {suspectCaption && (
            <p data-testid="legend-suspect" className="flex items-start gap-1">
              <SuspectMark text={suspectCaption} size={12} decorative />
              <span>{suspectCaption}</span>
            </p>
          )}
        </div>
      )}
    </>
  )

  const countCell = (count: number) => (
    <span className="flex items-center justify-end gap-1.5">
      <span aria-hidden className="h-[5px] rounded-sm bg-[var(--ink-3)]" style={{ width: `${Math.round((count / maxCount) * 24)}px`, opacity: count ? 0.55 : 0 }} />
      <span className="num w-[2ch] text-right text-[11px] text-[var(--ink-2)]">{count}</span>
    </span>
  )

  const rows = classification && (
    <div role="table" aria-label={`Colour classes, ${noun} per class`} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-0.5">
      <div role="row" className="contents">
        <span role="columnheader" className="sr-only">Colour</span>
        <span role="columnheader" className="sr-only">Range</span>
        {/* sr-only headers are out of flow, so pin the visible one to the count column. */}
        <span role="columnheader" className="col-start-3 text-right text-[10.5px] text-[var(--ink-3)]">{noun}</span>
      </div>
      {labels.map((label, i) => ({ label, i })).reverse().map(({ label, i }) => {
        const count = counts[i] ?? 0
        return (
          <div role="row" key={i} className="contents">
            <span role="cell" aria-hidden className="h-3 w-4 rounded-[2px] border border-[var(--border)]" style={{ background: colors[i], opacity: count ? 1 : 0.45 }} />
            <span role="cell" className={`num whitespace-nowrap text-[12px] leading-snug ${count ? 'text-[var(--ink)]' : 'text-[var(--ink-3)]'}`}>{label.text}</span>
            <span role="cell">{countCell(count)}</span>
          </div>
        )
      })}
      {noDataCount > 0 && (
        <div role="row" className="contents">
          <span role="cell" aria-hidden className="h-3 w-4 rounded-[2px] border" style={{ background: hatch, borderColor: 'var(--no-data-stroke)' }} />
          <span role="cell" className="text-[12px] leading-snug text-[var(--ink-2)]">No data</span>
          <span role="cell">{countCell(noDataCount)}</span>
        </div>
      )}
    </div>
  )

  const totals = showTotals && rawMax > 0 && (
    <div className="mt-2 border-t border-[var(--border)] pt-1.5">
      <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-[11px] font-semibold text-[var(--ink-2)]">Circles</span>
        <span className="unit">{measureUnitLabel(rawMeasure, 'legend') || 'total'}, total</span>
      </div>
      <NestedCircles rawMax={rawMax} rMax={rMax} measure={rawMeasure} isDark={isDark} overlay />
    </div>
  )

  const card = 'rounded-md border border-rule/80 bg-surface/95 shadow-[var(--shadow-md)] backdrop-blur-sm'

  if (symbols) {
    return (
      <div data-map-overlay-role="legend" className={`pointer-events-none ${card} px-3 py-2.5`} style={{ minWidth: compact ? 0 : 168, maxWidth: 260 }}>
        {header}
        <NestedCircles rawMax={rawMax} rMax={rMax} measure={rawMeasure} isDark={isDark} overlay={false} />
        <p className="mt-1.5 text-[11px] leading-snug text-[var(--ink-3)]">Circle area shows each {level}’s total</p>
        {captions}
      </div>
    )
  }

  if (!classification) return null

  if (compact && !expanded) {
    const lowest = format ? format(classification.min) : ''
    const highest = format ? format(classification.max) : ''
    return (
      <button
        type="button"
        data-map-overlay-role="legend"
        onClick={() => setExpanded(true)}
        aria-expanded={false}
        aria-label={`Scale ${caption}: ${lowest} to ${highest}. Show classes`}
        className={`pointer-events-auto ${card} flex items-center gap-1.5 px-2 py-1.5 text-left transition-colors hover:border-[var(--accent)] focus-visible:border-[var(--accent)]`}
      >
        <span className="num text-[11px] text-[var(--ink-2)]">{lowest}</span>
        <span aria-hidden className="flex overflow-hidden rounded-[2px] border border-[var(--border)]">
          {colors.map((c, i) => <span key={i} className="h-2.5 w-3" style={{ background: c }} />)}
        </span>
        <span className="num text-[11px] text-[var(--ink-2)]">{highest}</span>
        {noDataCount > 0 && (
          <span aria-hidden className="ml-0.5 h-2.5 w-3 rounded-[2px] border" style={{ background: hatch, borderColor: 'var(--no-data-stroke)' }} />
        )}
      </button>
    )
  }

  return (
    <div
      data-map-overlay-role="legend"
      className={`${compact ? 'pointer-events-auto' : 'pointer-events-none'} ${card} px-3 py-2.5`}
      style={{ minWidth: 188, maxWidth: 280 }}
    >
      {compact ? (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          aria-expanded
          className="mb-0.5 flex w-full items-baseline gap-2 rounded-[5px] text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--accent)]"
        >
          {header}
          <span className="ml-auto text-[11px] text-[var(--ink-3)]">Hide</span>
        </button>
      ) : header}
      {rows}
      {captions}
      {totals}
    </div>
  )
}
