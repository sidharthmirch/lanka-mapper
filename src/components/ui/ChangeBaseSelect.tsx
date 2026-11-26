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
export default function ChangeBaseSelect({ label = 'Change from', className = '' }: { label?: string; className?: string }) {
  const id = useId()
  const { base, setBase, years, year } = useAppStore(useShallow((s) => ({
    base: s.changeBase,
    setBase: s.setChangeBase,
    years: s.datasetManifest.find((d) => d.id === s.currentDataset)?.years ?? NO_YEARS,
    year: s.currentYear,
  })))
  const options = changeBaseOptions(years, year)
  if (options.length === 0) return null
  // A chosen year that is not earlier than this one is kept, but this view falls back to the previous observation.
  const value = base !== null && options.includes(base) ? String(base) : ''
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-s text-ink-2">{label}</label>
      <select
        id={id}
        value={value}
        onChange={(e) => setBase(e.target.value ? Number(e.target.value) : null)}
        className="num h-8 rounded border border-rule-strong bg-surface px-1.5 text-s font-semibold text-ink hover:border-ink"
      >
        <option value="">Previous observation</option>
        {options.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </span>
  )
}
