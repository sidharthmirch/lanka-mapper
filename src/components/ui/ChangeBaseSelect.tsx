'use client'

import { useId } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { changeBaseOptions } from '@/lib/changeBase'

const NO_YEARS: number[] = []

/**
 * The year change is measured from, shared by the table, the region profile,
 * the map tooltip and the indexed plot. "Previous observation" keeps each
 * region's own last value; a year measures every region from that year.
 */
export default function ChangeBaseSelect({ label = 'Change from', className = '', choices, autoLabel = 'Previous observation', inUse }: {
  label?: string
  className?: string
  /** Years to offer instead of every year before the current one (the indexed plot offers its whole window). */
  choices?: readonly number[]
  /** Text of the "no year chosen" option, naming what the view falls back to. */
  autoLabel?: string
  /** The base the view actually measured from; a chosen year the view could not use shows as the fallback. */
  inUse?: number | null
}) {
  const id = useId()
  const { base, setBase, years, year } = useAppStore(useShallow((s) => ({
    base: s.changeBase,
    setBase: s.setChangeBase,
    years: s.datasetManifest.find((d) => d.id === s.currentDataset)?.years ?? NO_YEARS,
    year: s.currentYear,
  })))
  const options = choices ? [...choices].sort((a, b) => a - b) : changeBaseOptions(years, year)
  if (options.length === 0) return null
  // A chosen year that is not earlier than this one is kept, but this view falls back to the previous observation.
  const usable = base !== null && options.includes(base) && (inUse === undefined || inUse === base)
  const value = usable ? String(base) : ''
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-s text-ink-2">{label}</label>
      <select
        id={id}
        value={value}
        onChange={(e) => setBase(e.target.value ? Number(e.target.value) : null)}
        className="num h-8 rounded border border-rule-strong bg-surface px-1.5 text-s font-semibold text-ink hover:border-ink"
      >
        <option value="">{autoLabel}</option>
        {options.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </span>
  )
}
