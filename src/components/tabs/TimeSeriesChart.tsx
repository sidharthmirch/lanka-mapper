'use client'

import { useCallback, useId, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Box, Link } from '@mui/material'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { AppTab, DatasetManifestEntry, MeasureSpec } from '@/types'
import { formatShare, formatValue, measureUnitLabel, niceTicks } from '@/lib/formatDataValue'
import { assignSeriesColors, MAX_SERIES_COLORS, SERIES_MUTED, SERIES_REFERENCE, seriesPalette } from '@/lib/seriesPalette'
import { axisStartsAtZero, lineSegments, needsObservationMarkers } from '@/lib/lineGaps'
import { summarizePlot, summarizeRanking } from '@/lib/viewSummary'
import { orderSeriesByMagnitude } from '@/lib/seriesOrder'
import { sourceShortLabel } from '@/lib/sourceLabels'
import type { ValueQuality } from '@/lib/qualityRegister'
import { hoverEnter, hoverLeave, useHoveredRegion } from '@/store/hover'
import SuspectMark from '@/components/ui/SuspectMark'

interface TimeSeriesChartProps {
  years: number[]
  seriesData: Record<string, Record<number, number>>
  dataset: DatasetManifestEntry | null
  measure: MeasureSpec
  /** What the plot shows: "Crime by District per 100,000 residents". */
  title?: string | null
  /** Metric name when the dataset has several. */
  metric: string | null
  secondarySource: string | null
  yearRange: [number, number]
  selectedSeries: string[]
  /** The shared year: drawn as a reference line, set by clicking the plot. */
  currentYear: number
  selectedRegion: string | null
  comparisonRegions: string[]
  onSelectRegion: (name: string) => void
  onYearChange: (year: number) => void
  onOpenTab: (tab: AppTab) => void
  isDark?: boolean
  /** Flag / withhold from the data-quality register for a series in a year. */
  qualityAt?: (series: string, year: number) => ValueQuality | null
}

const MAX_BARS = 30
/** The pointer picks the nearest line within this many pixels (D67). */
const NEAREST_LINE_PX = 28
const MONO = 'var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace'

type Row = Record<string, number | null>

/**
 * The dataset's own description, shown beside the chart: it carries the
 * boundary changes and enumeration gaps a bare line would read as a crash.
 */
function DatasetNote({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const long = text.length > 180
  return (
    <div className="mt-1.5 max-w-[78ch] text-[12.5px] leading-relaxed text-[var(--ink-2)]">
      <p className={open || !long ? '' : 'line-clamp-2'}>{text}</p>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="min-h-[28px] text-[12px] font-semibold text-[var(--accent)] underline underline-offset-[3px]"
        >
          {open ? 'Show less' : 'Read the full dataset note'}
        </button>
      )}
    </div>
  )
}

function nearestYear(sorted: number[], y: number): number {
  let best = sorted[0] ?? y
  for (const yy of sorted) if (Math.abs(yy - y) < Math.abs(best - y)) best = yy
  return best
}

function yearTicks(min: number, max: number): number[] {
  if (min === max) return [min]
  const { ticks } = niceTicks(min, max, 7)
  const ints = ticks.map((t) => Math.round(t)).filter((t, i, arr) => t >= min && t <= max && arr.indexOf(t) === i)
  if (!ints.includes(min) && (ints[0] ?? max) - min > (max - min) * 0.08) ints.unshift(min)
  if (!ints.includes(max) && max - (ints[ints.length - 1] ?? min) > (max - min) * 0.08) ints.push(max)
  return ints
}

/**
 * Plots over real time: the x-axis is proportional to calendar years, so the
 * gap between the 1981 and 2001 censuses looks like twenty years, and lines
 * are straight between observations (a curve would invent values) and break
 * where a value is missing or withheld. Unevenly spaced or short series get a
 * marker on every observation. At most six lines are drawn, each in its own
 * colour-blind-safe hue; with a selection the rest turn grey, the selected
 * and pinned lines sit on top with their names at the line end, and the
 * shared year is a neutral reference line.
 */
export default function TimeSeriesChart({
  years,
  seriesData,
  dataset,
  measure,
  title = null,
  metric,
  secondarySource,
  yearRange,
  selectedSeries,
  currentYear,
  selectedRegion,
  comparisonRegions,
  onSelectRegion,
  onYearChange,
  onOpenTab,
  isDark = true,
  qualityAt,
}: TimeSeriesChartProps) {
  const chrome = isDark
    ? { grid: '#2a322b', tick: '#abb1a2', surface: '#161b18', ref: SERIES_REFERENCE.dark, muted: SERIES_MUTED.dark, ink: '#ece6db' }
    : { grid: '#e2dacb', tick: '#5e574b', surface: '#fdfbf6', ref: SERIES_REFERENCE.light, muted: SERIES_MUTED.light, ink: '#22201c' }
  const palette = seriesPalette(isDark)
  const summaryId = useId()
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const plotHoverRef = useRef<string | null>(null)
  const hovered = useHoveredRegion()
  const sortedYears = useMemo(() => [...years].sort((a, b) => a - b), [years])
  const names = useMemo(() => Object.keys(seriesData), [seriesData])
  const lowerToName = useMemo(() => new Map(names.map((n) => [n.toLowerCase(), n])), [names])
  const selectedKey = selectedRegion ? lowerToName.get(selectedRegion.toLowerCase()) ?? null : null
  const compared = useMemo(
    () => new Set(comparisonRegions.map((r) => lowerToName.get(r.toLowerCase())).filter((n): n is string => Boolean(n))),
    [comparisonRegions, lowerToName],
  )
  const hoveredKey = hovered ? lowerToName.get(hovered) ?? null : null
  const plotMode: 'line' | 'bar' = sortedYears.length > 1 ? 'line' : 'bar'

  const effectiveNames = useMemo(() => selectedSeries.filter((n) => n in seriesData), [selectedSeries, seriesData])
  const ordered = useMemo(() => orderSeriesByMagnitude(seriesData, effectiveNames), [seriesData, effectiveNames])
  // One hue per drawn line, never repeated; the selected and pinned regions are always among them.
  const colorOf = useMemo(
    () => assignSeriesColors(ordered, palette, [selectedKey, ...Array.from(compared)].filter((n): n is string => Boolean(n))),
    [ordered, palette, selectedKey, compared],
  )
  const rendered = useMemo(() => ordered.filter((n) => colorOf.has(n)), [ordered, colorOf])
  const emphasis = Boolean(selectedKey && rendered.includes(selectedKey)) || rendered.some((n) => compared.has(n))
  // Draw order: grey context first, then coloured lines, pinned, hovered and the selection last (on top, D64).
  const drawOrder = useMemo(() => {
    const weight = (n: string) => (n === selectedKey ? 4 : n === hoveredKey ? 3 : compared.has(n) ? 2 : emphasis ? 0 : 1)
    return [...rendered].sort((a, b) => weight(a) - weight(b))
  }, [rendered, selectedKey, hoveredKey, compared, emphasis])

  const filteredYears = useMemo(
    () => sortedYears.filter((y) => y >= yearRange[0] && y <= yearRange[1]),
    [sortedYears, yearRange],
  )

  const lineRows = useMemo<Row[]>(() => {
    if (plotMode !== 'line') return []
    return filteredYears.map((year) => {
      const row: Row = { year }
      for (const name of rendered) {
        const v = seriesData[name]?.[year]
        // A missing observation is a gap, never zero.
        row[name] = typeof v === 'number' && Number.isFinite(v) ? v : null
      }
      return row
    })
  }, [plotMode, filteredYears, rendered, seriesData])

  // Observations with no observed neighbour: a line cannot show them, so they always get a marker.
  const isolatedOf = useMemo(() => {
    const out = new Map<string, Set<number>>()
    for (const name of rendered) out.set(name, new Set(lineSegments(filteredYears, seriesData[name] ?? {}).isolated))
    return out
  }, [rendered, filteredYears, seriesData])
  const hasGaps = useMemo(
    () => rendered.some((name) => {
      const { segments, isolated } = lineSegments(filteredYears, seriesData[name] ?? {})
      return segments.length + isolated.length > 1
    }),
    [rendered, filteredYears, seriesData],
  )

  // Points the data-quality register flags: drawn as usual, ringed in the warning ink.
  const suspectPoints = useMemo(() => {
    if (!qualityAt) return []
    const out: Array<{ name: string; year: number; value: number; text: string }> = []
    for (const row of lineRows) {
      for (const name of rendered) {
        const v = row[name]
        if (typeof v !== 'number') continue
        const q = qualityAt(name, row.year as number)
        if (q?.action === 'flag') out.push({ name, year: row.year as number, value: v, text: q.text })
      }
    }
    return out
  }, [qualityAt, lineRows, rendered])

  const domainValues = useMemo(() => {
    const out: number[] = []
    for (const row of lineRows) for (const name of rendered) {
      const v = row[name]
      if (typeof v === 'number') out.push(v)
    }
    return out
  }, [lineRows, rendered])

  const yScale = useMemo(() => {
    if (domainValues.length === 0) return { ticks: [0, 1], step: 1 }
    let lo = Infinity
    let hi = -Infinity
    for (const v of domainValues) {
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
    // Additive, non-negative measures start at zero; others may fit, and say so (D40).
    return niceTicks(lo, hi, 5, measure.additive && lo >= 0)
  }, [domainValues, measure.additive])
  const fittedAxis = !axisStartsAtZero(yScale.ticks)

  const barYear = filteredYears[filteredYears.length - 1] ?? sortedYears[sortedYears.length - 1]
  const barRows = useMemo(() => {
    if (plotMode !== 'bar' || barYear === undefined) return []
    return Object.entries(seriesData)
      .map(([name, values]) => ({ name, value: values[barYear] }))
      .filter((r): r is { name: string; value: number } => Number.isFinite(r.value))
      .sort((a, b) => b.value - a.value)
  }, [plotMode, barYear, seriesData])
  const barTotal = measure.additive ? barRows.reduce((sum, r) => sum + r.value, 0) : null
  const barDomain = barRows.map((r) => r.value)

  const unitCaption = measureUnitLabel(measure, 'axis')
  const tooltipUnit = measureUnitLabel(measure, 'table')
  const minYear = filteredYears[0]
  const maxYear = filteredYears[filteredYears.length - 1]
  const xTicks = minYear !== undefined && maxYear !== undefined ? yearTicks(minYear, maxYear) : []
  const markEveryPoint = needsObservationMarkers(filteredYears)
  const endLabels = useMemo(() => {
    const keys = rendered.filter((n) => n === selectedKey || compared.has(n))
    return keys.flatMap((name) => {
      for (let i = lineRows.length - 1; i >= 0; i--) {
        const v = lineRows[i][name]
        if (typeof v === 'number') return [{ name, year: lineRows[i].year as number, value: v }]
      }
      return []
    })
  }, [rendered, selectedKey, compared, lineRows])

  const datasetName = dataset?.name ?? 'Dataset'
  const measureTitle = title ?? [datasetName, metric, unitCaption].filter(Boolean).join(', ')
  const provenance = [
    dataset ? sourceShortLabel(dataset.source) : null,
    secondarySource,
    metric,
  ].filter(Boolean).join(' · ')
  const formatInline = useCallback(
    (v: number) => formatValue(v, measure, 'inline', { domain: plotMode === 'bar' ? barDomain : domainValues, withUnit: false }),
    [measure, plotMode, barDomain, domainValues],
  )

  const summary = useMemo(() => {
    if (plotMode === 'bar') {
      if (barYear === undefined) return ''
      return summarizeRanking({ measure: measureTitle, year: barYear, values: barRows, expected: names.length, noun: 'series', format: formatInline })
    }
    if (minYear === undefined || maxYear === undefined) return ''
    return summarizePlot({
      measure: measureTitle,
      window: [minYear, maxYear],
      selectedCount: effectiveNames.length,
      format: formatInline,
      series: rendered.map((name) => {
        const observed = filteredYears.filter((y) => Number.isFinite(seriesData[name]?.[y]))
        const at = (y: number | undefined) => (y === undefined ? null : { year: y, value: seriesData[name][y] })
        return { name, first: at(observed[0]), last: at(observed[observed.length - 1]) }
      }),
    })
  }, [plotMode, barYear, barRows, names.length, measureTitle, minYear, maxYear, effectiveNames.length, formatInline, rendered, filteredYears, seriesData])

  /** Nearest drawn line to the pointer at the hovered year (D67): pixel distance within the plot area. */
  const handleLineHover = (state: { activeLabel?: unknown } | null, event?: ReactMouseEvent<SVGGraphicsElement>) => {
    const year = Number(state?.activeLabel)
    const grid = canvasRef.current?.querySelector('.recharts-cartesian-grid')
    const clientY = event?.clientY
    let next: string | null = null
    if (Number.isFinite(year) && grid && typeof clientY === 'number') {
      const rect = grid.getBoundingClientRect()
      const lo = yScale.ticks[0]
      const hi = yScale.ticks[yScale.ticks.length - 1]
      const row = lineRows.find((r) => r.year === year)
      if (row && rect.height > 0 && hi > lo) {
        let best = NEAREST_LINE_PX
        for (const name of rendered) {
          const v = row[name]
          if (typeof v !== 'number') continue
          const py = rect.top + ((hi - v) / (hi - lo)) * rect.height
          const d = Math.abs(py - clientY)
          if (d < best) {
            best = d
            next = name
          }
        }
      }
    }
    const prev = plotHoverRef.current
    if (prev === next) return
    if (prev) hoverLeave(prev, 'plot')
    if (next) hoverEnter(next, 'plot')
    plotHoverRef.current = next
  }
  const clearLineHover = () => {
    if (plotHoverRef.current) hoverLeave(plotHoverRef.current, 'plot')
    plotHoverRef.current = null
  }

  if (names.length === 0) {
    return (
      <Box className="flex h-full items-center justify-center p-6">
        <div className="max-w-sm rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-6 py-5 text-center">
          <p className="text-[13px] font-semibold text-[var(--ink)]">No time series for {datasetName}</p>
          <p className="mt-1.5 text-[12.5px] text-[var(--ink-2)]">This dataset has one snapshot. The Map and Table tabs show it.</p>
          <div className="mt-3 flex justify-center gap-2">
            {dataset?.hasGeo && <button type="button" onClick={() => onOpenTab('map')} className="min-h-[32px] rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold hover:border-[var(--accent)]">Show on map</button>}
            <button type="button" onClick={() => onOpenTab('table')} className="min-h-[32px] rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold hover:border-[var(--accent)]">View table</button>
          </div>
        </div>
      </Box>
    )
  }

  const axisTick = { fontSize: 11, fill: chrome.tick, fontFamily: MONO }
  const tooltipContent = ({ active, label, payload }: { active?: boolean; label?: unknown; payload?: ReadonlyArray<{ dataKey?: unknown; value?: unknown }> }) => {
    if (!active || !payload?.length) return null
    const rows = payload
      .map((p) => ({ name: String(p.dataKey), value: typeof p.value === 'number' ? p.value : null }))
      .filter((r): r is { name: string; value: number } => r.value !== null)
      .sort((a, b) => b.value - a.value)
    // Plotted series the source has no value for in this year: say so rather
    // than let the line's gap pass unexplained.
    const year = Number(label)
    const yearRow = lineRows.find((r) => r.year === year)
    const gaps = yearRow ? rendered.filter((name) => yearRow[name] === null) : []
    const withheld = gaps.flatMap((name) => {
      const q = qualityAt?.(name, year)
      return q?.action === 'withhold' ? [{ name, text: q.text }] : []
    })
    const missing = gaps.filter((name) => !withheld.some((w) => w.name === name))
    const suspect = rows.flatMap((r) => {
      const q = qualityAt?.(r.name, year)
      return q?.action === 'flag' ? [{ name: r.name, text: q.text }] : []
    })
    return (
      <div className="min-w-[13rem] rounded-md border border-[var(--border-2)] bg-[var(--surface)] px-3 py-2 shadow-[var(--shadow-md)]">
        <div className="mb-1 flex items-baseline justify-between gap-4">
          <span className="num text-[13px] font-semibold text-[var(--ink)]">{String(label)}</span>
          {tooltipUnit && <span className="unit">{tooltipUnit}</span>}
        </div>
        <table className="w-full text-[12px]">
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className={r.name === selectedKey || r.name === hoveredKey ? 'font-semibold text-[var(--ink)]' : 'text-[var(--ink-2)]'}>
                <td className="py-px pr-3">
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: colorOf.get(r.name) }} />
                    <span className="max-w-[11rem] truncate">{r.name}</span>
                  </span>
                </td>
                <td className="num py-px text-right">
                  {suspect.some((x) => x.name === r.name) && <SuspectMark text={suspect.find((x) => x.name === r.name)!.text} size={12} />}{' '}
                  {formatValue(r.value, measure, 'table', { domain: domainValues })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {missing.length > 0 && (
          <p className="mt-1 max-w-[16rem] text-[11.5px] leading-snug text-[var(--ink-3)]">
            No value in {String(label)}: {missing.slice(0, 4).join(', ')}{missing.length > 4 ? ` and ${missing.length - 4} more` : ''}. See the dataset note.
          </p>
        )}
        {[...suspect, ...withheld].slice(0, 3).map((x) => (
          <p key={x.name} className="mt-1 max-w-[16rem] text-[11.5px] leading-snug text-[var(--ink-2)]">
            {x.name}: {x.text}
          </p>
        ))}
        <p className="mt-1 text-[11px] text-[var(--ink-3)]">Click to move the year here</p>
      </div>
    )
  }

  const headerTitle = (
    <div className="min-w-0">
      <h2 className="truncate text-[15px] font-semibold text-[var(--ink)]" title={datasetName}>{datasetName}</h2>
      <p data-testid="plot-subtitle" className="mt-0.5 text-[12.5px] text-[var(--ink-2)]">
        {measureTitle}
        {plotMode === 'line' && minYear !== undefined && maxYear !== undefined ? `, ${minYear}–${maxYear}` : barYear !== undefined ? `, ${barYear}` : ''}
      </p>
      <p className="mt-0.5 text-[12px] text-[var(--ink-3)]">
        {provenance}
        {dataset?.citation && (
          <>
            {' · '}
            <Link href={dataset.citationUrl} target="_blank" rel="noopener noreferrer" underline="hover" sx={{ color: 'var(--accent)', fontWeight: 600 }}>
              Cite source
            </Link>
          </>
        )}
      </p>
      {dataset?.description && plotMode === 'line' && <DatasetNote text={dataset.description} />}
    </div>
  )

  return (
    <Box className="h-full overflow-y-auto p-3 sm:p-4">
      <div className="mx-auto flex h-full min-h-[460px] max-w-[1200px] flex-col rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
        <header className="mb-3 flex flex-wrap items-start justify-between gap-3">
          {headerTitle}
          <nav aria-label="Related views" className="flex flex-wrap gap-1.5">
            {dataset?.hasGeo && <button type="button" onClick={() => onOpenTab('map')} className="min-h-[30px] rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]">Show on map</button>}
            <button type="button" onClick={() => onOpenTab('table')} className="min-h-[30px] rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]">View table</button>
            <button type="button" onClick={() => onOpenTab('sources')} className="min-h-[30px] rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]">View source</button>
          </nav>
        </header>
        <p id={summaryId} data-testid="view-summary" className="sr-only">{summary}</p>

        {plotMode === 'line' && (
          <>
            {effectiveNames.length === 0 ? (
              <div className="flex min-h-[320px] flex-1 items-center justify-center rounded-md border border-dashed border-[var(--border-2)] bg-[var(--surface-2)] px-6 text-center">
                <div>
                  <p className="text-[13px] font-semibold text-[var(--ink)]">No series selected</p>
                  <p className="mt-1.5 text-[12.5px] text-[var(--ink-2)]">Pick series in the inspector, or select a region on the map.</p>
                </div>
              </div>
            ) : (
              <>
                <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="unit">{unitCaption || 'value'}</span>
                    {fittedAxis && (
                      <span data-testid="plot-axis-note" className="text-[11.5px] text-[var(--ink-2)]">
                        Axis starts at {formatValue(yScale.ticks[0], measure, 'axis', { step: yScale.step, domain: yScale.ticks })}, not zero, to show change
                      </span>
                    )}
                  </span>
                  <span className="text-[11.5px] text-[var(--ink-3)]">
                    {filteredYears.length} observation{filteredYears.length === 1 ? '' : 's'}, {minYear}–{maxYear}
                    {ordered.length > rendered.length ? ` · ${rendered.length} of ${ordered.length} selected series drawn (at most ${MAX_SERIES_COLORS})` : ''}
                    {hasGaps ? ' · breaks mark years with no value' : ''}
                  </span>
                </div>
                <div
                  ref={canvasRef}
                  className="min-h-[280px] flex-1"
                  data-testid="plot-canvas"
                  role="figure"
                  aria-label={`Line chart: ${measureTitle}`}
                  aria-describedby={summaryId}
                  onMouseLeave={clearLineHover}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={lineRows}
                      margin={{ left: 4, right: 24, top: 18, bottom: 4 }}
                      onClick={(state) => {
                        const label = Number((state as { activeLabel?: unknown } | null)?.activeLabel)
                        if (Number.isFinite(label)) onYearChange(nearestYear(sortedYears, label))
                      }}
                      onMouseMove={(state, event) => handleLineHover(state as { activeLabel?: unknown }, event)}
                      onMouseLeave={clearLineHover}
                      style={{ cursor: 'pointer' }}
                    >
                      <CartesianGrid strokeDasharray="2 4" stroke={chrome.grid} vertical={false} />
                      <XAxis
                        dataKey="year"
                        type="number"
                        scale="linear"
                        domain={[minYear ?? 0, maxYear ?? 1]}
                        ticks={xTicks}
                        allowDecimals={false}
                        tick={axisTick}
                        tickFormatter={(v) => String(v)}
                        stroke={chrome.grid}
                      />
                      <YAxis
                        domain={[yScale.ticks[0], yScale.ticks[yScale.ticks.length - 1]]}
                        ticks={yScale.ticks}
                        tick={axisTick}
                        width={56}
                        stroke={chrome.grid}
                        tickFormatter={(v: number) => formatValue(v, measure, 'axis', { step: yScale.step, domain: yScale.ticks })}
                      />
                      <Tooltip content={tooltipContent as never} cursor={{ stroke: chrome.grid }} isAnimationActive={false} />
                      {currentYear >= (minYear ?? Infinity) && currentYear <= (maxYear ?? -Infinity) && (
                        <ReferenceLine
                          x={currentYear}
                          stroke={chrome.ref}
                          strokeDasharray="4 3"
                          label={{ value: String(currentYear), position: currentYear === minYear ? 'insideTopLeft' : 'top', fill: chrome.ref, fontSize: 11, fontFamily: MONO }}
                        />
                      )}
                      {drawOrder.map((name) => {
                        const isSelected = name === selectedKey
                        const isCompared = compared.has(name)
                        const isHovered = name === hoveredKey
                        const dim = emphasis && !isSelected && !isCompared && !isHovered
                        const faded = Boolean(hoveredKey) && !isHovered && !isSelected
                        const color = dim ? chrome.muted : colorOf.get(name)
                        const isolated = isolatedOf.get(name)
                        const r = isSelected ? 3.5 : 2.25
                        return (
                          <Line
                            key={name}
                            dataKey={name}
                            type="linear"
                            stroke={color}
                            strokeWidth={isSelected ? 3 : isHovered ? 3 : isCompared ? 2.25 : dim ? 1.25 : 2}
                            strokeOpacity={faded ? 0.5 : 1}
                            strokeDasharray={isCompared ? '6 3' : undefined}
                            dot={(props) => {
                              const { cx, cy, payload } = props as { cx?: number; cy?: number; payload?: Row }
                              const year = payload?.year as number | undefined
                              const show = typeof cx === 'number' && typeof cy === 'number' && year !== undefined
                                && typeof payload?.[name] === 'number' && (markEveryPoint || isolated?.has(year))
                              return show
                                ? <circle key={`${name}-${year}`} cx={cx} cy={cy} r={r} fill={color} fillOpacity={faded ? 0.5 : 1} stroke="none" />
                                : <g key={`${name}-${year ?? 'none'}`} />
                            }}
                            activeDot={{ r: isSelected ? 5 : 4, onClick: () => onSelectRegion(name), style: { cursor: 'pointer' } }}
                            connectNulls={false}
                            isAnimationActive={false}
                          />
                        )
                      })}
                      {suspectPoints.map((p) => (
                        <ReferenceDot
                          key={`suspect-${p.name}-${p.year}`}
                          x={p.year}
                          y={p.value}
                          r={6}
                          fill="none"
                          stroke="var(--amber)"
                          strokeWidth={1.5}
                          ifOverflow="visible"
                        />
                      ))}
                      {endLabels.map((l, i) => (
                        <ReferenceDot
                          key={`label-${l.name}`}
                          x={l.year}
                          y={l.value}
                          r={0}
                          ifOverflow="visible"
                          label={{
                            value: `${l.name} ${formatValue(l.value, measure, 'inline', { withUnit: false, domain: domainValues })}`,
                            position: i % 2 === 0 ? 'top' : 'bottom',
                            offset: 12,
                            textAnchor: 'end',
                            fill: chrome.ink,
                            fontSize: 12,
                            fontWeight: l.name === selectedKey ? 600 : 500,
                            fontFamily: MONO,
                          }}
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <ul aria-label="Plotted series. Select one to select it on the map." className="mt-2 flex flex-wrap gap-1.5">
                  {rendered.map((name) => {
                    const isSelected = name === selectedKey
                    const isCompared = compared.has(name)
                    const isHovered = name === hoveredKey
                    const latest = [...filteredYears].reverse().find((y) => Number.isFinite(seriesData[name]?.[y]))
                    const dim = emphasis && !isSelected && !isCompared
                    return (
                      <li key={name}>
                        <button
                          type="button"
                          onClick={() => onSelectRegion(name)}
                          onMouseEnter={() => hoverEnter(name, 'plot')}
                          onMouseLeave={() => hoverLeave(name, 'plot')}
                          onFocus={() => hoverEnter(name, 'plot')}
                          onBlur={() => hoverLeave(name, 'plot')}
                          aria-pressed={isSelected}
                          data-hovered={isHovered || undefined}
                          className={`flex min-h-[30px] items-center gap-1.5 rounded-md border px-2 text-[12px] transition-colors ${
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--ink)]'
                              : isCompared
                                ? 'border-dashed border-[var(--accent)] text-[var(--ink)]'
                                : isHovered
                                  ? 'border-[var(--ink-3)] text-[var(--ink)]'
                                  : `border-[var(--border)] hover:border-[var(--border-2)] ${emphasis ? 'text-[var(--ink-3)]' : 'text-[var(--ink-2)]'}`
                          }`}
                        >
                          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: dim ? chrome.muted : colorOf.get(name) }} />
                          <span>{name}</span>
                          {latest !== undefined && (
                            <span className="num text-[11px] text-[var(--ink-3)]">{formatValue(seriesData[name][latest], measure, 'inline', { withUnit: false, domain: domainValues })}</span>
                          )}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </>
        )}

        {plotMode === 'bar' && (
          <>
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <span className="unit">{measureUnitLabel(measure, 'axis') || 'value'} · {barYear}</span>
              <span className="text-[11.5px] text-[var(--ink-3)]">
                {barRows.length > MAX_BARS ? `Top ${MAX_BARS} of ${barRows.length}` : `${barRows.length} of ${names.length} with a value`} · bars start at zero
              </span>
            </div>
            <div
              className="min-h-[280px] flex-1"
              data-testid="plot-canvas"
              role="figure"
              aria-label={`Bar chart: ${measureTitle}, ${barYear}`}
              aria-describedby={summaryId}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barRows.slice(0, MAX_BARS)} layout="vertical" margin={{ left: 8, right: 24, top: 8, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="2 4" stroke={chrome.grid} horizontal={false} />
                  <XAxis
                    type="number"
                    tick={axisTick}
                    stroke={chrome.grid}
                    tickFormatter={(v: number) => formatValue(v, measure, 'axis', { domain: barDomain })}
                  />
                  <YAxis dataKey="name" type="category" tick={axisTick} stroke={chrome.grid} width={120} />
                  <Tooltip
                    isAnimationActive={false}
                    cursor={{ fill: 'rgba(127,127,127,0.08)' }}
                    content={(({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: { name: string; value: number } }> }) => {
                      const row = active ? payload?.[0]?.payload : undefined
                      if (!row) return null
                      return (
                        <div className="rounded-md border border-[var(--border-2)] bg-[var(--surface)] px-3 py-2 shadow-[var(--shadow-md)]">
                          <div className="text-[13px] font-semibold text-[var(--ink)]">{row.name}</div>
                          <div className="num text-[13px] text-[var(--accent)]">{formatValue(row.value, measure, 'tooltip', { domain: barDomain })}</div>
                          {(() => {
                            const q = barYear !== undefined ? qualityAt?.(row.name, barYear) : null
                            return q?.action === 'flag'
                              ? <div className="mt-0.5 flex max-w-[16rem] items-start gap-1 text-[11.5px] leading-snug text-[var(--ink-2)]"><SuspectMark text={q.text} size={12} decorative /><span>{q.text}</span></div>
                              : null
                          })()}
                          {barTotal ? <div className="num text-[11.5px] text-[var(--ink-2)]">{formatShare(row.value / barTotal)} of total</div> : null}
                        </div>
                      )
                    }) as never}
                  />
                  <Bar
                    dataKey="value"
                    radius={[0, 3, 3, 0]}
                    isAnimationActive={false}
                    onClick={(entry) => onSelectRegion(String((entry as { name?: unknown }).name))}
                    onMouseEnter={(entry) => hoverEnter(String((entry as { name?: unknown }).name), 'plot')}
                    onMouseLeave={(entry) => hoverLeave(String((entry as { name?: unknown }).name), 'plot')}
                    cursor="pointer"
                  >
                    {barRows.slice(0, MAX_BARS).map((row) => {
                      const isSelected = row.name === selectedKey
                      const isHovered = row.name === hoveredKey
                      return (
                        <Cell
                          key={row.name}
                          fill={isSelected ? 'var(--accent)' : isDark ? '#6b5440' : '#c9b49a'}
                          stroke={isSelected ? 'var(--accent)' : isHovered ? chrome.ink : 'none'}
                          strokeWidth={isHovered ? 1.5 : 1}
                        />
                      )
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </div>
    </Box>
  )
}
