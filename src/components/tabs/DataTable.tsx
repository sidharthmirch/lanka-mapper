'use client'

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Box, TextField, useMediaQuery } from '@mui/material'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { YEAR_PLATE, YearPlateButton, YearSlider } from '@/components/ui/YearControls'
import { onRadioGroupKeyDown } from '@/lib/radioGroupKeys'
import ChangeBaseSelect from '@/components/ui/ChangeBaseSelect'
import type { AppTab, DatasetManifestEntry, MeasureSpec, TabularData } from '@/types'
import { changeColor, changeScaleMax, changeToneOf } from '@/lib/changeTone'
import type { RegionModel, RegionRow } from '@/lib/regionModel'
import type { ValueQuality } from '@/lib/qualityRegister'
import SuspectMark from '@/components/ui/SuspectMark'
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
  /**
   * The rate the map shows when it divides the published value by a
   * denominator: shown beside the published value, with the denominator named.
   */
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

type SortKey = 'rank' | 'name' | 'province' | 'share' | 'change' | 'rate'

const toneOf = (row: RegionRow, measure: MeasureSpec): number | null => changeToneOf(row.value, row.previous?.value, measure.kind)

interface ProvinceGroup {
  province: string
  rows: RegionRow[]
  /** Sum for additive measures, unweighted mean otherwise. */
  value: number
  share: number | null
}
type View = 'regions' | 'source'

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
  const values = Object.values(series ?? {}).flatMap((byYear) => Object.values(byYear)).filter(Number.isFinite)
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

const STEP_BUTTON = 'flex h-8 w-8 items-center justify-center rounded border border-rule-strong bg-surface text-ink-2 hover:border-ink hover:bg-fill hover:text-ink active:bg-rule disabled:cursor-not-allowed disabled:text-ink-3 disabled:opacity-50 disabled:hover:border-rule-strong disabled:hover:bg-surface'

/** Year steps, a jump list on the year plate, and (for three or more years) the same scrubber as the map. */
function YearBar({ year, years, disabled, compact, onChange }: { year: number; years: number[]; disabled: boolean; compact: boolean; onChange: (y: number) => void }) {
  const index = years.indexOf(year)
  if (years.length <= 1) {
    return (
      <div className="mb-2 flex items-center gap-2">
        <span className={`${YEAR_PLATE} text-title`}>{year}</span>
        <span className="text-s text-ink-2">Only year published</span>
      </div>
    )
  }
  return (
    <div data-testid="table-year-bar" className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
      <div role="group" aria-label="Table year" className="flex shrink-0 items-center gap-1">
        <button type="button" aria-label="Previous year" disabled={disabled || index <= 0} onClick={() => onChange(years[index - 1])} className={STEP_BUTTON}>
          <ChevronLeftIcon sx={{ fontSize: 18 }} />
        </button>
        <YearPlateButton data-testid="table-year" label={String(year)} years={years} value={year} disabled={disabled} onChange={onChange} className="text-title" />
        <button type="button" aria-label="Next year" disabled={disabled || index === -1 || index >= years.length - 1} onClick={() => onChange(years[index + 1])} className={STEP_BUTTON}>
          <ChevronRightIcon sx={{ fontSize: 18 }} />
        </button>
      </div>
      {years.length >= 3 && (
        <YearSlider years={years} value={year} compact={compact} disabled={disabled} ariaLabel="Table year scrubber" onChange={onChange} className="min-w-[12rem] flex-1 px-2" />
      )}
      <ChangeBaseSelect className={years.length >= 3 ? '' : 'ml-auto'} />
    </div>
  )
}

/**
 * The table answers "how do the regions compare this year?": ranked, with the
 * unit once in the header, grouped full-precision figures that share their
 * decimals, share of total for additive measures, and change since each
 * region's previous observation. It shares year and selection with the map
 * and plots; the published rows stay one toggle away.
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

  const effectiveView: View = model ? view ?? 'regions' : 'source'
  const unit = measureUnitLabel(measure, 'table')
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
  const ariaSort = (key: SortKey): 'ascending' | 'descending' | 'none' => (sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none')

  const sortHeader = (key: SortKey, label: string, align: 'left' | 'right' = 'right', title?: string) => (
    <th scope="col" aria-sort={ariaSort(key)} className={`border-b border-ink px-2 py-1.5 sm:px-3 ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <button type="button" title={title} onClick={() => toggleSort(key)} className={`label inline-flex items-center gap-1 ${sort.key === key ? 'is-sorted' : ''} ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        <span>{label}</span>
        <span aria-hidden className="inline-flex w-3">
          {sort.key === key ? (sort.dir === 'asc' ? <ArrowUpwardIcon sx={{ fontSize: 13 }} /> : <ArrowDownwardIcon sx={{ fontSize: 13 }} />) : null}
        </span>
      </button>
    </th>
  )

  // Raw source rows ----------------------------------------------------------
  const rawRows = useMemo(() => {
    if (!tableData) return []
    const q = deferredQuery.trim().toLowerCase()
    if (!q) return tableData.rows
    return tableData.rows.filter((row) => row.some((cell) => String(cell ?? '').toLowerCase().includes(q)))
  }, [tableData, deferredQuery])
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
      return quality ? <span className="inline-flex items-center gap-1"><SuspectMark text={quality.text} size={12} />{text}</span> : text
    }
    return cell === null || cell === undefined || cell === '' ? <span className="text-ink-3">{MISSING_VALUE}</span> : String(cell)
  }

  if (!tableData && !model) {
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
  const fixedColumnsRem = isMobile
    ? 2.75 + 8.5
    : 3.5 + (showProvinceColumn ? 8.5 : 0) + 10 + (rate ? 10 : 0) + (total !== null ? 5.5 : 0) + (hasChange ? 13 : 0)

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
              ) : (
                <span>
                  {formatCount(rawRows.length)}{rawRows.length !== (tableData?.rows.length ?? 0) ? ` of ${formatCount(tableData?.rows.length ?? 0)}` : ''} rows as published
                </span>
              )}
            </h2>
            {effectiveView === 'regions' && rate && (
              <p data-testid="table-rate-note" className="text-s text-ink-3">
                {isMobile ? 'Second figure' : 'Rate column'}: the published value {rate.label}, as the map shows it. # follows the rate{rate.denominator ? `. ${rate.denominator}` : ''}
              </p>
            )}
          </div>
          {model && (
            <div role="radiogroup" aria-label="Table view" onKeyDown={onRadioGroupKeyDown} className="flex gap-0.5 rounded border border-rule-strong bg-surface p-0.5">
              {([['regions', `By ${noun}`], ['source', 'Source rows']] as const).map(([value, label]) => (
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
          <TextField
            size="small"
            placeholder={effectiveView === 'regions' ? `Filter ${noun}s` : 'Filter rows'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            inputProps={{ 'aria-label': effectiveView === 'regions' ? `Filter ${noun}s` : 'Filter rows' }}
            sx={{
              width: { xs: '100%', sm: 180 },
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
          />
        </header>

        <YearBar year={year} years={years} disabled={loading} compact={isMobile} onChange={onYearChange} />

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
                  format: (v) => formatValue(v, measure, 'inline', { domain: model.domain, withUnit: false }),
                })}
              </p>
              {/* Fixed layout: widths come from the columns, not from this year's figures, so a step never shifts them. */}
              <table className="w-full table-fixed border-collapse text-m" style={{ minWidth: `${fixedColumnsRem + 9}rem` }} aria-label={`${dataset?.name ?? 'Values'} by ${noun}, ${year}`} aria-describedby={summaryId}>
                <colgroup>
                  <col style={{ width: isMobile ? '2.75rem' : '3.5rem' }} />
                  <col />
                  {showProvinceColumn && <col style={{ width: '8.5rem' }} />}
                  <col style={{ width: isMobile ? '8.5rem' : '10rem' }} />
                  {rate && !isMobile && <col style={{ width: '10rem' }} />}
                  {total !== null && !isMobile && <col style={{ width: '5.5rem' }} />}
                  {hasChange && !isMobile && <col style={{ width: '13rem' }} />}
                </colgroup>
                <thead className="table-head sticky top-0 z-10">
                  <tr>
                    {sortHeader('rank', '#', 'right', '#1 is the highest value')}
                    {sortHeader('name', noun === 'province' ? 'Province' : 'District', 'left')}
                    {showProvinceColumn && sortHeader('province', 'Province', 'left', 'Sort by province to group districts under a province subtotal')}
                    <th scope="col" aria-sort={ariaSort('rank')} className="border-b border-ink px-2 py-1.5 text-right sm:px-3">
                      <span className="label num">{year}</span>
                      {unit && !isMobile && <span className="unit ml-1.5">{unit}</span>}
                    </th>
                    {rate && !isMobile && sortHeader('rate', rate.label, 'right', `${rate.label}, computed from the published value`)}
                    {total !== null && !isMobile && sortHeader('share', 'Share')}
                    {hasChange && !isMobile && sortHeader('change', changeHeader, 'right', 'Green for increases, red for decreases, grey near no change')}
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
                          <td className="px-2 text-right sm:px-3">
                            {(() => {
                              const rank = rate ? rateRow?.rank ?? null : row.rank
                              if (rank === null) return <span className="text-ink-3" aria-label="not ranked">–</span>
                              return isSelected ? <span className="plate plate-current">{rank}</span> : <span className="num text-ink-2">{rank}</span>
                            })()}
                          </td>
                          <td className={`truncate px-2 sm:px-3 ${grouped ? 'pl-5 sm:pl-6' : ''}`}>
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
                          <td className={`num px-2 text-right text-ink sm:px-3 ${isSelected ? 'font-bold' : ''}`}>
                            {(() => {
                              const quality = qualityAt?.(row.name) ?? null
                              const text = formatValue(row.value, measure, 'table', { domain: valueDomain })
                              return quality?.action === 'flag'
                                ? <span data-testid="table-suspect" className="inline-flex items-center gap-1"><SuspectMark text={quality.text} size={12} />{text}</span>
                                : text
                            })()}
                            {rate && isMobile && rateRow && (
                              <span className="block text-s font-normal text-ink-2">
                                {formatValue(rateRow.value, rate.measure, 'table', { domain: rateDomain })}
                                <span className="sr-only"> {rate.label}</span>
                              </span>
                            )}
                          </td>
                          {rate && !isMobile && (
                            <td className="num px-2 text-right text-ink sm:px-3">
                              {rateRow
                                ? formatValue(rateRow.value, rate.measure, 'table', { domain: rateDomain })
                                : <span className="text-s text-ink-3">No denominator</span>}
                            </td>
                          )}
                          {total !== null && !isMobile && (
                            <td className="num px-2 text-right text-ink-2 sm:px-3">{formatShare(row.share)}</td>
                          )}
                          {hasChange && !isMobile && (
                            <td data-testid="table-change" className="num px-3 text-right font-semibold" style={{ color: toneColor }}>
                              {row.previous ? (
                                <>
                                  {formatValue(row.value - row.previous.value, measure, 'delta', { domain: changeDomain })}
                                  {measure.kind !== 'percent' && row.previous.value !== 0 && (
                                    <span className="ml-2 inline-block w-16 font-normal">{formatRelativeChange(row.value / row.previous.value - 1)}</span>
                                  )}
                                  {prevYears.size > 1 && <span className="ml-1 text-s font-normal text-ink-3">({row.previous.year})</span>}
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
                      const label = group.province.replace(/ Province$/, '')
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
                          <td className="num px-2 text-right font-semibold text-ink sm:px-3" title={total !== null ? 'Province subtotal' : 'Unweighted mean of its districts'}>
                            {formatValue(group.value, measure, 'table', { domain: valueDomain, derived: total === null })}
                            <span className="ml-1 text-s font-normal text-ink-3">{total !== null ? 'total' : 'mean'}</span>
                          </td>
                          {rate && !isMobile && <td />}
                          {total !== null && !isMobile && <td className="num px-2 text-right font-semibold text-ink-2 sm:px-3">{formatShare(group.share)}</td>}
                          {hasChange && !isMobile && <td />}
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
                      {total !== null ? `Total, ${model.count} ${noun}s` : `Mean of ${noun}s (unweighted)`}
                    </th>
                    <td className="num px-2 py-1.5 text-right font-semibold text-ink sm:px-3">
                      {formatValue(total ?? model.mean, measure, 'table', { domain: valueDomain, derived: total === null })}
                    </td>
                    {rate && !isMobile && <td />}
                    {total !== null && !isMobile && <td className="num px-3 py-1.5 text-right text-ink-2">{formatShare(1)}</td>}
                    {hasChange && !isMobile && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
          )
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
                    <th key={column} scope="col" className={`label border-b border-ink px-2 py-1.5 sm:px-3 ${rawColumnDomains[i] ? 'text-right' : 'text-left'}`}>
                      {column}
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
              ? 'Select a row to select it on the map and in the plot; Shift+click pins it. #1 is the highest value.'
              : 'Numbers as published, grouped for reading; labels display-normalized.'}
          </span>
          <span className="flex gap-3">
            {dataset?.hasGeo && <button type="button" onClick={() => onOpenTab('map')} className="font-semibold text-link underline underline-offset-[3px] hover:decoration-2">Show on map</button>}
            {dataset?.hasTime && <button type="button" onClick={() => onOpenTab('plots')} className="font-semibold text-link underline underline-offset-[3px] hover:decoration-2">Plot over time</button>}
            <button type="button" onClick={() => onOpenTab('sources')} className="font-semibold text-link underline underline-offset-[3px] hover:decoration-2">View source</button>
          </span>
        </footer>
      </div>
    </Box>
  )
}
