'use client'

import { useMemo, useState } from 'react'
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
import { getSeriesColors } from '@/lib/uiThemePresets'
import { orderSeriesByMagnitude } from '@/lib/seriesOrder'
import { sourceShortLabel } from '@/lib/sourceLabels'

interface TimeSeriesChartProps {
  years: number[]
  seriesData: Record<string, Record<number, number>>
  dataset: DatasetManifestEntry | null
  measure: MeasureSpec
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
}

const MAX_PLOT_LINES = 12
const MAX_BARS = 30
/** Above this many points a series reads as a line; below it, every observation gets a marker. */
const MARKER_POINT_LIMIT = 40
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
 * are straight between observations (a curve would invent values). Sparse
 * series get a marker on every observation. The selected region leads, the
 * rest step back, and the shared year is drawn as a reference line.
 */
export default function TimeSeriesChart({
  years,
  seriesData,
  dataset,
  measure,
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
}: TimeSeriesChartProps) {
  const chrome = isDark
    ? { grid: '#2a322b', tick: '#abb1a2', surface: '#161b18', ref: '#e07d54' }
    : { grid: '#e2dacb', tick: '#5e574b', surface: '#fdfbf6', ref: '#b45830' }
  const palette = getSeriesColors(isDark)
  const sortedYears = useMemo(() => [...years].sort((a, b) => a - b), [years])
  const names = useMemo(() => Object.keys(seriesData), [seriesData])
  const lowerToName = useMemo(() => new Map(names.map((n) => [n.toLowerCase(), n])), [names])
  const selectedKey = selectedRegion ? lowerToName.get(selectedRegion.toLowerCase()) ?? null : null
  const compared = useMemo(
    () => new Set(comparisonRegions.map((r) => lowerToName.get(r.toLowerCase())).filter((n): n is string => Boolean(n))),
    [comparisonRegions, lowerToName],
  )
  const plotMode: 'line' | 'bar' = sortedYears.length > 1 ? 'line' : 'bar'

  const effectiveNames = useMemo(() => selectedSeries.filter((n) => n in seriesData), [selectedSeries, seriesData])
  const ordered = useMemo(() => orderSeriesByMagnitude(seriesData, effectiveNames), [seriesData, effectiveNames])
  // The selected and pinned regions are always drawn, even past the line cap.
  const rendered = useMemo(() => {
    const must = ordered.filter((n) => n === selectedKey || compared.has(n))
    const rest = ordered.filter((n) => !must.includes(n))
    return [...must, ...rest].slice(0, Math.max(MAX_PLOT_LINES, must.length))
  }, [ordered, selectedKey, compared])
  const colorOf = useMemo(() => {
    // Colour follows magnitude order so a series keeps its swatch in the picker.
    const map = new Map<string, string>()
    ordered.forEach((n, i) => map.set(n, palette[i % palette.length]))
    return map
  }, [ordered, palette])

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
    return niceTicks(lo, hi, 5, measure.additive && lo >= 0)
  }, [domainValues, measure.additive])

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
  const sparse = filteredYears.length <= MARKER_POINT_LIMIT
  const emphasis = Boolean(selectedKey) || compared.size > 0
  const selectedLast = useMemo(() => {
    if (!selectedKey) return null
    for (let i = lineRows.length - 1; i >= 0; i--) {
      const v = lineRows[i][selectedKey]
      if (typeof v === 'number') return { year: lineRows[i].year as number, value: v }
    }
    return null
  }, [lineRows, selectedKey])

  const datasetName = dataset?.name ?? 'Dataset'
  const provenance = [
    dataset ? sourceShortLabel(dataset.source) : null,
    secondarySource,
    metric,
  ].filter(Boolean).join(' · ')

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
    const missing = yearRow ? rendered.filter((name) => yearRow[name] === null) : []
    return (
      <div className="min-w-[13rem] rounded-md border border-[var(--border-2)] bg-[var(--surface)] px-3 py-2 shadow-[var(--shadow-md)]">
        <div className="mb-1 flex items-baseline justify-between gap-4">
          <span className="num text-[13px] font-semibold text-[var(--ink)]">{String(label)}</span>
          {tooltipUnit && <span className="unit">{tooltipUnit}</span>}
        </div>
        <table className="w-full text-[12px]">
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className={r.name === selectedKey ? 'font-semibold text-[var(--ink)]' : 'text-[var(--ink-2)]'}>
                <td className="py-px pr-3">
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: colorOf.get(r.name) }} />
                    <span className="max-w-[11rem] truncate">{r.name}</span>
                  </span>
                </td>
                <td className="num py-px text-right">{formatValue(r.value, measure, 'table', { domain: domainValues })}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {missing.length > 0 && (
          <p className="mt-1 max-w-[16rem] text-[11.5px] leading-snug text-[var(--ink-3)]">
            No value in {String(label)}: {missing.slice(0, 4).join(', ')}{missing.length > 4 ? ` and ${missing.length - 4} more` : ''}. See the dataset note.
          </p>
        )}
        <p className="mt-1 text-[11px] text-[var(--ink-3)]">Click to move the year here</p>
      </div>
    )
  }

  return (
    <Box className="h-full overflow-y-auto p-3 sm:p-4">
      <div className="mx-auto flex h-full min-h-[460px] max-w-[1200px] flex-col rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
        <header className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold text-[var(--ink)]" title={datasetName}>{datasetName}</h2>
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
          <nav aria-label="Related views" className="flex flex-wrap gap-1.5">
            {dataset?.hasGeo && <button type="button" onClick={() => onOpenTab('map')} className="min-h-[30px] rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]">Show on map</button>}
            <button type="button" onClick={() => onOpenTab('table')} className="min-h-[30px] rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]">View table</button>
            <button type="button" onClick={() => onOpenTab('sources')} className="min-h-[30px] rounded-md border border-[var(--border-2)] px-2.5 text-[12px] font-semibold text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]">View source</button>
          </nav>
        </header>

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
                <div className="mb-1 flex items-baseline justify-between gap-3">
                  <span className="unit">{unitCaption || 'value'}</span>
                  <span className="text-[11.5px] text-[var(--ink-3)]">
                    {filteredYears.length} observation{filteredYears.length === 1 ? '' : 's'}, {minYear}–{maxYear}
                    {ordered.length > rendered.length ? ` · ${rendered.length} of ${ordered.length} selected series drawn` : ''}
                  </span>
                </div>
                <div className="min-h-[280px] flex-1" data-testid="plot-canvas">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={lineRows}
                      margin={{ left: 4, right: 24, top: 18, bottom: 4 }}
                      onClick={(state) => {
                        const label = Number((state as { activeLabel?: unknown } | null)?.activeLabel)
                        if (Number.isFinite(label)) onYearChange(nearestYear(sortedYears, label))
                      }}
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
                          label={{ value: String(currentYear), position: 'top', fill: chrome.ref, fontSize: 11, fontFamily: MONO }}
                        />
                      )}
                      {rendered.map((name) => {
                        const isSelected = name === selectedKey
                        const isCompared = compared.has(name)
                        const dim = emphasis && !isSelected && !isCompared
                        const color = colorOf.get(name)
                        return (
                          <Line
                            key={name}
                            dataKey={name}
                            type="linear"
                            stroke={color}
                            strokeWidth={isSelected ? 3 : isCompared ? 2.25 : dim ? 1.25 : 2}
                            strokeOpacity={dim ? 0.42 : 1}
                            strokeDasharray={isCompared ? '6 3' : undefined}
                            dot={sparse ? { r: isSelected ? 3.5 : 2.25, strokeWidth: 0, fill: color, fillOpacity: dim ? 0.42 : 1 } : false}
                            activeDot={{ r: isSelected ? 5 : 4, onClick: () => onSelectRegion(name), style: { cursor: 'pointer' } }}
                            connectNulls={false}
                            isAnimationActive={false}
                          />
                        )
                      })}
                      {selectedKey && selectedLast && (
                        <ReferenceDot
                          x={selectedLast.year}
                          y={selectedLast.value}
                          r={0}
                          label={{
                            value: `${selectedKey} ${formatValue(selectedLast.value, measure, 'inline', { withUnit: false })}`,
                            position: 'top',
                            offset: 12,
                            textAnchor: 'end',
                            fill: isDark ? '#ece6db' : '#22201c',
                            fontSize: 12,
                            fontWeight: 600,
                            fontFamily: MONO,
                          }}
                        />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <ul aria-label="Plotted series. Select one to select it on the map." className="mt-2 flex flex-wrap gap-1.5">
                  {rendered.map((name) => {
                    const isSelected = name === selectedKey
                    const isCompared = compared.has(name)
                    const latest = [...filteredYears].reverse().find((y) => Number.isFinite(seriesData[name]?.[y]))
                    return (
                      <li key={name}>
                        <button
                          type="button"
                          onClick={() => onSelectRegion(name)}
                          aria-pressed={isSelected}
                          className={`flex min-h-[30px] items-center gap-1.5 rounded-md border px-2 text-[12px] transition-colors ${
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--ink)]'
                              : isCompared
                                ? 'border-dashed border-[var(--accent)] text-[var(--ink)]'
                                : `border-[var(--border)] hover:border-[var(--border-2)] ${emphasis ? 'text-[var(--ink-3)]' : 'text-[var(--ink-2)]'}`
                          }`}
                        >
                          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: colorOf.get(name) }} />
                          <span>{name}</span>
                          {latest !== undefined && (
                            <span className="num text-[11px] text-[var(--ink-3)]">{formatValue(seriesData[name][latest], measure, 'inline', { withUnit: false })}</span>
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
              {barRows.length > MAX_BARS && <span className="text-[11.5px] text-[var(--ink-3)]">Top {MAX_BARS} of {barRows.length}</span>}
            </div>
            <div className="min-h-[280px] flex-1" data-testid="plot-canvas">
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
                          {barTotal ? <div className="num text-[11.5px] text-[var(--ink-2)]">{formatShare(row.value / barTotal)} of total</div> : null}
                        </div>
                      )
                    }) as never}
                  />
                  <Bar dataKey="value" radius={[0, 3, 3, 0]} isAnimationActive={false} onClick={(entry) => onSelectRegion(String((entry as { name?: unknown }).name))} cursor="pointer">
                    {barRows.slice(0, MAX_BARS).map((row) => (
                      <Cell
                        key={row.name}
                        fill={row.name === selectedKey ? chrome.ref : isDark ? '#6b5440' : '#c9b49a'}
                        stroke={row.name === selectedKey ? chrome.ref : 'none'}
                      />
                    ))}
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
