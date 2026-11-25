'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Box } from '@mui/material'
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown'
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp'
import type { MeasureSpec } from '@/types'
import type { RegionModel, RegionRow } from '@/lib/regionModel'
import { formatValue, measureUnitLabel } from '@/lib/formatDataValue'
import { useAnimatedScalar } from '@/hooks/useAnimatedScalar'

interface RankingsChartProps {
  model: RegionModel
  /** The displayed measure: rankings rank what the map shows. */
  measure: MeasureSpec
  /** What is shown: "Crime by District per 100,000 residents". */
  title?: string | null
  selected: string | null
  onSelect: (name: string) => void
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
  scaleMax,
  scaleMin,
  selected,
  playbackActive,
  durationMs,
  onSelect,
}: {
  row: RegionRow
  measure: MeasureSpec
  domain: number[]
  scaleMax: number
  scaleMin: number
  selected: boolean
  playbackActive: boolean
  durationMs: number
  onSelect: (name: string) => void
}) {
  const animated = useAnimatedScalar(row.value, playbackActive, durationMs)
  // Bars start at zero for non-negative data so lengths compare honestly.
  const floor = Math.min(0, scaleMin)
  const span = scaleMax - floor
  const pct = span > 0 ? Math.max(1.5, ((animated - floor) / span) * 100) : 1.5

  return (
    <button
      type="button"
      data-testid="ranking-row"
      aria-pressed={selected}
      onClick={() => onSelect(row.name)}
      className={`group w-full rounded-md border px-2 py-1.5 text-left transition-colors focus-visible:border-[var(--accent)] ${
        selected
          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
          : 'border-transparent hover:border-[var(--border-2)] hover:bg-[var(--surface-2)]'
      }`}
    >
      <div className="mb-1 flex items-baseline gap-2 text-[12.5px]">
        <span className="num w-6 shrink-0 text-right text-[11px] text-[var(--ink-3)]">{row.rank}</span>
        <span className={`min-w-0 flex-1 truncate text-[var(--ink)] ${selected ? 'font-bold' : 'font-semibold'}`} title={row.name}>
          {row.name}
        </span>
        <span className={`num shrink-0 ${selected ? 'font-semibold text-[var(--accent)]' : 'text-[var(--ink-2)]'}`}>
          {formatValue(animated, measure, 'table', { domain })}
        </span>
      </div>
      <div className="ml-8 h-[5px] overflow-hidden rounded-sm bg-[var(--surface-3)]">
        <div
          className="h-full rounded-sm"
          style={{
            width: `${pct}%`,
            background: selected
              ? 'var(--accent)'
              : 'linear-gradient(90deg, var(--gradient-2), var(--gradient-4) 60%, var(--gradient-5))',
          }}
        />
      </div>
    </button>
  )
}

/**
 * Ranked regions for the year on the map. Values share one precision and the
 * unit is named once in the header; the selected region is always listed,
 * pinned below the top rows when it ranks lower.
 */
export default function RankingsChart({
  model,
  measure,
  title = null,
  selected,
  onSelect,
  defaultCollapsed = false,
  playbackActive = false,
  animationDurationMs = 400,
}: RankingsChartProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed)
  const [autoCollapsed, setAutoCollapsed] = useState(false)
  const [manualExpandOverride, setManualExpandOverride] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  const selectedRow = selected ? model.byName.get(selected.toLowerCase()) ?? null : null
  const rows = useMemo(() => model.rows.slice(0, VISIBLE_ROWS), [model.rows])
  const pinned = selectedRow && selectedRow.rank > VISIBLE_ROWS && !rows.includes(selectedRow) ? selectedRow : null
  const unit = measureUnitLabel(measure, 'table')
  const maxValue = model.rows[0]?.value ?? 1
  const minValue = model.rows[model.rows.length - 1]?.value ?? 0
  const scaleMax = useAnimatedScalar(maxValue, playbackActive, animationDurationMs)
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

  return (
    <Box
      ref={rootRef}
      data-testid="rankings-panel"
      className="flex max-h-[calc(100dvh-var(--command-rail-top)-var(--map-timeline-clearance)-4.5rem)] flex-col overflow-hidden rounded-md border border-rule/90 bg-surface/95 p-2 shadow-[var(--shadow-md)] backdrop-blur-sm"
      sx={{ color: 'var(--on-surface)' }}
    >
      <button
        type="button"
        className="mb-1 flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[var(--surface-2)]"
        onClick={handleToggleCollapsed}
        aria-expanded={!effectiveCollapsed}
      >
        <span className="min-w-0">
          <span className="flex items-baseline gap-2">
            <span className="term-label">Top Regions</span>
            <span className="num unit">{model.year}</span>
          </span>
          <span className="unit line-clamp-2 !whitespace-normal leading-snug" title={shown}>{shown}</span>
        </span>
        {effectiveCollapsed ? (
          <KeyboardArrowDownIcon fontSize="small" sx={{ color: 'var(--ink-3)' }} />
        ) : (
          <KeyboardArrowUpIcon fontSize="small" sx={{ color: 'var(--ink-3)' }} />
        )}
      </button>
      {!effectiveCollapsed && (
        <Box ref={listRef} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto" role="list" aria-label={`Regions ranked by value, ${model.year}`}>
          {rows.map((row) => (
            <div role="listitem" key={row.name}>
              <RankingRow
                row={row}
                measure={measure}
                domain={model.domain}
                scaleMax={scaleMax}
                scaleMin={minValue}
                selected={row === selectedRow}
                playbackActive={playbackActive}
                durationMs={animationDurationMs}
                onSelect={onSelect}
              />
            </div>
          ))}
          {pinned && (
            <div role="listitem" className="mt-1 border-t border-dashed border-[var(--border-2)] pt-1">
              <RankingRow
                row={pinned}
                measure={measure}
                domain={model.domain}
                scaleMax={scaleMax}
                scaleMin={minValue}
                selected
                playbackActive={playbackActive}
                durationMs={animationDurationMs}
                onSelect={onSelect}
              />
            </div>
          )}
          {model.count > VISIBLE_ROWS && (
            <p className="px-2 pb-0.5 pt-1.5 text-[12px] text-[var(--ink-3)]">
              Top {VISIBLE_ROWS} of {model.count} {levelNoun}. The Table tab lists all.
            </p>
          )}
        </Box>
      )}
    </Box>
  )
}
