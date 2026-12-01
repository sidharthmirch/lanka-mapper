'use client'

import type { KeyboardEvent, ReactNode } from 'react'
import type { MeasureSpec } from '@/types'
import type { PlotDataProfile, SeriesData } from '@/lib/plotLens'
import { SERIES_MUTED } from '@/lib/seriesPalette'
import { NO_DATA_STYLE } from '@/lib/mapPalette'
import { hoverEnter, hoverLeave } from '@/store/hover'

/** What every lens body receives from the Plots frame (TimeSeriesChart). */
export interface LensViewProps {
  seriesData: SeriesData
  /** Observed years in the plot window, ascending. */
  years: number[]
  measure: MeasureSpec
  profile: PlotDataProfile
  /** The picker's series that get a hue (at most five), in display order. */
  picked: string[]
  colorOf: Map<string, string>
  selectedKey: string | null
  compared: Set<string>
  hoveredKey: string | null
  currentYear: number
  onSelectRegion: (name: string) => void
  onYearChange: (year: number) => void
  isDark: boolean
  /** Id of the text equivalent (D89) the figure points at. */
  summaryId: string
  /** "Crime by District per 100,000 residents", for the figure's label. */
  title: string
  /** Short name for a direct label (the phrase every series shares removed). */
  labelOf: (name: string) => string
}

export const mutedInk = (isDark: boolean) => (isDark ? SERIES_MUTED.dark : SERIES_MUTED.light)

/** Hover in the plot echoes in every other view (src/store/hover.ts). */
export function hoverHandlers(name: string) {
  return {
    onMouseEnter: () => hoverEnter(name, 'plot'),
    onMouseLeave: () => hoverLeave(name, 'plot'),
    onFocus: () => hoverEnter(name, 'plot'),
    onBlur: () => hoverLeave(name, 'plot'),
  }
}

/**
 * A chart mark that selects something (a year tick, a series): reachable with
 * Tab and pressed with Enter or Space, named for what it does, so the plot is
 * not mouse-only. Spread onto the SVG element that carries the click.
 */
export function pressable(label: string, onPress: () => void) {
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': label,
    onClick: onPress,
    onKeyDown: (e: KeyboardEvent<SVGElement>) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      onPress()
    },
    style: { cursor: 'pointer' },
  } as const
}

/** Shorten a label to `max` characters with an ellipsis. */
export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text
}

/** SVG pattern for no-data cells: the map's hatch, never a palette colour (R7.1). */
export function NoDataPattern({ id, isDark }: { id: string; isDark: boolean }) {
  const s = isDark ? NO_DATA_STYLE.dark : NO_DATA_STYLE.light
  return (
    <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="5" height="5" fill={s.fill} />
      <line x1="0" y1="0" x2="0" y2="5" stroke={s.hatch} strokeWidth="1.5" />
    </pattern>
  )
}

/** Line under the chart: what the view shows, n, and what is left out (D46, D60). */
export function LensCaption({ children }: { children: ReactNode }) {
  return <p className="mt-1.5 text-s text-ink-3">{children}</p>
}

/** "and 12 more: A, B, C …" for omitted series (D60). */
export function omittedText(names: readonly string[], shown = 6): string {
  if (names.length === 0) return ''
  const head = names.slice(0, shown).join(', ')
  return names.length > shown ? `${head} and ${names.length - shown} more` : head
}

/** A labelled year chooser on a lens (the slope's two ends). Keyboard operable. */
export function YearSelect({ years, year, onChange, id, label = 'Year' }: { years: readonly number[]; year: number; onChange: (y: number) => void; id: string; label?: string }) {
  if (years.length < 2) return <span className="num text-m font-bold text-ink">{year}</span>
  return (
    <span className="flex items-center gap-1.5">
      <label htmlFor={id} className="text-s text-ink-2">{label}</label>
      <select
        id={id}
        data-touch-target
        value={year}
        onChange={(e) => onChange(Number(e.target.value))}
        className="num h-8 rounded border border-rule-strong bg-surface px-1.5 text-m font-semibold text-ink hover:border-ink"
      >
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </span>
  )
}

/** The shared year when the window has it, else the latest year in the window. */
export function lensYear(years: readonly number[], currentYear: number): number | undefined {
  return years.includes(currentYear) ? currentYear : years[years.length - 1]
}
