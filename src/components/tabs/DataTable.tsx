'use client'

import { Fragment, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Box, TextField, useMediaQuery } from '@mui/material'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { YearBar } from '@/components/ui/YearControls'
import { yearSpan } from '@/lib/timelineLabels'
import { personWording, seriesValues } from '@/lib/displayedValues'
import { onRadioGroupKeyDown } from '@/lib/radioGroupKeys'
import ChangeBaseSelect from '@/components/ui/ChangeBaseSelect'
import type { AppTab, DatasetManifestEntry, MeasureSpec, TabularData } from '@/types'
import { changeColor, changeScaleMax, changeToneOf } from '@/lib/changeTone'
import type { RegionModel, RegionRow } from '@/lib/regionModel'
import type { ValueQuality } from '@/lib/qualityRegister'
import SuspectMark, { WithheldLine } from '@/components/ui/SuspectMark'
import { summarizeRanking } from '@/lib/viewSummary'
import { hoverEnter, hoverLeave, useHoveredElsewhere } from '@/store/hover'
import {
  formatCount,
  formatRelativeChange,
  formatShare,
  formatValue,
  measureUnitLabel,
  MISSING_VALUE,
} from '@/lib/formatDataValue'

interface DataTableProps {
  tableData: TabularData | null
  model: RegionModel | null
  measure: MeasureSpec
  dataset: DatasetManifestEntry | null
  year: number
  years: number[]
  /** Every year's values, so decimals and column widths hold still while the year steps. */
  valueSeries?: Record<string, Record<number, number>>
  selectedRegion: string | null
  comparisonRegions: string[]
  onSelectRegion: (name: string) => void
  /** Shift+click on a row pins or unpins it for comparison. */
  onTogglePin?: (name: string) => void
  onYearChange: (year: number) => void
  onOpenTab: (tab: AppTab) => void
  loading: boolean
  /** Flag / withhold from the data-quality register for a region (and metric column) in this year. */
  qualityAt?: (region: string, metric?: string) => ValueQuality | null
  /** The map's rate (published value over a denominator), shown beside the published value with the denominator named. */
  rate?: {
    model: RegionModel
    measure: MeasureSpec
    /** "per 100,000 residents". */
    label: string
    /** "Population: 2012 census". */
    denominator: string | null
    /** The rate in every year, for the same reason as `valueSeries`. */
    series?: Record<string, Record<number, number>>
  } | null
}

type SortKey = 'rank' | 'name' | 'province' | 'value' | 'share' | 'change' | 'rate'

const toneOf = (row: RegionRow, measure: MeasureSpec): number | null => changeToneOf(row.value, row.previous?.value, measure.kind)

interface ProvinceGroup {
  province: string
  rows: RegionRow[]
  /** Sum for additive measures, unweighted mean otherwise. */
  value: number
  share: number | null
}
type View = 'regions' | 'years' | 'source'

const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : many}`

type YearSortKey = 'year' | 'change' | `series:${string}`

/**
 * A national series as year by value: one row per year, newest first, and for
 * a single series the change from the previous observation. Every column sorts;
 * a click on a row moves the shared year there.
 */
function NationalYearTable({ series, measure, year, onYearChange }: {
  series: Record<string, Record<number, number>>
  measure: MeasureSpec
  year: number
  onYearChange: (year: number) => void
}) {
  const names = useMemo(() => Object.keys(series), [series])
  const one = names.length === 1 ? names[0] : null
  const [sort, setSort] = useState<{ key: YearSortKey; dir: 'asc' | 'desc' }>({ key: 'year', dir: 'desc' })
  const rows = useMemo(() => {
    const years = Array.from(new Set(names.flatMap((n) => Object.keys(series[n]).map(Number)))).filter(Number.isFinite).sort((a, b) => a - b)
    const out = years.map((y, i) => {
      const values = Object.fromEntries(names.map((n) => [n, Number.isFinite(series[n][y]) ? series[n][y] : null])) as Record<string, number | null>
      let previous: { year: number; value: number } | null = null
      if (one && values[one] !== null) {
        for (let j = i - 1; j >= 0; j--) {
          const v = series[one][years[j]]
          if (Number.isFinite(v)) { previous = { year: years[j], value: v }; break }
        }
      }
      return { year: y, values, previous }
    })
    const dir = sort.dir === 'asc' ? 1 : -1
    const changeOf = (r: (typeof out)[number]) => (one && r.previous && r.values[one] !== null ? (r.values[one] as number) - r.previous.value : -Infinity)
    return out.sort((a, b) => {
      if (sort.key === 'year') return (a.year - b.year) * dir
      if (sort.key === 'change') return (changeOf(a) - changeOf(b)) * dir || b.year - a.year
      const n = sort.key.slice('series:'.length)
      return ((a.values[n] ?? -Infinity) - (b.values[n] ?? -Infinity)) * dir || b.year - a.year
    })
  }, [names, series, one, sort])
  const domain = useMemo(() => seriesValues(series), [series])
  const changeDomain = useMemo(() => rows.flatMap((r) => (one && r.previous && r.values[one] !== null ? [(r.values[one] as number) - r.previous.value] : [])), [rows, one])
  const toneMax = useMemo(() => changeScaleMax(rows.flatMap((r) => {
    const t = one && r.previous ? changeToneOf(r.values[one] as number, r.previous.value, measure.kind) : null
    return t !== null && Number.isFinite(t) ? [t] : []
  })), [rows, one, measure.kind])
  const toggle = (key: YearSortKey) => setSort((c) => (c.key === key ? { key, dir: c.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }))
  const header = (key: YearSortKey, label: ReactNode, align: 'left' | 'right' = 'right') => (
    <th scope="col" aria-sort={sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={`border-b border-ink px-2 py-1.5 sm:px-3 ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <button type="button" onClick={() => toggle(key)} className={`label inline-flex min-h-[24px] items-center gap-1 ${sort.key === key ? 'is-sorted' : ''} ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        <span>{label}</span>
        <span aria-hidden className="inline-flex w-3">
          {sort.key === key ? (sort.dir === 'asc' ? <ArrowUpwardIcon sx={{ fontSize: 13 }} /> : <ArrowDownwardIcon sx={{ fontSize: 13 }} />) : null}
        </span>
      </button>
    </th>
  )
  return (
    <div className="min-h-0 flex-1 overflow-auto rounded border border-rule" data-testid="year-table">
      <table className="w-full border-collapse text-m" aria-label="Values by year">
        <thead className="table-head sticky top-0 z-10">
          <tr>
            {header('year', 'Year', 'left')}
            {names.map((n) => (
              <Fragment key={n}>{header(`series:${n}`, one ? 'Value' : n)}</Fragment>
            ))}
            {one && header('change', 'Change from previous year')}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const current = r.year === year
            const tone = one && r.previous && r.values[one] !== null ? changeToneOf(r.values[one] as number, r.previous.value, measure.kind) : null
            return (
              <tr
                key={r.year}
                aria-selected={current}
                onClick={() => onYearChange(r.year)}
                className={`cursor-pointer border-t border-rule ${current ? 'bg-plate/20' : 'hover:bg-fill'}`}
                style={{ height: DESKTOP_ROW_HEIGHT }}
              >
                <td className="px-2 sm:px-3">
                  <button type="button" onClick={(e) => { e.stopPropagation(); onYearChange(r.year) }} className="num text-left text-ink hover:underline">
                    {current ? <span className="plate plate-current">{r.year}</span> : r.year}
                    {current && <span className="sr-only"> (current year)</span>}
                  </button>
                </td>
                {names.map((n) => (
                  <td key={n} className={`num px-2 text-right sm:px-3 ${current ? 'font-bold text-ink' : 'text-ink'}`}>
                    {r.values[n] === null ? <span className="text-ink-3">{MISSING_VALUE}</span> : formatValue(r.values[n], measure, 'table', { domain })}
                  </td>
                ))}
                {one && (
                  <td className="num px-2 text-right font-semibold sm:px-3" style={{ color: tone === null ? undefined : changeColor(tone, toneMax) }}>
                    {r.previous && r.values[one] !== null ? (
                      <>
                        {formatValue((r.values[one] as number) - r.previous.value, measure, 'delta', { domain: changeDomain })}
                        {measure.kind !== 'percent' && r.previous.value !== 0 && (
                          <span className="ml-2 inline-block w-16 font-normal">{formatRelativeChange((r.values[one] as number) / r.previous.value - 1)}</span>
                        )}
                      </>
                    ) : (
                      <span className="font-normal text-ink-3" aria-label="no earlier observation">{MISSING_VALUE}</span>
                    )}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

const DESKTOP_ROW_HEIGHT = 32
const ROW_OVERSCAN = 8
const MOBILE_PAGE_SIZE = 50
/** Raw source cells are formatted as plain magnitudes at their published precision. */
const RAW_MEASURE: MeasureSpec = { kind: 'quantity', unit: '', scale: 1, additive: true }

function numericCell(cell: unknown): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null
  if (typeof cell !== 'string') return null
  const t = cell.trim().replace(/,/g, '')
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null
  return Number(t)
}

/** All values of a region × year series, or the fallback when there is no series. */
function pooledValues(series: Record<string, Record<number, number>> | undefined, fallback: number[]): number[] {
  const values = series ? seriesValues(series) : []
  return values.length > 0 ? values : fallback
}

/** Every change between a region's consecutive observations. */
function pooledChanges(series: Record<string, Record<number, number>> | undefined, fallback: number[]): number[] {
  const changes: number[] = []
  for (const byYear of Object.values(series ?? {})) {
    const ordered = Object.entries(byYear).map(([y, v]) => [Number(y), v] as const).filter(([, v]) => Number.isFinite(v)).sort((a, b) => a[0] - b[0])
    for (let i = 1; i < ordered.length; i++) changes.push(ordered[i][1] - ordered[i - 1][1])
  }
  return changes.length > 0 ? changes : fallback
}

/**
 * Answers "how do the regions compare this year?": ranked rows, unit once in the header, full-precision
 * figures sharing decimals, share of total (additive measures) and change since the previous observation.
 * Year and selection are shared with the map and plots; published rows are one toggle away.
 */
export default function DataTable({
  tableData,
  model,
  measure,
  dataset,
  year,
  years,
  valueSeries,
  selectedRegion,
  comparisonRegions,
  onSelectRegion,
  onTogglePin,
  onYearChange,
  onOpenTab,
  loading,
  qualityAt,
  rate = null,
}: DataTableProps) {
  // Null until the analyst picks a view: the region table leads whenever regions exist.
  const [view, setView] = useState<View | null>(null)
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'rank', dir: 'asc' })
  const isMobile = useMediaQuery('(max-width: 599px)')
  const selectedRowRef = useRef<HTMLTableRowElement | null>(null)
  const summaryId = useId()
  const hoveredElsewhere = useHoveredElsewhere('table')

  // A national series reads year by value; its published rows are one toggle away, as for regions.
  const nationalSeries = !model && dataset?.level === 'national' && valueSeries && Object.keys(valueSeries).length > 0 ? valueSeries : null
  const leadView: View | null = model ? 'regions' : nationalSeries ? 'years' : null
  const effectiveView: View = leadView ? (view === 'source' ? 'source' : leadView) : 'source'
  const unit = measureUnitLabel(measure, 'table')
  // The rate column carries its unit, in the map's words: money reads "Rs/person", never a bare "per resident" beside "Rs Mn".
  const rateLabel = rate ? (rate.measure.kind === 'currency' ? measureUnitLabel(rate.measure, 'table') : personWording(rate.label)) : null
  const noun = model?.level === 'province' ? 'province' : 'district'
  const compared = useMemo(() => new Set(comparisonRegions.map((r) => r.toLowerCase())), [comparisonRegions])
  // A time series keeps its change column in every year (dashes in the first), so no column appears or vanishes on a step.
  const hasChange = years.length > 1 || Boolean(model?.rows.some((r) => r.previous))
  const prevYears = new Set(model?.rows.map((r) => r.previous?.year).filter((y): y is number => y !== undefined))
  const changeHeader = prevYears.size === 1 ? `Change since ${Array.from(prevYears)[0]}` : 'Change since previous'
  // Decimals come from every year, not just this one, so a step never adds or drops a digit.
  const valueDomain = useMemo(() => pooledValues(valueSeries, model?.domain ?? []), [valueSeries, model])
  const rateDomain = useMemo(() => pooledValues(rate?.series, rate?.model.domain ?? []), [rate])
  const changeDomain = useMemo(
    () => pooledChanges(valueSeries, (model?.rows ?? []).flatMap((r) => (r.previous ? [r.value - r.previous.value] : []))),
    [valueSeries, model],
  )
  const toneMax = useMemo(
    () => changeScaleMax((model?.rows ?? []).map((r) => toneOf(r, measure)).filter((v): v is number => v !== null && Number.isFinite(v))),
    [model, measure],
  )
  // District tables can be read by province: sorting on Province groups the rows under a subtotal.
  const canGroup = noun === 'district' && Boolean(model?.rows.some((r) => r.province))
  const grouped = canGroup && sort.key === 'province'
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const showProvinceColumn = canGroup && !isMobile

  const regionRows = useMemo(() => {
    if (!model) return []
    const q = deferredQuery.trim().toLowerCase()
    const rows = q ? model.rows.filter((r) => r.name.toLowerCase().includes(q) || (r.province ?? '').toLowerCase().includes(q)) : [...model.rows]
    const dir = sort.dir === 'asc' ? 1 : -1
    const changeOf = (r: RegionRow) => (r.previous ? r.value - r.previous.value : -Infinity)
    const rateOf = (r: RegionRow) => rate?.model.byName.get(r.name.toLowerCase())?.value ?? -Infinity
    // Rank follows the rate when one is shown, so the table agrees with the map.
    const rankOf = (r: RegionRow) => (rate ? rate.model.byName.get(r.name.toLowerCase())?.rank ?? Infinity : r.rank)
    rows.sort((a, b) => {
      if (sort.key === 'name') return a.name.localeCompare(b.name) * dir
      // Grouped: provinces in name order, each province's districts by # within it.
      if (sort.key === 'province') return (a.province ?? '').localeCompare(b.province ?? '') * dir || rankOf(a) - rankOf(b)
      if (sort.key === 'value') return (a.value - b.value) * dir || a.name.localeCompare(b.name)
      if (sort.key === 'rate') return (rateOf(a) - rateOf(b)) * dir || a.name.localeCompare(b.name)
      if (sort.key === 'share') return ((a.share ?? 0) - (b.share ?? 0)) * dir
      if (sort.key === 'change') return (changeOf(a) - changeOf(b)) * dir
      return (rankOf(a) - rankOf(b)) * dir || a.name.localeCompare(b.name)
    })
    return rows
  }, [model, deferredQuery, sort, rate])

  const groups = useMemo<ProvinceGroup[]>(() => {
    if (!grouped || !model) return []
    const byProvince = new Map<string, RegionRow[]>()
    for (const row of regionRows) {
      const key = row.province ?? 'Unassigned'
      byProvince.set(key, [...(byProvince.get(key) ?? []), row])
    }
    return Array.from(byProvince, ([province, rows]) => {
      const sum = rows.reduce((acc, r) => acc + r.value, 0)
      const additive = model.total !== null
      return {
        province,
        rows,
        value: additive ? sum : sum / rows.length,
        share: additive && model.total ? sum / model.total : null,
      }
    })
  }, [grouped, model, regionRows])

  // Keep the shared selection in view when it changes from the map or plot.
  useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [selectedRegion, effectiveView])

  const toggleSort = (key: SortKey) => {
    setSort((current) => current.key === key
      ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
      : { key, dir: key === 'name' || key === 'rank' || key === 'province' ? 'asc' : 'desc' })
  }
  // "#" ranks by this column (the rate when one is shown), so ranking by # marks it as the sorted column.
  const rankedKey: SortKey = rate ? 'rate' : 'value'
  /** The column the rows are ordered by, and which way its values run (rank ascending = values descending). */
  const sortedBy: { key: SortKey; dir: 'asc' | 'desc' } = sort.key === 'rank'
    ? { key: rankedKey, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
    : sort
  const ariaSort = (key: SortKey): 'ascending' | 'descending' | 'none' => (sortedBy.key === key ? (sortedBy.dir === 'asc' ? 'ascending' : 'descending') : 'none')

  const sortHeader = (key: SortKey, label: ReactNode, align: 'left' | 'right' = 'right', title?: string) => (
    <th scope="col" aria-sort={ariaSort(key)} className={`border-b border-ink py-1.5 sm:px-3 ${isMobile ? 'px-1' : 'px-2'} ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <button type="button" title={title} onClick={() => toggleSort(key)} className={`label inline-flex min-h-[24px] items-center gap-1 ${sortedBy.key === key ? 'is-sorted' : ''} ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        <span>{label}</span>
        <span aria-hidden className="inline-flex w-3">
          {sortedBy.key === key ? (sortedBy.dir === 'asc' ? <ArrowUpwardIcon sx={{ fontSize: 13 }} /> : <ArrowDownwardIcon sx={{ fontSize: 13 }} />) : null}
        </span>
      </button>
    </th>
  )

  // Raw source rows
  const [rawSort, setRawSort] = useState<{ column: number; dir: 'asc' | 'desc' } | null>(null)
  const toggleRawSort = (column: number, numeric: boolean) => setRawSort((current) => (
    current?.column === column ? { column, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { column, dir: numeric ? 'desc' : 'asc' }
  ))
  const rawRows = useMemo(() => {
    if (!tableData) return []
    const q = deferredQuery.trim().toLowerCase()
    const rows = q ? tableData.rows.filter((row) => row.some((cell) => String(cell ?? '').toLowerCase().includes(q))) : tableData.rows
    if (!rawSort || rawSort.column >= tableData.columns.length) return rows
    // Published order until a header is clicked; numbers sort as numbers, blanks last.
    const dir = rawSort.dir === 'asc' ? 1 : -1
    const { column } = rawSort
    return [...rows].sort((a, b) => {
      const [x, y] = [a[column], b[column]]
      const blank = (c: unknown) => c === null || c === undefined || c === ''
      if (blank(x) || blank(y)) return Number(blank(x)) - Number(blank(y))
      const [nx, ny] = [numericCell(x), numericCell(y)]
      return (nx !== null && ny !== null ? nx - ny : String(x).localeCompare(String(y), undefined, { numeric: true })) * dir
    })
  }, [tableData, deferredQuery, rawSort])
  const rawColumnDomains = useMemo(() => {
    if (!tableData) return []
    return tableData.columns.map((_, i) => {
      const values: number[] = []
      let nonNumeric = 0
      for (const row of tableData.rows) {
        const cell = row[i]
        if (cell === null || cell === undefined || cell === '') continue
        const n = numericCell(cell)
        if (n === null) nonNumeric += 1
        else values.push(n)
      }
      return values.length > 0 && nonNumeric === 0 ? values : null
    })
  }, [tableData])

  const rawViewportRef = useRef<HTMLDivElement | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(600)
  const [mobileVisible, setMobileVisible] = useState(MOBILE_PAGE_SIZE)
  useEffect(() => {
    const el = rawViewportRef.current
    if (!el) return undefined
    const update = () => setViewportHeight(el.clientHeight)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [effectiveView, tableData])
  useEffect(() => {
    setScrollTop(0)
    setMobileVisible(MOBILE_PAGE_SIZE)
    rawViewportRef.current?.scrollTo({ top: 0 })
  }, [deferredQuery, tableData])
  const start = Math.max(0, Math.floor(scrollTop / DESKTOP_ROW_HEIGHT) - ROW_OVERSCAN)
  const end = Math.min(rawRows.length, start + Math.ceil(viewportHeight / DESKTOP_ROW_HEIGHT) + ROW_OVERSCAN * 2)

  const renderRawCell = (cell: unknown, columnIndex: number, row: unknown[]) => {
    const domain = rawColumnDomains[columnIndex]
    if (domain) {
      const n = numericCell(cell)
      if (n === null) return <span className="text-ink-3" aria-label="no value">{MISSING_VALUE}</span>
      // Published rows stay as published; a reviewed finding is marked, never hidden.
      const label = row.find((c) => typeof c === 'string')
      const quality = typeof label === 'string' && tableData ? qualityAt?.(label, tableData.columns[columnIndex]) ?? null : null
      const text = formatValue(n, RAW_MEASURE, 'table', { domain })
      return quality ? <span className="inline-flex items-center gap-1"><SuspectMark text={quality.text} action={quality.action} size={12} />{text}</span> : text
    }
    return cell === null || cell === undefined || cell === '' ? <span className="text-ink-3">{MISSING_VALUE}</span> : String(cell)
  }

  if (!tableData && !model && !nationalSeries) {
    return (
      <Box className="flex h-full items-center justify-center p-6">
        <div role={loading ? 'status' : undefined} className="max-w-sm rounded border border-rule bg-surface px-5 py-4 text-center">
          <p className="text-m font-semibold text-ink">{loading ? 'Loading the table…' : 'No table for this dataset'}</p>
          {!loading && <p className="mt-1 text-s text-ink-2">Try the Map or Plots tabs, or pick another dataset.</p>}
        </div>
      </Box>
    )
  }

  const total = model?.total ?? null
  // The fixed columns' widths (rem), matching the <colgroup>; the name column takes the rest, at least 9rem.
  // A region missing or withheld this year: shares are of the reported regions only, and say so.
  const partial = model ? model.count < model.expectedCount : false
  // Phones keep the priority columns (name, the ranked figure, change); the published value sits under a rate.
  const fixedColumnsRem = isMobile
    ? 1.75 + 5.5 + (hasChange ? 4.75 : 0)
    : 3.5 + (showProvinceColumn ? 8.5 : 0) + 10 + (rate ? 10 : 0) + (total !== null ? (partial ? 8.5 : 5.5) : 0) + (hasChange ? 13 : 0)
  const valueText = (row: RegionRow) => formatValue(row.value, measure, 'table', { domain: valueDomain })
  /** The published value, with the suspect mark when the register flags it. */
  const valueWithMark = (row: RegionRow) => {
    const quality = qualityAt?.(row.name) ?? null
    const text = valueText(row)
    return quality?.action === 'flag'
      ? <span data-testid="table-suspect" className="inline-flex items-center gap-1"><SuspectMark text={quality.text} size={12} />{text}</span>
      : text
  }
  const rateText = (row: RegionRow) => {
    const rateRow = rate?.model.byName.get(row.name.toLowerCase())
    return rateRow ? formatValue(rateRow.value, rate!.measure, 'table', { domain: rateDomain }) : null
  }

  return (
    <Box className="h-full p-2 sm:p-3">
      <div className="mx-auto flex h-full max-w-[1100px] flex-col rounded border border-rule bg-surface p-2 sm:p-3">
        <header className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="mr-auto min-w-0">
            {/* The rail already names the dataset; the card heads with what the table holds. */}
            <h2 className="flex flex-wrap items-baseline gap-x-2 font-semi text-m font-bold text-ink">
              {effectiveView === 'regions' && model ? (
                <>
                  <span>{model.count} of {model.expectedCount} {noun}s reported</span>
                  <span className="unit">values in {unit || 'source units'}</span>
                </>
              ) : effectiveView === 'years' && nationalSeries ? (
                <>
                  <span>{plural(years.length, 'year')}{years.length > 1 ? `, ${yearSpan(years[0], years[years.length - 1])}` : ''}</span>
                  <span className="unit">values in {unit || 'source units'}</span>
                </>
              ) : (
                <span>
                  {rawRows.length !== (tableData?.rows.length ?? 0)
                    ? `${formatCount(rawRows.length)} of ${plural(tableData?.rows.length ?? 0, 'row')} as published`
                    : `${plural(rawRows.length, 'row')} as published`}
                </span>
              )}
            </h2>
            {effectiveView === 'regions' && rate && (
              <p data-testid="table-rate-note" className="text-s text-ink-3">
                Ranked by {rate.measure.kind === 'currency' ? rateLabel : `the value ${rateLabel}`}, as on the map{rate.denominator && !isMobile ? `. ${rate.denominator}` : ''}
              </p>
            )}
          </div>
          {leadView && (
            <div role="radiogroup" aria-label="Table view" onKeyDown={onRadioGroupKeyDown} className="flex gap-0.5 rounded border border-rule-strong bg-surface p-0.5">
              {([[leadView, leadView === 'years' ? 'By year' : `By ${noun}`], ['source', 'Source rows']] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={effectiveView === value}
                  onClick={() => setView(value)}
                  className={`min-h-[28px] rounded border px-2.5 text-s font-semibold ${effectiveView === value ? 'option-on' : 'border-transparent text-ink-2 hover:bg-fill hover:text-ink active:bg-rule'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {effectiveView !== 'years' && <TextField
            size="small"
            placeholder={effectiveView === 'regions' ? `Filter ${noun}s` : 'Filter rows'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            inputProps={{ 'aria-label': effectiveView === 'regions' ? `Filter ${noun}s` : 'Filter rows' }}
            sx={{
              width: { xs: 'auto', sm: 180 },
              flex: { xs: '1 1 5rem', sm: '0 0 auto' },
              minWidth: 0,
              '& .MuiOutlinedInput-root': {
                borderRadius: '3px',
                backgroundColor: 'var(--surface)',
                fontSize: 14,
                '& fieldset': { borderColor: 'var(--rule-strong)' },
                '&:hover fieldset': { borderColor: 'var(--ink)' },
                '&.Mui-focused fieldset': { borderColor: 'var(--focus)', borderWidth: '2px' },
              },
              '& input::placeholder': { color: 'var(--ink-3)', opacity: 1 },
            }}
          />}
        </header>

        {/* The year table lists every year, so it needs no year bar; "Change from" only where a change column is drawn. */}
        {effectiveView !== 'years' && (
          <YearBar label="Table" testId="table" year={year} years={years} disabled={loading} compact={isMobile} scrubber={!isMobile} onChange={onYearChange}>
            {effectiveView === 'regions' && hasChange && <ChangeBaseSelect className={years.length >= 3 ? '' : 'ml-auto'} />}
          </YearBar>
        )}
        {/* A withheld region has no row; say so here, with the reason one hover or tap away. */}
        {effectiveView === 'regions' && model && <WithheldLine level={model.level} qualityAt={qualityAt} className="mb-2" />}

        {effectiveView === 'regions' && model ? (
          regionRows.length === 0 ? (
            <div className="flex min-h-0 flex-1 items-center justify-center rounded border border-rule text-m text-ink-2">
              No {noun} matches “{query}”. Clear the filter to see all {model.count}.
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto rounded border border-rule" data-testid="region-table">
              <p id={summaryId} data-testid="view-summary" className="sr-only">
                {summarizeRanking({
                  measure: [dataset?.name ?? 'Values', unit].filter(Boolean).join(', '),
                  year,
                  values: model.rows,
                  expected: model.expectedCount,
                  noun: `${noun}s`,
                  format: (v) => formatValue(v, measure, 'table', { domain: valueDomain }),
                })}
              </p>
              {/* Fixed layout: widths come from the columns, not from this year's figures, so a step never shifts them. */}
              <table className="w-full table-fixed border-collapse text-m" style={{ minWidth: `${fixedColumnsRem + (isMobile ? 4 : 9)}rem` }} aria-label={`${dataset?.name ?? 'Values'} by ${noun}, ${year}`} aria-describedby={summaryId}>
                <colgroup>
                  <col style={{ width: isMobile ? '1.75rem' : '3.5rem' }} />
                  <col />
                  {showProvinceColumn && <col style={{ width: '8.5rem' }} />}
                  {rate && !isMobile && <col style={{ width: '10rem' }} />}
                  <col style={{ width: isMobile ? '5.5rem' : '10rem' }} />
                  {total !== null && !isMobile && <col style={{ width: partial ? '8.5rem' : '5.5rem' }} />}
                  {hasChange && <col style={{ width: isMobile ? '4.75rem' : '13rem' }} />}
                </colgroup>
                <thead className="table-head sticky top-0 z-10">
                  <tr>
                    {sortHeader('rank', '#', 'right', `#1 is the highest ${rateLabel ?? 'value'}`)}
                    {sortHeader('name', noun === 'province' ? 'Province' : 'District', 'left')}
                    {showProvinceColumn && sortHeader('province', 'Province', 'left', 'Sort by province to group districts under a province subtotal')}
                    {/* The ranked figure comes first, so the eye meets the column # refers to. */}
                    {rate && sortHeader('rate', rateLabel, 'right', `${rateLabel}, computed from the published value`)}
                    {(!rate || !isMobile) && sortHeader('value', <><span className="num">{year}</span>{unit && !isMobile && <span className="unit ml-1.5">{unit}</span>}</>, 'right', 'Sort by the published value')}
                    {total !== null && !isMobile && sortHeader('share', partial ? 'Share of reported' : 'Share', 'right', partial ? `Share of the ${model.count} reported ${noun}s' total` : undefined)}
                    {hasChange && sortHeader('change', isMobile ? 'Change' : changeHeader, 'right', 'Green for increases, red for decreases, grey near no change')}
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const renderRow = (row: RegionRow) => {
                      const isSelected = selectedRegion?.toLowerCase() === row.name.toLowerCase()
                      const isCompared = compared.has(row.name.toLowerCase())
                      const isHovered = hoveredElsewhere === row.name.toLowerCase()
                      const rateRow = rate?.model.byName.get(row.name.toLowerCase()) ?? null
                      const tone = toneOf(row, measure)
                      const toneColor = tone === null ? undefined : changeColor(tone, toneMax)
                      // Click selects; Shift+click pins for comparison, as on the map and in the plot legend.
                      const activate = (e: { shiftKey: boolean; stopPropagation: () => void }) => {
                        e.stopPropagation()
                        if (e.shiftKey && onTogglePin) onTogglePin(row.name)
                        else onSelectRegion(row.name)
                      }
                      return (
                        <tr
                          key={row.name}
                          ref={isSelected ? selectedRowRef : undefined}
                          aria-selected={isSelected}
                          data-hovered={isHovered || undefined}
                          onClick={activate}
                          onMouseEnter={() => hoverEnter(row.name, 'table')}
                          onMouseLeave={() => hoverLeave(row.name, 'table')}
                          className={`cursor-pointer border-t border-rule ${
                            isSelected ? 'bg-plate/20' : isHovered ? 'bg-fill outline outline-1 -outline-offset-1 outline-ink' : 'hover:bg-fill'
                          }`}
                          style={{ height: DESKTOP_ROW_HEIGHT }}
                        >
                          <td className="px-1 text-right sm:px-3">
                            {(() => {
                              const rank = rate ? rateRow?.rank ?? null : row.rank
                              if (rank === null) return <span className="text-ink-3" aria-label="not ranked">–</span>
                              return isSelected ? <span className="plate plate-current">{rank}</span> : <span className="num text-ink-2">{rank}</span>
                            })()}
                          </td>
                          <td className={`px-2 sm:px-3 ${isMobile ? 'break-words py-1 leading-tight' : 'truncate'} ${grouped ? 'pl-5 sm:pl-6' : ''}`}>
                            <button
                              type="button"
                              onClick={activate}
                              title={onTogglePin ? 'Click to select; Shift+click to pin for comparison' : undefined}
                              className={`text-left text-ink hover:underline ${isSelected ? 'font-bold' : ''}`}
                            >
                              {row.name}
                              {isSelected && <span className="sr-only"> (selected)</span>}
                            </button>
                            {isCompared && <span className="ml-2 rounded border border-dashed border-ink-2 px-1 text-s text-ink-2">pinned</span>}
                          </td>
                          {showProvinceColumn && (
                            <td className="truncate px-2 text-s text-ink-3 sm:px-3">{grouped ? '' : row.province?.replace(/ Province$/, '') ?? MISSING_VALUE}</td>
                          )}
                          {rate && (
                            <td className={`num px-2 text-right text-ink sm:px-3 ${isSelected ? 'font-bold' : ''}`}>
                              {rateRow ? rateText(row) : <span className="text-s text-ink-3">No denominator</span>}
                              {isMobile && (
                                <span className="block text-s font-normal text-ink-2">
                                  {valueWithMark(row)}
                                  <span className="sr-only"> {unit || 'published value'}</span>
                                </span>
                              )}
                            </td>
                          )}
                          {(!rate || !isMobile) && (
                            <td className={`num px-2 text-right text-ink sm:px-3 ${isSelected && !rate ? 'font-bold' : ''}`}>
                              {valueWithMark(row)}
                            </td>
                          )}
                          {total !== null && !isMobile && (
                            <td className="num px-2 text-right text-ink-2 sm:px-3">{formatShare(row.share)}</td>
                          )}
                          {hasChange && (
                            <td data-testid="table-change" className={`num text-right font-semibold sm:px-3 ${isMobile ? 'px-1 text-s' : 'px-2'}`} style={{ color: toneColor }}>
                              {row.previous ? (
                                <>
                                  {formatValue(row.value - row.previous.value, measure, 'delta', { domain: changeDomain })}
                                  {!isMobile && measure.kind !== 'percent' && row.previous.value !== 0 && (
                                    <span className="ml-2 inline-block w-16 font-normal">{formatRelativeChange(row.value / row.previous.value - 1)}</span>
                                  )}
                                  {!isMobile && prevYears.size > 1 && <span className="ml-1 text-s font-normal text-ink-3">({row.previous.year})</span>}
                                </>
                              ) : (
                                <span className="font-normal text-ink-3" aria-label="no earlier observation">{MISSING_VALUE}</span>
                              )}
                            </td>
                          )}
                        </tr>
                      )
                    }
                    if (!grouped) return regionRows.map(renderRow)
                    return groups.map((group) => {
                      const isCollapsed = collapsed.has(group.province)
                      // A full name here: this row sits under the District heading, not a Province one.
                      const label = group.province
                      return [
                        <tr key={`group-${group.province}`} data-testid="table-province-group" className="border-t border-ink bg-fill">
                          <td className="px-2 sm:px-3" />
                          <th scope="rowgroup" colSpan={showProvinceColumn ? 2 : 1} className="px-1 py-1 text-left sm:px-2">
                            <button
                              type="button"
                              aria-expanded={!isCollapsed}
                              onClick={() => setCollapsed((current) => {
                                const next = new Set(current)
                                if (next.has(group.province)) next.delete(group.province)
                                else next.add(group.province)
                                return next
                              })}
                              className="inline-flex min-h-[28px] items-center gap-1 rounded px-1 font-semi text-m font-bold text-ink hover:bg-rule"
                            >
                              <ExpandMoreIcon aria-hidden sx={{ fontSize: 16, transition: 'transform 0.15s ease', transform: isCollapsed ? 'rotate(-90deg)' : 'none' }} />
                              {label}
                              <span className="num text-s font-normal text-ink-3">{group.rows.length} {group.rows.length === 1 ? noun : `${noun}s`}</span>
                            </button>
                          </th>
                          {rate && !isMobile && <td />}
                          <td className="num px-2 text-right font-semibold text-ink sm:px-3" title={total !== null ? 'Province subtotal' : 'Unweighted mean of its districts'}>
                            {formatValue(group.value, measure, 'table', { domain: valueDomain, derived: total === null })}
                            <span className="ml-1 text-s font-normal text-ink-3">{total !== null ? 'total' : 'mean'}</span>
                          </td>
                          {total !== null && !isMobile && <td className="num px-2 text-right font-semibold text-ink-2 sm:px-3">{formatShare(group.share)}</td>}
                          {hasChange && <td />}
                        </tr>,
                        ...(isCollapsed ? [] : group.rows.map(renderRow)),
                      ]
                    }).flat()
                  })()}
                </tbody>
                <tfoot className="sticky bottom-0 bg-fill">
                  <tr className="border-t border-ink">
                    <td />
                    <th scope="row" colSpan={showProvinceColumn ? 2 : 1} className="px-2 py-1.5 text-left text-s font-semibold text-ink-2 sm:px-3">
                      {total !== null
                        ? partial ? `Total of ${model.count} reported ${noun}${model.count === 1 ? '' : 's'}` : `Total, ${model.count} ${noun}s`
                        : `Mean of ${noun}s (unweighted)`}
                    </th>
                    {rate && !isMobile && <td />}
                    <td className="num px-2 py-1.5 text-right font-semibold text-ink sm:px-3">
                      {formatValue(total ?? model.mean, measure, 'table', { domain: valueDomain, derived: total === null })}
                    </td>
                    {total !== null && !isMobile && <td className="num px-3 py-1.5 text-right text-ink-2">{formatShare(1)}</td>}
                    {hasChange && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        ) : effectiveView === 'years' && nationalSeries ? (
          <NationalYearTable series={nationalSeries} measure={measure} year={year} onYearChange={onYearChange} />
        ) : rawRows.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center rounded border border-rule text-m text-ink-2">
            {query ? `No rows match “${query}”. Clear the filter to see every row.` : `No published rows for ${year}. Pick another year.`}
          </div>
        ) : tableData && !isMobile ? (
          <div
            ref={rawViewportRef}
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
            className="min-h-0 flex-1 overflow-auto rounded border border-rule"
          >
            <table className="w-full min-w-[34rem] border-collapse text-m" aria-rowcount={rawRows.length + 1} aria-colcount={tableData.columns.length}>
              <thead className="table-head sticky top-0 z-10">
                <tr>
                  {tableData.columns.map((column, i) => (
                    <th
                      key={column}
                      scope="col"
                      aria-sort={rawSort?.column === i ? (rawSort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className={`border-b border-ink px-2 py-1.5 sm:px-3 ${rawColumnDomains[i] ? 'text-right' : 'text-left'}`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleRawSort(i, Boolean(rawColumnDomains[i]))}
                        className={`label inline-flex min-h-[24px] items-center gap-1 ${rawSort?.column === i ? 'is-sorted' : ''} ${rawColumnDomains[i] ? 'flex-row-reverse' : ''}`}
                      >
                        <span>{column}</span>
                        <span aria-hidden className="inline-flex w-3">
                          {rawSort?.column === i ? (rawSort.dir === 'asc' ? <ArrowUpwardIcon sx={{ fontSize: 13 }} /> : <ArrowDownwardIcon sx={{ fontSize: 13 }} />) : null}
                        </span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {start > 0 && <tr aria-hidden><td colSpan={tableData.columns.length} className="p-0" style={{ height: start * DESKTOP_ROW_HEIGHT }} /></tr>}
                {rawRows.slice(start, end).map((row, i) => {
                  const rowIndex = start + i
                  return (
                    <tr key={rowIndex} aria-rowindex={rowIndex + 2} style={{ height: DESKTOP_ROW_HEIGHT }} className="border-t border-rule hover:bg-fill">
                      {row.map((cell, ci) => (
                        <td key={ci} className={`whitespace-nowrap px-3 ${rawColumnDomains[ci] ? 'num text-right text-ink' : 'text-left text-ink-2'}`}>
                          {renderRawCell(cell, ci, row)}
                        </td>
                      ))}
                    </tr>
                  )
                })}
                {end < rawRows.length && <tr aria-hidden><td colSpan={tableData.columns.length} className="p-0" style={{ height: (rawRows.length - end) * DESKTOP_ROW_HEIGHT }} /></tr>}
              </tbody>
            </table>
          </div>
        ) : tableData ? (
          <div className="min-h-0 flex-1 space-y-2 overflow-auto">
            {rawRows.slice(0, mobileVisible).map((row, rowIndex) => (
              <div key={rowIndex} className="rounded border border-rule bg-surface px-3 py-1.5">
                {tableData.columns.map((col, ci) => (
                  <div key={ci} className="flex items-baseline justify-between gap-3 py-0.5">
                    <span className="shrink-0 text-s text-ink-2">{col}</span>
                    <span className={`min-w-0 text-right text-m ${rawColumnDomains[ci] ? 'num text-ink' : 'break-words text-ink-2'}`}>
                      {renderRawCell(row[ci], ci, row)}
                    </span>
                  </div>
                ))}
              </div>
            ))}
            {mobileVisible < rawRows.length && (
              <button type="button" onClick={() => setMobileVisible((n) => n + MOBILE_PAGE_SIZE)} className="min-h-[40px] w-full rounded border border-rule-strong bg-surface text-m font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule">
                Show {Math.min(MOBILE_PAGE_SIZE, rawRows.length - mobileVisible)} more rows
              </button>
            )}
          </div>
        ) : null}

        <footer className="mt-2 flex flex-wrap items-center justify-between gap-2 text-s text-ink-3">
          <span>
            {effectiveView === 'regions'
              ? 'Click a row to select it everywhere; Shift+click to compare. #1 is the highest value.'
              : effectiveView === 'years'
                ? 'Click a row to move the year everywhere.'
                : 'As published; only digit grouping and label spelling are tidied.'}
          </span>
          <span className="flex gap-3">
            {dataset?.hasGeo && <button type="button" onClick={() => onOpenTab('map')} className="min-h-[24px] font-semibold text-link underline underline-offset-[3px] hover:decoration-2">Show on map</button>}
            {dataset?.hasTime && <button type="button" onClick={() => onOpenTab('plots')} className="min-h-[24px] font-semibold text-link underline underline-offset-[3px] hover:decoration-2">Plot over time</button>}
            <button type="button" onClick={() => onOpenTab('sources')} className="min-h-[24px] font-semibold text-link underline underline-offset-[3px] hover:decoration-2">View source</button>
          </span>
        </footer>
      </div>
    </Box>
  )
}
