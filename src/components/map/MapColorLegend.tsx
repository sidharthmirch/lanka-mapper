'use client'

import { useState } from 'react'
import type { MeasureSpec } from '@/types'
import { formatValue, measureUnitLabel } from '@/lib/formatDataValue'
import { classLabels, symbolLegendValues, symbolRadius, type Classification } from '@/lib/classify'
import { legendFormatter } from '@/lib/displayedValues'
import { noDataSwatchCss, SYMBOL_STYLE } from '@/lib/mapPalette'
import { PLANT_CATEGORIES } from '@/lib/mapLayerPalette'
import type { DisplayMode } from '@/lib/normalize'
import SuspectMark from '@/components/ui/SuspectMark'
import { useAppStore } from '@/store'
import { useActiveDataset } from '@/hooks/useAnalysis'
import { yearSpan } from '@/lib/timelineLabels'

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

const CARD = 'rounded border border-rule bg-surface shadow-float'
const NO_DATA_BORDER = { borderColor: 'var(--no-data-stroke)' }

/**
 * A curated note about one year's value ("Southern Province 2006 is withheld …") is shown only
 * while that year is on the map; any other note always shows.
 */
export function noteForYear(note: string | undefined | null, year: number): string | null {
  if (!note) return null
  if (!/\b(withheld|suspect)\b/i.test(note)) return note
  const years = note.match(/\b(1[89]\d\d|20\d\d)\b/g)
  return !years || years.map(Number).includes(year) ? note : null
}

/** The year the map shows: the playback frame's nearest year while playing. */
function useYearOnMap(): number {
  return useAppStore((s) => (s.mapFrame ? Math.round(s.mapFrame.y0 + (s.mapFrame.y1 - s.mapFrame.y0) * s.mapFrame.t) : s.currentYear))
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
            <polyline points={`${top + 1},${cy - r} ${labelX - 9},${cy - r} ${labelX - 3},${ly}`} fill="none" stroke="var(--rule-strong)" strokeWidth={1} />
            <text x={labelX} y={ly} dominantBaseline="middle" className="num" fontSize={12} fill="var(--ink)">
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
 * range, and how many regions sit in that class this year on a count plate.
 * Classes empty this year still show: the swatch keeps its exact map colour
 * (a faded swatch would read as a lighter class) and the zero sits on a dashed
 * plate. Symbols get nested circles at their rendered size.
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
  const format = classification ? legendFormatter(classification, measure, domain) : null
  const yearOnMap = useYearOnMap()
  const datasetYears = useActiveDataset()?.years
  const shownNote = noteForYear(note, yearOnMap)
  // Classes are fixed over every year so a colour means the same in each (R5.1); say why a class is empty now.
  const firstYear = datasetYears && datasetYears.length > 1 ? Math.min(...datasetYears) : null
  const lastYear = datasetYears && datasetYears.length > 1 ? Math.max(...datasetYears) : null
  const emptyClasses = classification?.pooled && firstYear !== null && lastYear !== null && counts.some((n) => n === 0)
    ? `Classes are fixed across ${yearSpan(firstYear, lastYear)}, so some are empty this year.`
    : null

  const header = (
    <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="font-semi text-m font-bold text-ink">Scale</span>
      {caption ? <span className="text-s text-ink-2">{caption}</span> : null}
    </div>
  )

  const captions = (denominatorCaption || shownNote || suspectCaption) && (
    <div className="mt-1.5 space-y-0.5 text-s text-ink-2">
      {denominatorCaption && <p>{denominatorCaption}</p>}
      {shownNote && <p>{shownNote}</p>}
      {suspectCaption && (
        <p data-testid="legend-suspect" className="flex items-start gap-1">
          <SuspectMark text={suspectCaption} size={12} decorative />
          <span>{suspectCaption}</span>
        </p>
      )}
    </div>
  )

  const countPlate = (count: number) => (
    <span className={`plate ${count ? '' : 'plate-empty'}`}>{count}</span>
  )

  const rows = classification && (
    <div role="table" aria-label={`Colour classes, ${noun} per class`} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1">
      <div role="row" className="contents">
        <span role="columnheader" className="sr-only">Colour</span>
        <span role="columnheader" className="sr-only">Range</span>
        {/* sr-only headers are out of flow, so pin the visible one to the count column. */}
        <span role="columnheader" className="col-start-3 text-right text-s capitalize text-ink-3">{noun}</span>
      </div>
      {labels.map((label, i) => ({ label, i })).reverse().map(({ label, i }) => {
        const count = counts[i] ?? 0
        return (
          <div role="row" key={i} className="contents">
            <span role="cell" aria-hidden className="h-3.5 w-5 rounded border border-rule" style={{ background: colors[i] }} />
            <span role="cell" className={`num text-m ${count ? 'text-ink' : 'text-ink-3'}`}>{label.text}</span>
            <span role="cell" className="text-right">{countPlate(count)}</span>
          </div>
        )
      })}
      {noDataCount > 0 && (
        <div role="row" className="contents">
          <span role="cell" aria-hidden className="h-3.5 w-5 rounded border" style={{ background: hatch, ...NO_DATA_BORDER }} />
          <span role="cell" className="text-m text-ink-2">No data</span>
          <span role="cell" className="text-right">{countPlate(noDataCount)}</span>
        </div>
      )}
    </div>
  )
  const emptyLine = emptyClasses && <p data-testid="legend-empty-classes" className="mt-1.5 text-s text-ink-2">{emptyClasses}</p>

  const totals = showTotals && rawMax > 0 && (
    <div className="mt-2 border-t border-rule pt-1.5">
      <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
        <span className="label">Circles</span>
        <span className="unit">{measureUnitLabel(rawMeasure, 'legend') || 'total'}, total</span>
      </div>
      <NestedCircles rawMax={rawMax} rMax={rMax} measure={rawMeasure} isDark={isDark} overlay />
    </div>
  )

  if (symbols) {
    return (
      <div data-map-overlay-role="legend" className={`pointer-events-none ${CARD} px-2.5 py-2`} style={{ minWidth: compact ? 0 : 168, maxWidth: 260 }}>
        {header}
        <NestedCircles rawMax={rawMax} rMax={rMax} measure={rawMeasure} isDark={isDark} overlay={false} />
        <p className="mt-1.5 text-s text-ink-2">Circle area shows each {level}’s total</p>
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
        className={`pointer-events-auto ${CARD} flex min-h-[36px] items-center gap-1.5 px-2 py-1.5 text-left hover:border-ink active:bg-fill`}
      >
        <span className="num text-s text-ink-2">{lowest}</span>
        <span aria-hidden className="flex overflow-hidden rounded border border-rule">
          {colors.map((c, i) => <span key={i} className="h-3 w-3.5" style={{ background: c }} />)}
        </span>
        <span className="num text-s text-ink-2">{highest}</span>
        {noDataCount > 0 && (
          <span aria-hidden className="ml-0.5 h-3 w-3.5 rounded border" style={{ background: hatch, ...NO_DATA_BORDER }} />
        )}
      </button>
    )
  }

  return (
    <div
      data-map-overlay-role="legend"
      className={`${compact ? 'pointer-events-auto' : 'pointer-events-none'} ${CARD} px-2.5 py-2`}
      style={{ minWidth: 188, maxWidth: 280 }}
    >
      {compact ? (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          aria-expanded
          className="mb-0.5 flex w-full items-baseline gap-2 rounded text-left hover:bg-fill"
        >
          {header}
          <span className="ml-auto text-s font-semibold text-link">Hide</span>
        </button>
      ) : header}
      {rows}
      {emptyLine}
      {captions}
      {totals}
    </div>
  )
}

/** Key for the power-plant layer: one swatch per category, and how approximate sites are drawn. */
export function PlantLegend() {
  return (
    <div data-testid="plant-legend" data-map-overlay-role="context-legend" className={`pointer-events-none ${CARD} px-2.5 py-2`} style={{ minWidth: 168, maxWidth: 260 }}>
      <div className="mb-1 font-semi text-m font-bold text-ink">Power plants</div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-0.5">
        {PLANT_CATEGORIES.map((c) => (
          <li key={c.id} className="flex items-center gap-1.5 text-s text-ink">
            <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full border border-ink" style={{ background: c.color }} />
            {c.label}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-s text-ink-2">Circle area shows capacity. Dashed outline: approximate site.</p>
    </div>
  )
}
