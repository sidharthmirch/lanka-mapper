'use client'

import { useCallback, useId, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Box } from '@mui/material'
import {
  CartesianGrid,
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
import { summarizePlot, summarizeRanking, summarizeSlope, summarizeSpread, summarizeStack } from '@/lib/viewSummary'
import {
  defaultLensDecision,
  dodgeLabels,
  indexToBase,
  INDEXED_MEASURE,
  lensOptions,
  PLOT_LENS_LABELS,
  profilePlotData,
  resolvePlotLens,
  shortSeriesLabels,
  slopeEndpoints,
  slopePairs,
  stackLayout,
  stripColumns,
  type PlotLensId,
} from '@/lib/plotLens'
import { plotDecisionFor } from '@/lib/plotDecisions'
import LensSwitch from '@/components/tabs/lenses/LensSwitch'
import PlotRanked from '@/components/tabs/lenses/PlotRanked'
import PlotSlope from '@/components/tabs/lenses/PlotSlope'
import PlotStrip from '@/components/tabs/lenses/PlotStrip'
import PlotPanels from '@/components/tabs/lenses/PlotPanels'
import PlotGrid from '@/components/tabs/lenses/PlotGrid'
import PlotStack from '@/components/tabs/lenses/PlotStack'
import PlotIndexed from '@/components/tabs/lenses/PlotIndexed'
import { lensYear, useElementSize, type LensViewProps } from '@/components/tabs/lenses/lensShared'
import { orderSeriesByMagnitude } from '@/lib/seriesOrder'
import { sourceShortLabel } from '@/lib/sourceLabels'
import type { ValueQuality } from '@/lib/qualityRegister'
import { hoverEnter, hoverLeave, useHoveredRegion } from '@/store/hover'
import { useAppStore } from '@/store'
import SuspectMark from '@/components/ui/SuspectMark'
import { themeTokens } from '@/lib/themeTokens'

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
  /** Chosen lens (null = Auto: the lens the data defaults to, src/lib/plotLens.ts). */
  lens?: PlotLensId | null
  onLensChange?: (lens: PlotLensId | null) => void
}
/** The pointer picks the nearest line within this many pixels (D67). */
const NEAREST_LINE_PX = 28

type Row = Record<string, number | null>

/**
 * The dataset's own description, shown beside the chart: it carries the
 * boundary changes and enumeration gaps a bare line would read as a crash.
 */
function DatasetNote({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const long = text.length > 180
  return (
    <div className="mt-1 max-w-[78ch] text-s text-ink-2">
      <p className={open || !long ? '' : 'line-clamp-2'}>{text}</p>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="min-h-[28px] text-s font-semibold text-link underline underline-offset-[3px] hover:decoration-2"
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
 * marker on every observation. At most five lines are drawn, each in its own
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
  lens = null,
  onLensChange,
}: TimeSeriesChartProps) {
  const t = themeTokens(isDark)
  const chrome = {
    grid: t.rule,
    tick: t.ink2,
    ref: isDark ? SERIES_REFERENCE.dark : SERIES_REFERENCE.light,
    muted: isDark ? SERIES_MUTED.dark : SERIES_MUTED.light,
    ink: t.ink,
    bar: t.ruleStrong,
  }
  const palette = seriesPalette(isDark)
  const summaryId = useId()
  const [canvasRef, canvasSize, canvasEl] = useElementSize<HTMLDivElement>()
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

  // Which chart form: the decision layer reads the series in the window (docs/design/plot-lenses.md).
  const profile = useMemo(() => {
    const metricKey = metric ?? dataset?.defaultMetric ?? 'Value'
    const decision = dataset ? plotDecisionFor(dataset.id, metricKey, Object.keys(seriesData).length) : null
    return profilePlotData({ seriesData, level: dataset?.level ?? null, yearRange, decision })
  }, [seriesData, dataset, metric, yearRange])
  const options = useMemo(() => lensOptions(profile, measure), [profile, measure])
  const auto = useMemo(() => defaultLensDecision(profile, measure), [profile, measure])
  const resolved = useMemo(() => resolvePlotLens(lens, profile, measure), [lens, profile, measure])
  const shownLens = resolved.lens
  const plotMode: 'line' | 'lens' = shownLens === 'line' ? 'line' : 'lens'
  const lensYears = profile.years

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


  const unitCaption = measureUnitLabel(measure, 'axis')
  const tooltipUnit = measureUnitLabel(measure, 'table')
  const minYear = filteredYears[0]
  const maxYear = filteredYears[filteredYears.length - 1]
  const xTicks = minYear !== undefined && maxYear !== undefined ? yearTicks(minYear, maxYear) : []
  const markEveryPoint = needsObservationMarkers(filteredYears)
  // Direct labels at each line's last point (D27, D37, D50): every drawn line,
  // at most five, moved apart to at least 14px in pixel space.
  const narrowCanvas = canvasSize.width > 0 && canvasSize.width < 520
  const labelChars = narrowCanvas ? 10 : 16
  const lineMargin = useMemo(() => ({ left: 4, right: narrowCanvas ? 96 : 150, top: 18, bottom: 4 }), [narrowCanvas])
  const endLabels = useMemo(() => {
    const raw = rendered.flatMap((name) => {
      for (let i = lineRows.length - 1; i >= 0; i--) {
        const v = lineRows[i][name]
        if (typeof v === 'number') return [{ name, year: lineRows[i].year as number, value: v }]
      }
      return []
    })
    const lo = yScale.ticks[0]
    const hi = yScale.ticks[yScale.ticks.length - 1]
    const plotH = canvasSize.height - lineMargin.top - lineMargin.bottom - 30
    if (plotH <= 0 || hi <= lo) return raw.map((l) => ({ ...l, labelValue: l.value }))
    const toPx = (v: number) => lineMargin.top + ((hi - v) / (hi - lo)) * plotH
    const fromPx = (px: number) => hi - ((px - lineMargin.top) / plotH) * (hi - lo)
    const placed = dodgeLabels(raw.map((l) => toPx(l.value)), 14, lineMargin.top, lineMargin.top + plotH)
    return raw.map((l, i) => ({ ...l, labelValue: fromPx(placed[i]) }))
  }, [rendered, lineRows, yScale.ticks, canvasSize.height, lineMargin])

  const datasetName = dataset?.name ?? 'Dataset'
  const measureTitle = title ?? [datasetName, metric, unitCaption].filter(Boolean).join(', ')
  const provenance = [
    dataset ? sourceShortLabel(dataset.source) : null,
    secondarySource,
    metric,
  ].filter(Boolean).join(' · ')
  const allValues = useMemo(() => Object.values(seriesData).flatMap((v) => Object.values(v)).filter(Number.isFinite), [seriesData])
  const formatInline = useCallback(
    (v: number) => formatValue(v, measure, 'inline', { domain: plotMode === 'line' ? domainValues : allValues, withUnit: false }),
    [measure, plotMode, domainValues, allValues],
  )
  const shortLabels = useMemo(() => shortSeriesLabels(names), [names])
  const labelOf = useCallback((n: string) => shortLabels.get(n) ?? n, [shortLabels])
  const regionNoun = dataset?.level === 'district' ? 'districts' : dataset?.level === 'province' ? 'provinces' : 'series'
  const shownYear = lensYear(lensYears, currentYear)
  const slopeEnds = useMemo(() => (shownLens === 'slope' ? slopeEndpoints(seriesData, lensYears) : null), [shownLens, seriesData, lensYears])

  const changeBase = useAppStore((st) => st.changeBase)
  const summary = useMemo(() => {
    const first = lensYears[0]
    const last = lensYears[lensYears.length - 1]
    const across = (data: Record<string, Record<number, number>>, list: string[]) => list.map((name) => {
      const obs = lensYears.filter((yr) => Number.isFinite(data[name]?.[yr]))
      const at = (yr: number | undefined) => (yr === undefined ? null : { year: yr, value: data[name][yr] })
      return { name, first: at(obs[0]), last: at(obs[obs.length - 1]) }
    })
    if (shownLens === 'ranked') {
      if (shownYear === undefined) return ''
      const values = Object.entries(seriesData).flatMap(([name, v]) => (Number.isFinite(v[shownYear]) ? [{ name, value: v[shownYear] }] : []))
      return summarizeRanking({ measure: measureTitle, year: shownYear, values, expected: names.length, noun: regionNoun, format: formatInline })
    }
    if (shownLens === 'slope' && slopeEnds) {
      const s = slopePairs(seriesData, slopeEnds[0], slopeEnds[1])
      return summarizeSlope({ measure: measureTitle, from: s.from, to: s.to, rows: s.rows, missing: s.omitted.count, formatChange: (c) => formatValue(c, measure, 'delta', { domain: allValues }) })
    }
    if (shownLens === 'strip') {
      return summarizeSpread({ measure: measureTitle, noun: regionNoun, columns: stripColumns(seriesData, lensYears), format: formatInline })
    }
    if (shownLens === 'stacked' || shownLens === 'share') {
      const st = stackLayout(seriesData, lensYears, profile.parts, [], 'absolute')
      const y = st.years[st.years.length - 1]
      const top = y === undefined ? null : [...profile.parts].sort((a, b) => seriesData[b][y] - seriesData[a][y])[0]
      return summarizeStack({
        measure: measureTitle, years: st.years, totals: st.totals, skipped: st.skipped.length,
        largest: top && y !== undefined && st.totals[y] ? { name: top, share: seriesData[top][y] / st.totals[y] } : null,
        format: (v) => formatValue(v, measure, 'inline', { domain: allValues }), formatShare,
      })
    }
    if (shownLens === 'indexed') {
      const ix = indexToBase(seriesData, rendered, lensYears, changeBase)
      if (!ix || first === undefined || last === undefined) return ''
      return summarizePlot({
        measure: `${measureTitle}, indexed to ${ix.baseYear} = 100`, window: [first, last], selectedCount: rendered.length,
        format: (v) => formatValue(v, INDEXED_MEASURE, 'table'),
        series: across(ix.values, Object.keys(ix.values)),
      })
    }
    if (shownLens === 'heatmap' || shownLens === 'small-multiples') {
      if (first === undefined || last === undefined) return ''
      return summarizePlot({ measure: measureTitle, window: [first, last], selectedCount: names.length, format: formatInline, series: across(seriesData, orderSeriesByMagnitude(seriesData, names)) })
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
  }, [shownLens, shownYear, slopeEnds, lensYears, profile.parts, allValues, measure, regionNoun, names, measureTitle, minYear, maxYear, effectiveNames.length, formatInline, rendered, filteredYears, seriesData, changeBase])

  /** Nearest drawn line to the pointer at the hovered year (D67): pixel distance within the plot area. */
  const handleLineHover = (state: { activeLabel?: unknown } | null, event?: ReactMouseEvent<SVGGraphicsElement>) => {
    const year = Number(state?.activeLabel)
    const grid = canvasEl?.querySelector('.recharts-cartesian-grid')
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
        <div className="max-w-sm rounded border border-rule bg-surface px-5 py-4 text-center">
          <p className="text-m font-semibold text-ink">No time series for {datasetName}</p>
          <p className="mt-1 text-s text-ink-2">This dataset has one snapshot. The Map and Table tabs show it.</p>
          <div className="mt-3 flex justify-center gap-2">
            {dataset?.hasGeo && <button type="button" onClick={() => onOpenTab('map')} className="min-h-[30px] rounded border border-rule-strong bg-surface px-2.5 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule">Show on map</button>}
            <button type="button" onClick={() => onOpenTab('table')} className="min-h-[30px] rounded border border-rule-strong bg-surface px-2.5 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule">View table</button>
          </div>
        </div>
      </Box>
    )
  }

  const lensProps: LensViewProps = {
    seriesData,
    years: lensYears,
    measure,
    profile,
    picked: rendered,
    colorOf,
    selectedKey,
    compared,
    hoveredKey,
    currentYear,
    onSelectRegion,
    onYearChange,
    isDark,
    summaryId,
    title: measureTitle,
    labelOf,
  }

  const axisTick = { fontSize: 12, fill: chrome.tick }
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
      <div className="min-w-[13rem] rounded border border-ink bg-surface px-3 py-2 shadow-float">
        <div className="mb-1 flex items-baseline justify-between gap-4">
          <span className="num text-m font-bold text-ink">{String(label)}</span>
          {tooltipUnit && <span className="unit">{tooltipUnit}</span>}
        </div>
        <table className="w-full text-s">
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className={r.name === selectedKey || r.name === hoveredKey ? 'font-semibold text-ink' : 'text-ink-2'}>
                <td className="py-px pr-3">
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorOf.get(r.name) }} />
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
          <p className="mt-1 max-w-[16rem] text-s text-ink-3">
            No value in {String(label)}: {missing.slice(0, 4).join(', ')}{missing.length > 4 ? ` and ${missing.length - 4} more` : ''}. See the dataset note.
          </p>
        )}
        {[...suspect, ...withheld].slice(0, 3).map((x) => (
          <p key={x.name} className="mt-1 max-w-[16rem] text-s text-ink-2">
            {x.name}: {x.text}
          </p>
        ))}
        <p className="mt-1 text-s text-ink-3">Click to move the year here</p>
      </div>
    )
  }

  const headerTitle = (
    <div className="min-w-0">
      {/* The rail already names the dataset; the card heads with what is plotted, over which years. */}
      <h2 data-testid="plot-subtitle" className="font-semi text-m font-bold text-ink">
        {measureTitle}
        {shownLens === 'ranked'
          ? (shownYear !== undefined ? `, ${shownYear}` : '')
          : shownLens === 'slope' && slopeEnds
            ? `, ${slopeEnds[0]} and ${slopeEnds[1]}`
            : lensYears.length ? `, ${lensYears[0]}–${lensYears[lensYears.length - 1]}` : ''}
      </h2>
      <p className="text-s text-ink-3">
        {provenance}
        {dataset?.citation && (
          <>
            {' · '}
            {dataset.citationUrl
              ? <a href={dataset.citationUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-link underline hover:decoration-2">Cite source<span className="sr-only"> (opens in a new tab)</span></a>
              : <span>{dataset.citation}</span>}
          </>
        )}
      </p>
      {dataset?.description && <DatasetNote text={dataset.description} />}
    </div>
  )

  return (
    <Box className="h-full overflow-y-auto p-2 sm:p-3">
      <div className="mx-auto flex min-h-full max-w-[1200px] sm:min-h-[460px] sm:h-full flex-col rounded border border-rule bg-surface p-3 sm:p-4 [&_.recharts-text]:[font-variant-numeric:tabular-nums_lining-nums]">
        <header className="mb-2 flex flex-wrap items-start justify-between gap-3">
          {headerTitle}
          <nav aria-label="Related views" className="flex flex-wrap gap-1.5">
            {dataset?.hasGeo && <button type="button" onClick={() => onOpenTab('map')} className="min-h-[30px] rounded border border-rule-strong bg-surface px-2.5 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule">Show on map</button>}
            <button type="button" onClick={() => onOpenTab('table')} className="min-h-[30px] rounded border border-rule-strong bg-surface px-2.5 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule">View table</button>
            <button type="button" onClick={() => onOpenTab('sources')} className="min-h-[30px] rounded border border-rule-strong bg-surface px-2.5 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule">View source</button>
          </nav>
        </header>
        <p id={summaryId} data-testid="view-summary" className="sr-only">{summary}</p>
        <LensSwitch
          options={options}
          chosen={lens}
          autoLens={auto.lens}
          autoReason={auto.reason}
          shown={shownLens}
          shownReason={lens === null || resolved.fellBack ? auto.reason : resolved.reason}
          fallbackNote={resolved.fellBack && lens ? `${PLOT_LENS_LABELS[lens]} isn’t available here: ${resolved.reason}` : null}
          onChange={(next) => onLensChange?.(next)}
        />

        {plotMode === 'line' && (
          <>
            {effectiveNames.length === 0 ? (
              <div className="flex min-h-[320px] flex-1 items-center justify-center rounded border border-dashed border-rule-strong bg-fill px-6 text-center">
                <div>
                  <p className="text-m font-semibold text-ink">No series selected</p>
                  <p className="mt-1 text-s text-ink-2">Pick series in the inspector, or select a region on the map.</p>
                </div>
              </div>
            ) : (
              <>
                <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="unit">{unitCaption || 'value'}</span>
                    {fittedAxis && (
                      <span data-testid="plot-axis-note" className="text-s text-ink-2">
                        Axis starts at {formatValue(yScale.ticks[0], measure, 'axis', { step: yScale.step, domain: yScale.ticks })}, not zero, to show change
                      </span>
                    )}
                  </span>
                  <span className="text-s text-ink-3">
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
                      margin={lineMargin}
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
                        padding={{ left: 12 }}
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
                          label={{ value: String(currentYear), position: currentYear === minYear ? 'insideTopLeft' : 'top', fill: chrome.ref, fontSize: 12, fontWeight: 700 }}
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
                          stroke="var(--warn)"
                          strokeWidth={1.5}
                          ifOverflow="visible"
                        />
                      ))}
                      {endLabels.map((l) => (
                        <ReferenceDot
                          key={`label-${l.name}`}
                          x={maxYear ?? l.year}
                          y={l.labelValue}
                          r={0}
                          ifOverflow="visible"
                          label={{
                            value: `${labelOf(l.name).length > labelChars ? `${labelOf(l.name).slice(0, labelChars - 1)}…` : labelOf(l.name)} ${formatValue(l.value, measure, 'inline', { withUnit: false, domain: domainValues })}`,
                            position: 'right',
                            offset: 8,
                            fill: chrome.ink,
                            fontSize: 12,
                            fontWeight: l.name === selectedKey ? 700 : 400,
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
                          className={`flex min-h-[30px] items-center gap-1.5 rounded border px-2 text-s active:bg-rule ${
                            isSelected
                              ? 'border-plate-edge bg-plate font-bold text-plate-ink'
                              : isCompared
                                ? 'border-dashed border-ink bg-surface text-ink hover:bg-fill'
                                : isHovered
                                  ? 'border-ink bg-fill text-ink'
                                  : `border-rule bg-surface hover:border-ink hover:bg-fill ${emphasis ? 'text-ink-3' : 'text-ink-2'}`
                          }`}
                        >
                          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full border border-surface" style={{ background: dim ? chrome.muted : colorOf.get(name) }} />
                          <span>{name}</span>
                          {latest !== undefined && (
                            <span className={`num ${isSelected ? 'text-plate-ink' : 'text-ink-3'}`}>{formatValue(seriesData[name][latest], measure, 'inline', { withUnit: false, domain: domainValues })}</span>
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

        {plotMode === 'lens' && (
          <div className="flex min-h-0 flex-1 flex-col" data-lens={shownLens}>
            {shownLens === 'ranked' && <PlotRanked {...lensProps} />}
            {shownLens === 'slope' && <PlotSlope {...lensProps} />}
            {shownLens === 'strip' && <PlotStrip {...lensProps} />}
            {shownLens === 'small-multiples' && <PlotPanels {...lensProps} />}
            {shownLens === 'heatmap' && <PlotGrid {...lensProps} />}
            {shownLens === 'stacked' && <PlotStack {...lensProps} mode="absolute" />}
            {shownLens === 'share' && <PlotStack {...lensProps} mode="share" />}
            {shownLens === 'indexed' && <PlotIndexed {...lensProps} />}
          </div>
        )}
      </div>
    </Box>
  )
}
