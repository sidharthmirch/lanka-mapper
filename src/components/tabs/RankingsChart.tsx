'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Box } from '@mui/material'
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown'
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp'
import type { MeasureSpec } from '@/types'
import type { RegionModel, RegionRow } from '@/lib/regionModel'
import { formatValue, measureUnitLabel } from '@/lib/formatDataValue'
import { rankingMark, type RankingScale } from '@/lib/rankingScale'
import { summarizeRanking } from '@/lib/viewSummary'
import type { ValueQuality } from '@/lib/qualityRegister'
import { hoverEnter, hoverLeave, useHoveredElsewhere } from '@/store/hover'
import { useAnimatedScalar } from '@/hooks/useAnimatedScalar'
import SuspectMark, { WithheldLine } from '@/components/ui/SuspectMark'
import { FloatingPanelControls } from '@/components/map/FloatingPanel'

interface RankingsChartProps {
  model: RegionModel
  /** The displayed measure: rankings rank what the map shows. */
  measure: MeasureSpec
  /** One scale over every year of the displayed series (src/lib/rankingScale.ts). */
  scale: RankingScale
  /** The series spans more than one year: the caption says the scale is shared. */
  multiYear?: boolean
  /** What is shown: "Crime by District per 100,000 residents". */
  title?: string | null
  selected: string | null
  onSelect: (name: string) => void
  /** Flag on a region in the year on screen (suspect values get the mark). */
  qualityAt?: (region: string) => ValueQuality | null
  /** Start collapsed (phones): the list opens on demand instead of covering the map. */
  defaultCollapsed?: boolean
  /** Ease value text and bar width between playback frames. */
  playbackActive?: boolean
  animationDurationMs?: number
}

const VISIBLE_ROWS = 12

function RankingRow({
  row,
  measure,
  domain,
  scale,
  selected,
  hovered,
  quality,
  playbackActive,
  durationMs,
  onSelect,
}: {
  row: RegionRow
  measure: MeasureSpec
  domain: number[]
  scale: RankingScale
  selected: boolean
  hovered: boolean
  quality: ValueQuality | null
  playbackActive: boolean
  durationMs: number
  onSelect: (name: string) => void
}) {
  // Only the bar eases between years; the figure is always the published one.
  const animated = useAnimatedScalar(row.value, playbackActive, durationMs)
  // One scale for every year (D57); a value at the baseline draws no bar (D39).
  const mark = rankingMark(animated, scale)
  const baseline = scale.baseline !== null && scale.encoding !== 'bar' ? rankingMark(scale.baseline, { ...scale, encoding: 'dot' }).left : null
  // Bars encode length only, so they stay neutral; the selected bar is the darkest ink (D31).
  const fill = selected ? 'var(--ink)' : 'var(--ink-3)'

  return (
    <button
      type="button"
      data-testid="ranking-row"
      data-hovered={hovered || undefined}
      aria-pressed={selected}
      onClick={() => onSelect(row.name)}
      onMouseEnter={() => hoverEnter(row.name, 'rankings')}
      onMouseLeave={() => hoverLeave(row.name, 'rankings')}
      onFocus={() => hoverEnter(row.name, 'rankings')}
      onBlur={() => hoverLeave(row.name, 'rankings')}
      className={`group w-full rounded border px-1.5 py-1 text-left active:bg-rule ${
        selected
          ? 'border-ink bg-surface'
          : hovered
            ? 'border-ink bg-fill'
            : 'border-transparent hover:border-rule-strong hover:bg-fill'
      }`}
    >
      <div className="mb-1 flex items-center gap-2 text-m">
        <span className={`plate shrink-0 ${selected ? 'plate-current' : 'plate-ink'}`}>{row.rank}</span>
        <span className={`min-w-0 flex-1 truncate text-ink ${selected ? 'font-bold' : 'font-semibold'}`} title={row.name}>
          {row.name}
        </span>
        {quality?.action === 'flag' && <SuspectMark text={quality.text} size={12} focusable={false} />}
        <span className={`num shrink-0 ${selected ? 'font-bold text-ink' : 'text-ink-2'}`}>
          {formatValue(row.value, measure, 'table', { domain })}
        </span>
      </div>
      <div aria-hidden className="relative ml-8 h-[4px] bg-fill">
        {baseline !== null && <span className="absolute -top-[2px] h-[8px] w-px bg-ink-2" style={{ left: `${baseline}%` }} />}
        {scale.encoding === 'dot' ? (
          <span
            data-bar
            className="absolute top-1/2 h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ left: `${mark.left}%`, background: fill }}
          />
        ) : (
          <span
            data-bar
            className="absolute inset-y-0"
            style={{ left: `${mark.left}%`, width: `${mark.width}%`, background: fill }}
          />
        )}
      </div>
    </button>
  )
}

/** One plain sentence on how to read the marks. */
function scaleCaption(scale: RankingScale, measure: MeasureSpec, domain: number[], multiYear: boolean): string {
  const shared = multiYear ? ' One scale for all years.' : ''
  if (scale.encoding === 'dot') {
    return scale.baseline !== null
      ? `Dots on a common scale; the tick marks ${formatValue(scale.baseline, measure, 'inline', { domain, withUnit: false })}.${shared}`
      : `Dots on a common scale.${shared}`
  }
  if (scale.encoding === 'diverging') {
    return `Bars grow left or right from ${formatValue(scale.baseline ?? 0, measure, 'inline', { domain, withUnit: false })}.${shared}`
  }
  return `Bars start at zero.${shared}`
}

/**
 * Ranked regions for the year on the map. Values share one precision and the
 * unit is named once in the header; the selected region is always listed,
 * pinned below the top rows when it ranks lower. Bars keep one scale across
 * every year of the series, so a bar's length means the same in every frame.
 */
export default function RankingsChart({
  model,
  measure,
  scale,
  multiYear = false,
  title = null,
  selected,
  onSelect,
  qualityAt,
  defaultCollapsed = false,
  playbackActive = false,
  animationDurationMs = 400,
}: RankingsChartProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed)
  const [autoCollapsed, setAutoCollapsed] = useState(false)
  const [manualExpandOverride, setManualExpandOverride] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const summaryId = useId()
  const hoveredElsewhere = useHoveredElsewhere('rankings')

  const selectedRow = selected ? model.byName.get(selected.toLowerCase()) ?? null : null
  const rows = useMemo(() => model.rows.slice(0, VISIBLE_ROWS), [model.rows])
  const pinned = selectedRow && selectedRow.rank > VISIBLE_ROWS && !rows.includes(selectedRow) ? selectedRow : null
  const unit = measureUnitLabel(measure, 'table')
  const effectiveCollapsed = collapsed || (autoCollapsed && !manualExpandOverride)

  useEffect(() => {
    const updateOverflowState = () => {
      const constrainedViewport = window.matchMedia('(max-width: 767px), (max-height: 720px)').matches
      if (!constrainedViewport) {
        setAutoCollapsed(false)
        setManualExpandOverride(false)
        return
      }
      const list = listRef.current
      if (!list) return
      const overflowing = list.scrollHeight > list.clientHeight + 1
      setAutoCollapsed(overflowing)
      if (!overflowing) setManualExpandOverride(false)
    }

    updateOverflowState()
    const observer = new ResizeObserver(updateOverflowState)
    if (rootRef.current) observer.observe(rootRef.current)
    if (listRef.current) observer.observe(listRef.current)
    window.addEventListener('resize', updateOverflowState)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', updateOverflowState)
    }
  }, [rows.length])

  const handleToggleCollapsed = () => {
    if (effectiveCollapsed) {
      setCollapsed(false)
      setManualExpandOverride(true)
      return
    }
    setCollapsed(true)
    setManualExpandOverride(false)
  }

  const levelNoun = model.level === 'province' ? 'provinces' : 'districts'
  const shown = title
    ? (!unit || title.includes(unit) ? title : `${title} · ${unit}`)
    : unit || `${model.count} ${levelNoun}`
  const summary = summarizeRanking({
    measure: shown,
    year: model.year,
    values: model.rows,
    expected: model.expectedCount,
    noun: levelNoun,
    format: (v) => formatValue(v, measure, 'inline', { domain: model.domain, withUnit: false }),
  })
  const coverage = model.count < model.expectedCount
    ? `${model.count} of ${model.expectedCount} ${levelNoun} have a value for ${model.year}.`
    : null

  const rowProps = (row: RegionRow) => ({
    row,
    measure,
    domain: model.domain,
    scale,
    hovered: hoveredElsewhere === row.name.toLowerCase(),
    quality: qualityAt?.(row.name) ?? null,
    playbackActive,
    durationMs: animationDurationMs,
    onSelect,
  })

  return (
    <Box
      ref={rootRef}
      data-testid="rankings-panel"
      className="flex max-h-[calc(100dvh-var(--command-rail-top)-var(--map-timeline-clearance)-4.5rem)] flex-col overflow-hidden rounded border border-rule bg-surface p-1.5 text-ink shadow-float"
    >
      {/* The heading is the card's first line; a floating card's move and close buttons end it. */}
      <div className="mb-1 flex items-start gap-0.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded px-1.5 py-1 text-left hover:bg-fill active:bg-rule"
          onClick={handleToggleCollapsed}
          aria-expanded={!effectiveCollapsed}
        >
          <span className="min-w-0">
            <span className="flex items-baseline gap-2">
              <span className="font-semi text-m font-bold text-ink">Top Regions</span>
              <span className="num text-s text-ink-2">{model.year}</span>
            </span>
            {/* The rail names the dataset and how it is shown; the card repeats only the unit. */}
            <span className="block text-s text-ink-3 line-clamp-2" title={shown}>{unit || shown}</span>
          </span>
          {effectiveCollapsed ? (
            <KeyboardArrowDownIcon fontSize="small" sx={{ color: 'var(--ink-2)' }} />
          ) : (
            <KeyboardArrowUpIcon fontSize="small" sx={{ color: 'var(--ink-2)' }} />
          )}
        </button>
        <FloatingPanelControls />
      </div>
      <p id={summaryId} data-testid="view-summary" className="sr-only">{summary}</p>
      {!effectiveCollapsed && (
        <Box
          ref={listRef}
          className="min-h-0 flex-1 space-y-0.5 overflow-y-auto"
          role="list"
          aria-label={`Regions ranked by value, ${model.year}`}
          aria-describedby={summaryId}
        >
          {rows.map((row) => (
            <div role="listitem" key={row.name}>
              <RankingRow {...rowProps(row)} selected={row === selectedRow} />
            </div>
          ))}
          {pinned && (
            <div role="listitem" className="mt-1 border-t border-dashed border-rule-strong pt-1">
              <RankingRow {...rowProps(pinned)} selected />
            </div>
          )}
          <div className="space-y-0.5 px-1.5 pb-0.5 pt-1.5 text-s text-ink-3">
            {model.count > VISIBLE_ROWS && <p>Top {VISIBLE_ROWS} of {model.count} {levelNoun}; all are in Table.</p>}
            {coverage && <p>{coverage}</p>}
            <WithheldLine level={model.level} qualityAt={qualityAt} />
            <p>{scaleCaption(scale, measure, model.domain, multiYear)}</p>
          </div>
        </Box>
      )}
    </Box>
  )
}
