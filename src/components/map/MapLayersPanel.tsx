'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Switch } from '@mui/material'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import VerticalAlignBottomIcon from '@mui/icons-material/VerticalAlignBottom'
import { useShallow } from 'zustand/react/shallow'
import type { FeatureCollection, Point } from 'geojson'
import type { MeasureSpec } from '@/types'
import { useAppStore } from '@/store'
import { PLANT_CATEGORIES, plantCategory, REFERENCE_DETAILS, REFERENCE_LAYER_STYLE, type ReferenceDetail } from '@/lib/mapLayerPalette'
import { onRadioGroupKeyDown } from '@/lib/radioGroupKeys'
import { formatCount, formatValue } from '@/lib/formatDataValue'
import CebLivePanel from '@/components/map/CebLivePanel'

const PUBLIC_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
const MEGAWATTS: MeasureSpec = { kind: 'quantity', unit: 'MW', scale: 1, additive: true }

function LayerSwitch({ swatch, label, hint, checked, onChange, children }: {
  swatch: ReactNode
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
  /** Settings for the layer, shown while it is on. */
  children?: ReactNode
}) {
  return (
    <div className="rounded">
      <label data-touch-target className="flex cursor-pointer items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-fill">
        <span className="flex min-w-0 items-center gap-2">
          <span aria-hidden className="flex w-4 shrink-0 justify-center">{swatch}</span>
          <span className="min-w-0">
            <span className="block text-m font-semibold text-ink">{label}</span>
            {hint && <span className="block text-s text-ink-3">{hint}</span>}
          </span>
        </span>
        <Switch size="small" checked={checked} onChange={(_, v) => onChange(v)} inputProps={{ 'aria-label': label }} />
      </label>
      {checked && children && <div className="mb-1 ml-7 mr-1.5 space-y-1.5">{children}</div>}
    </div>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-s text-ink-2 hover:text-ink">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--ink)]" />
      {label}
    </label>
  )
}

/** How much of a line layer to draw; the three labels name what each step adds. */
function DetailChoice({ label, labels, value, onChange }: {
  label: string
  labels: Record<ReferenceDetail, string>
  value: ReferenceDetail
  onChange: (detail: ReferenceDetail) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onRadioGroupKeyDown} className="grid grid-cols-3 gap-0.5 rounded border border-rule-strong bg-surface p-0.5">
      {REFERENCE_DETAILS.map((d) => (
        <button
          key={d}
          type="button"
          role="radio"
          aria-checked={value === d}
          tabIndex={value === d ? 0 : -1}
          onClick={() => onChange(d)}
          className={`min-h-[28px] rounded border px-1 text-s font-semibold leading-tight ${value === d ? 'option-on' : 'border-transparent text-ink-2 hover:bg-fill hover:text-ink active:bg-rule'}`}
        >
          {labels[d]}
        </button>
      ))}
    </div>
  )
}

/** Plant counts and capacity by category, read from the same file the map draws. */
function usePlantSummary(enabled: boolean): Map<string, { count: number; mw: number }> | null {
  const [summary, setSummary] = useState<Map<string, { count: number; mw: number }> | null>(null)
  useEffect(() => {
    if (!enabled || summary) return undefined
    let cancelled = false
    void fetch(`${PUBLIC_BASE_PATH}/data/sri-lanka-power-plants.geojson`)
      .then((r) => r.json() as Promise<FeatureCollection<Point, { segment?: string; capMw?: number | null }>>)
      .then((fc) => {
        const map = new Map<string, { count: number; mw: number }>()
        for (const f of fc.features) {
          const id = plantCategory(f.properties.segment).id
          const entry = map.get(id) ?? { count: 0, mw: 0 }
          entry.count += 1
          entry.mw += typeof f.properties.capMw === 'number' ? f.properties.capMw : 0
          map.set(id, entry)
        }
        if (!cancelled) setSummary(map)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [enabled, summary])
  return summary
}

/**
 * Reference layers for reading the map in context: water (rivers, basins) and
 * energy (plants, the grid that carries their power, the national generation
 * mix). Each switch says what the layer adds; a layer's settings appear only
 * while it is on. Plant types double as the plant legend and its filter.
 */
export default function MapLayersPanel({ isDark }: { isDark: boolean }) {
  const s = useAppStore(useShallow((st) => ({
    showRivers: st.showRivers,
    showBasins: st.showBasins,
    showPlants: st.showPlants,
    showGrid: st.showGrid,
    showCebLive: st.showCebLive,
    cebFloating: st.cebFloating,
    plantCategories: st.plantCategories,
    showRiverLabels: st.showRiverLabels,
    showBasinLabels: st.showBasinLabels,
    riverDetail: st.riverDetail,
    basinDetail: st.basinDetail,
    gridDetail: st.gridDetail,
    setReferenceDetail: st.setReferenceDetail,
    setShowRivers: st.setShowRivers,
    setShowBasins: st.setShowBasins,
    setShowPlants: st.setShowPlants,
    setShowGrid: st.setShowGrid,
    setShowCebLive: st.setShowCebLive,
    setCebFloating: st.setCebFloating,
    setPlantCategories: st.setPlantCategories,
    setShowRiverLabels: st.setShowRiverLabels,
    setShowBasinLabels: st.setShowBasinLabels,
  })))
  const ref = isDark ? REFERENCE_LAYER_STYLE.dark : REFERENCE_LAYER_STYLE.light
  const summary = usePlantSummary(s.showPlants)
  const shownMw = useMemo(() => {
    if (!summary) return null
    let mw = 0
    let count = 0
    for (const id of s.plantCategories) {
      mw += summary.get(id)?.mw ?? 0
      count += summary.get(id)?.count ?? 0
    }
    return { mw, count }
  }, [summary, s.plantCategories])

  const toggleCategory = (id: string) => {
    const next = s.plantCategories.includes(id) ? s.plantCategories.filter((c) => c !== id) : [...s.plantCategories, id]
    s.setPlantCategories(next)
  }

  return (
    <section
      aria-label="Map layers"
      data-testid="map-layers-panel"
      className="pointer-events-auto max-h-[min(34rem,calc(100dvh-16rem))] min-h-0 w-full overflow-y-auto rounded border border-rule bg-surface p-2 shadow-float"
    >
      <h3 className="label px-1.5 pb-0.5">Water</h3>
      <LayerSwitch
        swatch={<span className="h-[3px] w-4 rounded-full" style={{ background: ref.river }} />}
        label="Rivers"
        hint="Major rivers bold; streams appear as you zoom in"
        checked={s.showRivers}
        onChange={s.setShowRivers}
      >
        <DetailChoice
          label="Rivers drawn"
          labels={{ main: 'Main rivers', more: '+ Tributaries', all: '+ Streams' }}
          value={s.riverDetail}
          onChange={(d) => s.setReferenceDetail('river', d)}
        />
        <Check label="Names on major rivers" checked={s.showRiverLabels} onChange={s.setShowRiverLabels} />
      </LayerSwitch>
      <LayerSwitch
        swatch={<span className="h-3 w-4 rounded border border-dashed" style={{ borderColor: ref.basin }} />}
        label="River basins"
        hint="Watersheds; the largest are named first"
        checked={s.showBasins}
        onChange={s.setShowBasins}
      >
        <DetailChoice
          label="Basin borders drawn"
          labels={{ main: 'Largest 12', more: 'Largest 30', all: 'All' }}
          value={s.basinDetail}
          onChange={(d) => s.setReferenceDetail('basin', d)}
        />
        <Check label="Basin names" checked={s.showBasinLabels} onChange={s.setShowBasinLabels} />
      </LayerSwitch>

      <h3 className="label mt-2 border-t border-rule px-1.5 pb-0.5 pt-2">Energy</h3>
      <LayerSwitch
        swatch={<span className="flex gap-0.5">{PLANT_CATEGORIES.slice(0, 3).map((c) => <span key={c.id} className="h-1.5 w-1.5 rounded-full" style={{ background: c.color }} />)}</span>}
        label="Power plants"
        hint="Turns the grid on with them. Click a plant for details."
        checked={s.showPlants}
        onChange={s.setShowPlants}
      >
        <div role="group" aria-label="Plant types shown" className="grid grid-cols-2 gap-1">
          {PLANT_CATEGORIES.map((c) => {
            const on = s.plantCategories.includes(c.id)
            const stats = summary?.get(c.id)
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleCategory(c.id)}
                className={`flex min-h-[30px] items-center gap-1.5 rounded border px-1.5 text-left text-s ${on ? 'border-rule-strong bg-surface text-ink hover:border-ink active:bg-fill' : 'border-dashed border-rule text-ink-3 hover:border-rule-strong hover:text-ink-2 active:bg-fill'}`}
              >
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full border border-ink" style={{ background: on ? c.color : 'transparent' }} />
                <span className="min-w-0 flex-1 truncate font-semibold">{c.label}</span>
                {stats && <span className="num text-ink-3">{formatCount(stats.count)}</span>}
              </button>
            )
          })}
        </div>
        <p className="text-s text-ink-3">
          {shownMw ? <><span className="num">{formatCount(shownMw.count)}</span> plants, <span className="num">{formatValue(shownMw.mw, MEGAWATTS, 'tooltip')}</span> shown. </> : null}
          Circle area is capacity; a dashed circle is an approximate site.
        </p>
      </LayerSwitch>
      <LayerSwitch
        swatch={<span className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: ref.grid }} />}
        label="Transmission grid"
        hint="Thicker lines carry higher voltage (220 kV, 132 kV)"
        checked={s.showGrid}
        onChange={s.setShowGrid}
      >
        <DetailChoice
          label="Grid lines drawn"
          labels={{ main: '220 kV', more: '132 kV +', all: 'All lines' }}
          value={s.gridDetail}
          onChange={(d) => s.setReferenceDetail('grid', d)}
        />
      </LayerSwitch>
      <LayerSwitch
        swatch={<span className="flex h-2.5 w-4 overflow-hidden rounded border border-rule-strong"><span className="w-1/2 bg-ink-3" /><span className="w-1/2 bg-ink-2" /></span>}
        label="Generation mix"
        hint="CEB national reading, with its time"
        checked={s.showCebLive}
        onChange={s.setShowCebLive}
      >
        {s.cebFloating ? (
          <button type="button" onClick={() => s.setCebFloating(false)} className="flex min-h-[28px] items-center gap-1 text-s font-semibold text-link underline underline-offset-[3px]">
            <VerticalAlignBottomIcon aria-hidden sx={{ fontSize: 15 }} />
            On the map. Dock it here
          </button>
        ) : (
          <>
            <CebLivePanel docked />
            <button type="button" onClick={() => s.setCebFloating(true)} className="flex min-h-[28px] items-center gap-1 text-s font-semibold text-link underline underline-offset-[3px]">
              <OpenInNewIcon aria-hidden sx={{ fontSize: 14 }} />
              Pop out onto the map
            </button>
          </>
        )}
      </LayerSwitch>
      {(s.showRivers || s.showBasins) && (
        <p className="mt-1.5 border-t border-rule px-1.5 pt-1.5 text-s text-ink-3">
          {s.showRivers && 'Rivers: Survey Department of Sri Lanka (1:250,000). '}
          {s.showBasins && 'River basins: HydroSHEDS/HydroBASINS © World Wildlife Fund, Inc.; basin names: Irrigation Department of Sri Lanka.'}
        </p>
      )}
    </section>
  )
}
