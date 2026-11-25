'use client'

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Box, TextField, useMediaQuery } from '@mui/material'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import type { AppTab, DatasetManifestEntry, MeasureSpec, TabularData } from '@/types'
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
} from '@/lib/formatDataValue'

interface DataTableProps {
  tableData: TabularData | null
  model: RegionModel | null
  measure: MeasureSpec
  dataset: DatasetManifestEntry | null
  year: number
  years: number[]
  selectedRegion: string | null
  comparisonRegions: string[]
  onSelectRegion: (name: string) => void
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
  } | null
}

type SortKey = 'rank' | 'name' | 'share' | 'change' | 'rate'
type View = 'regions' | 'source'

const DESKTOP_ROW_HEIGHT = 37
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

function YearStepper({ year, years, disabled, onChange }: { year: number; years: number[]; disabled: boolean; onChange: (y: number) => void }) {
  const index = years.indexOf(year)
  if (years.length <= 1) return <span className="num rounded-[5px] border border-[var(--border-2)] px-2 py-0.5 text-[13px] font-semibold text-[var(--accent)]">{year}</span>
  return (
    <div role="group" aria-label="Table year" className="flex items-center overflow-hidden rounded-md border border-[var(--border-2)]">
      <button
        type="button"
        aria-label="Previous year"
        disabled={disabled || index <= 0}
        onClick={() => onChange(years[index - 1])}
        className="flex h-8 w-8 items-center justify-center text-[var(--ink-2)] hover:bg-[var(--surface-2)] disabled:opacity-40"
      >
        <ChevronLeftIcon sx={{ fontSize: 18 }} />
      </button>
      <label className="sr-only" htmlFor="table-year">Year</label>
      <select
        id="table-year"
        value={year}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="num h-8 border-x border-[var(--border-2)] bg-[var(--surface)] px-1.5 text-[13px] font-semibold text-[var(--accent)]"
      >
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
      <button
        type="button"
        aria-label="Next year"
        disabled={disabled || index === -1 || index >= years.length - 1}
        onClick={() => onChange(years[index + 1])}
        className="flex h-8 w-8 items-center justify-center text-[var(--ink-2)] hover:bg-[var(--surface-2)] disabled:opacity-40"
      >
        <ChevronRightIcon sx={{ fontSize: 18 }} />
      </button>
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
  selectedRegion,
  comparisonRegions,
  onSelectRegion,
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
  const hasChange = Boolean(model?.rows.some((r) => r.previous))
  const prevYears = new Set(model?.rows.map((r) => r.previous?.year).filter((y): y is number => y !== undefined))
  const changeHeader = prevYears.size === 1 ? `Change since ${Array.from(prevYears)[0]}` : 'Change since previous'
  const changeDomain = useMemo(
    () => (model?.rows ?? []).flatMap((r) => (r.previous ? [r.value - r.previous.value] : [])),
    [model],
  )

  const regionRows = useMemo(() => {
    if (!model) return []
    const q = deferredQuery.trim().toLowerCase()
    const rows = q ? model.rows.filter((r) => r.name.toLowerCase().includes(q) || (r.province ?? '').toLowerCase().includes(q)) : [...model.rows]
    const dir = sort.dir === 'asc' ? 1 : -1
    const changeOf = (r: RegionRow) => (r.previous ? r.value - r.previous.value : -Infinity)
    const rateOf = (r: RegionRow) => rate?.model.byName.get(r.name.toLowerCase())?.value ?? -Infinity
    rows.sort((a, b) => {
      if (sort.key === 'name') return a.name.localeCompare(b.name) * dir
      if (sort.key === 'rate') return (rateOf(a) - rateOf(b)) * dir || a.name.localeCompare(b.name)
      if (sort.key === 'share') return ((a.share ?? 0) - (b.share ?? 0)) * dir
      if (sort.key === 'change') return (changeOf(a) - changeOf(b)) * dir
      return (a.rank - b.rank) * dir || a.name.localeCompare(b.name)
    })
    return rows
  }, [model, deferredQuery, sort, rate])

  // Keep the shared selection in view when it changes from the map or plot.
  useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [selectedRegion, effectiveView])

  const toggleSort = (key: SortKey) => {
    setSort((current) => current.key === key
      ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
      : { key, dir: key === 'name' || key === 'rank' ? 'asc' : 'desc' })
  }
  const ariaSort = (key: SortKey): 'ascending' | 'descending' | 'none' => (sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none')

  const sortHeader = (key: SortKey, label: string, align: 'left' | 'right' = 'right', title?: string) => (
    <th scope="col" aria-sort={ariaSort(key)} className={`border-b border-[var(--border-2)] px-2 py-2 sm:px-3 ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <button type="button" title={title} onClick={() => toggleSort(key)} className={`inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--ink-2)] hover:text-[var(--ink)] ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        <span>{label}</span>
        <span aria-hidden className="inline-flex w-3 text-[var(--accent)]">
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
      if (n === null) return <span className="text-[var(--ink-3)]" aria-label="no value">—</span>
      // Published rows stay as published; a reviewed finding is marked, never hidden.
      const label = row.find((c) => typeof c === 'string')
      const quality = typeof label === 'string' && tableData ? qualityAt?.(label, tableData.columns[columnIndex]) ?? null : null
      const text = formatValue(n, RAW_MEASURE, 'table', { domain })
      return quality ? <span className="inline-flex items-center gap-1"><SuspectMark text={quality.text} size={12} />{text}</span> : text
    }
    return cell === null || cell === undefined || cell === '' ? <span className="text-[var(--ink-3)]">—</span> : String(cell)
  }

  if (!tableData && !model) {
    return (
      <Box className="flex h-full items-center justify-center p-6">
        <div className="max-w-sm rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-6 py-5 text-center">
          <p className="text-[13px] font-semibold text-[var(--ink)]">{loading ? 'Loading the table…' : 'No table for this dataset'}</p>
          {!loading && <p className="mt-1.5 text-[12.5px] text-[var(--ink-2)]">Try the Map or Plots tabs, or pick another dataset.</p>}
        </div>
      </Box>
    )
  }

  const total = model?.total ?? null

  return (
    <Box className="h-full p-3 sm:p-4">
      <div className="mx-auto flex h-full max-w-[1100px] flex-col rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
        <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="mr-auto min-w-0">
            <h2 className="truncate text-[15px] font-semibold text-[var(--ink)]">{dataset?.name ?? 'Data table'}</h2>
            <p className="text-[12px] text-[var(--ink-3)]">
              {effectiveView === 'regions' && model
                ? `${model.count} of ${model.expectedCount} ${noun}s reported · values in ${unit || 'source units'}`
                : `${formatCount(rawRows.length)}${rawRows.length !== (tableData?.rows.length ?? 0) ? ` of ${formatCount(tableData?.rows.length ?? 0)}` : ''} rows as published`}
            </p>
            {effectiveView === 'regions' && rate && (
              <p data-testid="table-rate-note" className="text-[12px] text-[var(--ink-3)]">
                {isMobile ? 'Second figure' : 'Rate column'}: the published value {rate.label}, as the map shows it{rate.denominator ? `. ${rate.denominator}` : ''}
              </p>
            )}
          </div>
          <YearStepper year={year} years={years} disabled={loading} onChange={onYearChange} />
          {model && (
            <div role="radiogroup" aria-label="Table view" className="flex rounded-md border border-[var(--border-2)] p-0.5">
              {([['regions', `By ${noun}`], ['source', 'Source rows']] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={effectiveView === value}
                  onClick={() => setView(value)}
                  className={`min-h-[28px] rounded-[5px] px-2.5 text-[12px] font-semibold ${effectiveView === value ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <TextField
            size="small"
            placeholder={effectiveView === 'regions' ? `Filter ${noun}s…` : 'Filter rows…'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            inputProps={{ 'aria-label': effectiveView === 'regions' ? `Filter ${noun}s` : 'Filter rows' }}
            sx={{
              width: { xs: '100%', sm: 180 },
              '& .MuiOutlinedInput-root': {
                borderRadius: '6px',
                backgroundColor: 'var(--surface-2)',
                fontSize: 13,
                '& fieldset': { borderColor: 'var(--border)' },
                '&:hover fieldset': { borderColor: 'var(--border-2)' },
                '&.Mui-focused fieldset': { borderColor: 'var(--accent)' },
              },
            }}
          />
        </header>

        {effectiveView === 'regions' && model ? (
          regionRows.length === 0 ? (
            <div className="flex min-h-0 flex-1 items-center justify-center rounded-md border border-[var(--border)] text-[13px] text-[var(--ink-3)]">
              No {noun} matches “{query}”.
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto rounded-md border border-[var(--border)]" data-testid="region-table">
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
              <table className="w-full border-collapse text-[13px]" aria-label={`${dataset?.name ?? 'Values'} by ${noun}, ${year}`} aria-describedby={summaryId}>
                <thead className="sticky top-0 z-10 bg-[var(--surface-2)]">
                  <tr>
                    {sortHeader('rank', 'Rank')}
                    {sortHeader('name', noun === 'province' ? 'Province' : 'District', 'left')}
                    <th scope="col" aria-sort={ariaSort('rank')} className="border-b border-[var(--border-2)] px-2 py-2 sm:px-3 text-right">
                      <span className="text-[12px] font-semibold text-[var(--ink-2)]">{year}</span>
                      {unit && !isMobile && <span className="unit ml-1.5">{unit}</span>}
                    </th>
                    {rate && !isMobile && sortHeader('rate', rate.label, 'right', `${rate.label}, computed from the published value`)}
                    {total !== null && !isMobile && sortHeader('share', 'Share')}
                    {hasChange && !isMobile && sortHeader('change', changeHeader)}
                  </tr>
                </thead>
                <tbody>
                  {regionRows.map((row) => {
                    const isSelected = selectedRegion?.toLowerCase() === row.name.toLowerCase()
                    const isCompared = compared.has(row.name.toLowerCase())
                    const isHovered = hoveredElsewhere === row.name.toLowerCase()
                    const rateRow = rate?.model.byName.get(row.name.toLowerCase()) ?? null
                    return (
                      <tr
                        key={row.name}
                        ref={isSelected ? selectedRowRef : undefined}
                        aria-selected={isSelected}
                        data-hovered={isHovered || undefined}
                        onClick={() => onSelectRegion(row.name)}
                        onMouseEnter={() => hoverEnter(row.name, 'table')}
                        onMouseLeave={() => hoverLeave(row.name, 'table')}
                        className={`cursor-pointer border-t border-rule/60 transition-colors ${
                          isSelected ? 'bg-[var(--accent-soft)]' : isHovered ? 'bg-[var(--surface-2)] outline outline-1 -outline-offset-1 outline-[var(--ink-3)]' : 'hover:bg-[var(--surface-2)]'
                        }`}
                        style={{ height: DESKTOP_ROW_HEIGHT }}
                      >
                        <td className="num w-10 px-2 text-right text-[var(--ink-3)] sm:px-3">{row.rank}</td>
                        <td className="px-2 sm:px-3">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onSelectRegion(row.name)
                            }}
                            className={`text-left text-[var(--ink)] ${isSelected ? 'font-bold' : 'font-medium'} hover:text-[var(--accent)]`}
                          >
                            {row.name}
                            {isSelected && <span className="sr-only"> (selected)</span>}
                          </button>
                          {isCompared && <span className="ml-2 rounded-[4px] border border-dashed border-[var(--accent)] px-1 text-[11px] text-[var(--ink-2)]">pinned</span>}
                          {noun === 'district' && row.province && !isMobile && (
                            <span className="ml-2 text-[11.5px] text-[var(--ink-3)]">{row.province.replace(/ Province$/, '')}</span>
                          )}
                        </td>
                        <td className={`num px-2 text-right sm:px-3 ${isSelected ? 'font-bold text-[var(--accent)]' : 'text-[var(--ink)]'}`}>
                          {(() => {
                            const quality = qualityAt?.(row.name) ?? null
                            const text = formatValue(row.value, measure, 'table', { domain: model.domain })
                            return quality?.action === 'flag'
                              ? <span data-testid="table-suspect" className="inline-flex items-center gap-1"><SuspectMark text={quality.text} size={12} />{text}</span>
                              : text
                          })()}
                          {rate && isMobile && rateRow && (
                            <span className="block text-[11.5px] font-normal text-[var(--ink-2)]">
                              {formatValue(rateRow.value, rate.measure, 'table', { domain: rate.model.domain })}
                              <span className="sr-only"> {rate.label}</span>
                            </span>
                          )}
                        </td>
                        {rate && !isMobile && (
                          <td className="num px-2 text-right text-[var(--ink)] sm:px-3">
                            {rateRow
                              ? formatValue(rateRow.value, rate.measure, 'table', { domain: rate.model.domain })
                              : <span className="text-[var(--ink-3)]">No denominator</span>}
                          </td>
                        )}
                        {total !== null && !isMobile && (
                          <td className="num w-16 px-2 text-right text-[var(--ink-2)] sm:w-20 sm:px-3">{formatShare(row.share)}</td>
                        )}
                        {hasChange && !isMobile && (
                          <td className="num px-3 text-right text-[var(--ink-2)]">
                            {row.previous ? (
                              <>
                                {formatValue(row.value - row.previous.value, measure, 'delta', { domain: changeDomain })}
                                {measure.kind !== 'percent' && row.previous.value !== 0 && (
                                  <span className="ml-2 inline-block w-16 text-[var(--ink-3)]">{formatRelativeChange(row.value / row.previous.value - 1)}</span>
                                )}
                                {prevYears.size > 1 && <span className="ml-1 text-[11px] text-[var(--ink-3)]">({row.previous.year})</span>}
                              </>
                            ) : (
                              <span className="text-[var(--ink-3)]" aria-label="no earlier observation">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot className="sticky bottom-0 bg-[var(--surface-2)]">
                  <tr className="border-t border-[var(--border-2)]">
                    <td />
                    <th scope="row" className="px-2 py-2 sm:px-3 text-left text-[12.5px] font-semibold text-[var(--ink-2)]">
                      {total !== null ? `Total, ${model.count} ${noun}s` : `Mean of ${noun}s (unweighted)`}
                    </th>
                    <td className="num px-2 py-2 text-right font-semibold sm:px-3 text-[var(--ink)]">
                      {formatValue(total ?? model.mean, measure, 'table', { domain: model.domain, derived: total === null })}
                    </td>
                    {rate && !isMobile && <td />}
                    {total !== null && !isMobile && <td className="num px-3 py-2 text-right text-[var(--ink-2)]">{formatShare(1)}</td>}
                    {hasChange && !isMobile && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        ) : rawRows.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center rounded-md border border-[var(--border)] text-[13px] text-[var(--ink-3)]">
            {query ? `No rows match “${query}”.` : `No published rows for ${year}.`}
          </div>
        ) : tableData && !isMobile ? (
          <div
            ref={rawViewportRef}
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
            className="min-h-0 flex-1 overflow-auto rounded-md border border-[var(--border)]"
          >
            <table className="w-full min-w-[34rem] border-collapse text-[13px]" aria-rowcount={rawRows.length + 1} aria-colcount={tableData.columns.length}>
              <thead className="sticky top-0 z-10 bg-[var(--surface-2)]">
                <tr>
                  {tableData.columns.map((column, i) => (
                    <th key={column} scope="col" className={`border-b border-[var(--border-2)] px-2 py-2 sm:px-3 text-[12px] font-semibold text-[var(--ink-2)] ${rawColumnDomains[i] ? 'text-right' : 'text-left'}`}>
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
                    <tr key={rowIndex} aria-rowindex={rowIndex + 2} style={{ height: DESKTOP_ROW_HEIGHT }} className="border-t border-rule/60 hover:bg-[var(--surface-2)]">
                      {row.map((cell, ci) => (
                        <td key={ci} className={`whitespace-nowrap px-3 ${rawColumnDomains[ci] ? 'num text-right text-[var(--ink)]' : 'text-left text-[var(--ink-2)]'}`}>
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
              <div key={rowIndex} className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
                {tableData.columns.map((col, ci) => (
                  <div key={ci} className="flex items-baseline justify-between gap-3 py-0.5">
                    <span className="shrink-0 text-[12px] text-[var(--ink-3)]">{col}</span>
                    <span className={`min-w-0 text-right text-[13px] ${rawColumnDomains[ci] ? 'num text-[var(--ink)]' : 'break-words text-[var(--ink-2)]'}`}>
                      {renderRawCell(row[ci], ci, row)}
                    </span>
                  </div>
                ))}
              </div>
            ))}
            {mobileVisible < rawRows.length && (
              <button type="button" onClick={() => setMobileVisible((n) => n + MOBILE_PAGE_SIZE)} className="min-h-[40px] w-full rounded-md border border-[var(--border-2)] text-[12.5px] font-semibold">
                Show {Math.min(MOBILE_PAGE_SIZE, rawRows.length - mobileVisible)} more rows
              </button>
            )}
          </div>
        ) : null}

        <footer className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--ink-3)]">
          <span>
            {effectiveView === 'regions'
              ? 'Select a row to select it on the map and in the plot. Rank 1 is the highest value.'
              : 'Numbers as published, grouped for reading; labels display-normalized.'}
          </span>
          <span className="flex gap-3">
            {dataset?.hasGeo && <button type="button" onClick={() => onOpenTab('map')} className="font-semibold text-[var(--accent)] underline underline-offset-[3px]">Show on map</button>}
            {dataset?.hasTime && <button type="button" onClick={() => onOpenTab('plots')} className="font-semibold text-[var(--accent)] underline underline-offset-[3px]">Plot over time</button>}
            <button type="button" onClick={() => onOpenTab('sources')} className="font-semibold text-[var(--accent)] underline underline-offset-[3px]">View source</button>
          </span>
        </footer>
      </div>
    </Box>
  )
}
