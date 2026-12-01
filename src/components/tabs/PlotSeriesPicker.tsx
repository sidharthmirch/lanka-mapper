'use client'

import { useMemo, useState } from 'react'
import CheckIcon from '@mui/icons-material/Check'
import { assignSeriesColors, MAX_SERIES_COLORS, seriesPalette } from '@/lib/seriesPalette'
import { nextLargestSeries, orderSeriesByMagnitude } from '@/lib/seriesOrder'

interface PlotSeriesPickerProps {
  seriesNames: string[]
  /** Selected names. */
  selected: string[]
  /** Values per series as plotted (rates when normalised): sets the largest-first order and swatch colours. */
  seriesData: Record<string, Record<number, number>>
  /** Selected and pinned regions: always drawn and coloured first, as on the plot. */
  priority?: string[]
  onChange: (names: string[]) => void
  isDark: boolean
}

const SHOW_FILTER_THRESHOLD = 7
const ALL_SERIES_CONFIRM_THRESHOLD = 12

/**
 * Series picker for the Plots tab. Full-width rows, because long names ("Eligible for university
 * admission as a percentage of number sat for GCE (A or L)") are unreadable truncated. Selecting
 * appends, so line colours keep their order; a filter appears once the list is long.
 */
export default function PlotSeriesPicker({ seriesNames, selected, seriesData, priority = [], onChange, isDark }: PlotSeriesPickerProps) {
  const [query, setQuery] = useState('')
  const palette = seriesPalette(isDark)

  const selectedSet = useMemo(() => new Set(selected), [selected])
  // Largest → smallest, matching the chart's line order.
  const orderedAll = useMemo(() => orderSeriesByMagnitude(seriesData, seriesNames), [seriesData, seriesNames])
  const orderedSelected = useMemo(() => orderedAll.filter((n) => selectedSet.has(n)), [orderedAll, selectedSet])
  // The same assignment as the plot, so a swatch always matches its line.
  const colorOf = useMemo(() => {
    const lower = new Map(orderedSelected.map((n) => [n.toLowerCase(), n]))
    const keys = priority.map((p) => lower.get(p.toLowerCase())).filter((n): n is string => Boolean(n))
    return assignSeriesColors(orderedSelected, palette, keys)
  }, [orderedSelected, palette, priority])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return orderedAll
    return orderedAll.filter((n) => n.toLowerCase().includes(q))
  }, [orderedAll, query])

  const allOn = seriesNames.length > 0 && seriesNames.every((n) => selectedSet.has(n))
  const nextLargest = useMemo(() => {
    const next = nextLargestSeries(seriesData, selected)
    return next && seriesNames.includes(next) ? next : null
  }, [seriesData, selected, seriesNames])

  const toggle = (name: string) => {
    if (selectedSet.has(name)) {
      onChange(selected.filter((n) => n !== name))
    } else {
      onChange([...selected, name])
    }
  }

  return (
    <div
      role="group"
      aria-label="Series on plot"
      className="overflow-hidden rounded border border-rule bg-surface"
    >
      <div className="flex items-center justify-between gap-2 border-b border-rule bg-fill px-3 py-1.5">
        <div className="flex items-baseline gap-2">
          <span className="label">Series on plot</span>
          <span className="num text-s text-ink-3">
            {selected.length} of {seriesNames.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (nextLargest) onChange([...selected, nextLargest])
            }}
            disabled={!nextLargest}
            title={nextLargest ? `Add ${nextLargest}, the largest series not yet drawn` : 'Every series is drawn'}
            className="min-h-[26px] rounded border border-rule-strong bg-surface px-2 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule disabled:cursor-not-allowed disabled:border-rule disabled:text-ink-3 disabled:hover:bg-surface"
          >
            Add highest
          </button>
          <button
            type="button"
            onClick={() => {
              if (
                seriesNames.length > ALL_SERIES_CONFIRM_THRESHOLD
                && typeof window !== 'undefined'
                && !window.confirm(`Plot all ${seriesNames.length} series? Large selections can slow the chart.`)
              ) {
                return
              }
              onChange(seriesNames)
            }}
            disabled={allOn}
            className="min-h-[26px] rounded border border-rule-strong bg-surface px-2 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule disabled:cursor-not-allowed disabled:border-rule disabled:text-ink-3 disabled:hover:bg-surface"
          >
            All
          </button>
          <button
            type="button"
            onClick={() => onChange([])}
            disabled={selected.length === 0}
            className="min-h-[26px] rounded border border-rule-strong bg-surface px-2 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule disabled:cursor-not-allowed disabled:border-rule disabled:text-ink-3 disabled:hover:bg-surface"
          >
            None
          </button>
        </div>
      </div>

      {seriesNames.length >= SHOW_FILTER_THRESHOLD && (
        <div className="border-b border-rule p-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter series…"
            aria-label="Filter series"
            className="w-full rounded border border-rule-strong bg-surface px-2.5 py-1.5 text-m text-ink placeholder:text-ink-3 hover:border-ink focus-visible:border-focus focus-visible:outline-offset-0"
          />
        </div>
      )}

      <ul className="max-h-[238px] overflow-y-auto overscroll-contain py-1">
        {filtered.length === 0 ? (
          <li className="px-3 py-6 text-center text-s text-ink-3">No series match “{query}”.</li>
        ) : (
          filtered.map((name) => {
            const on = selectedSet.has(name)
            const color = colorOf.get(name)
            return (
              <li key={name}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(name)}
                  className="flex w-full items-start gap-2.5 px-3 py-1.5 text-left hover:bg-fill active:bg-rule"
                >
                  <span
                    aria-hidden
                    className={`mt-0.5 grid h-[15px] w-[15px] shrink-0 place-items-center rounded border ${
                      on ? 'border-ink bg-ink' : 'border-rule-strong bg-surface'
                    }`}
                  >
                    {on && <CheckIcon sx={{ fontSize: 12, color: 'var(--ground)' }} />}
                  </span>
                  <span className="min-w-0 flex-1 break-words text-s text-ink">
                    {name}
                  </span>
                  {on && color && (
                    <span
                      aria-hidden
                      className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: color }}
                      title="Line colour on plot"
                    />
                  )}
                  {on && !color && (
                    <span
                      className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border border-ink-3"
                      title={`Not drawn: the plot shows at most ${MAX_SERIES_COLORS} lines`}
                    >
                      <span className="sr-only">Not drawn: the plot shows at most {MAX_SERIES_COLORS} lines</span>
                    </span>
                  )}
                </button>
              </li>
            )
          })
        )}
      </ul>
    </div>
  )
}
