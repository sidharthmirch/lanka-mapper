'use client'

import { useMemo, type ReactNode } from 'react'
import CloseIcon from '@mui/icons-material/Close'
import type { DatasetManifestEntry, MeasureSpec } from '@/types'
import type { RegionModel } from '@/lib/regionModel'
import { formatRelativeChange, formatShare, formatValue, MISSING_VALUE } from '@/lib/formatDataValue'
import { changeColor, changeScaleMax, changeToneOf } from '@/lib/changeTone'
import { resolveDistrict, resolveProvince } from '@/lib/regions'
import {
  curatedDistrictSpecs,
  domainSpecs,
  readIndicator,
  useIndicatorSnapshots,
  type DistrictIndicator,
} from '@/hooks/useDistrictIndicators'

interface RegionCompareProps {
  /** Selected region first, then the pinned ones. */
  names: string[]
  selected: string | null
  model: RegionModel | null
  measure: MeasureSpec
  datasetId: string | null
  datasetName: string
  manifest: DatasetManifestEntry[]
  onSelect: (name: string) => void
  onUnpin: (name: string) => void
  onSwitchDataset: (datasetId: string) => void
}

/** A label cell and one cell per region, on one grid row. */
function GridRow({ label, sub, cells, best }: { label: ReactNode; sub?: ReactNode; cells: ReactNode[]; best?: number | null }) {
  return (
    <>
      <div className="border-t border-rule py-1.5 pr-2">
        <div className="text-s text-ink-2">{label}</div>
        {sub && <div className="text-s text-ink-3">{sub}</div>}
      </div>
      {cells.map((cell, i) => (
        <div key={i} className={`num border-t border-rule px-2 py-1.5 text-right text-s ${best === i ? 'bg-fill font-bold text-ink' : 'font-normal text-ink'}`}>
          {cell}
        </div>
      ))}
    </>
  )
}

/** Index of the highest value among the compared regions (one region or no values: null). */
function highestIndex(values: Array<number | null>): number | null {
  let best: number | null = null
  values.forEach((v, i) => {
    if (v === null) return
    if (best === null || v > (values[best] as number)) best = i
  })
  return values.filter((v) => v !== null).length > 1 ? best : null
}

function IndicatorRows({ title, note, indicatorsByRegion, loading, datasetId, onSwitchDataset, columns }: {
  title: string
  note?: string
  /** indicatorsByRegion[region][indicator] */
  indicatorsByRegion: DistrictIndicator[][]
  loading: boolean
  datasetId: string | null
  onSwitchDataset: (id: string) => void
  columns: number
}) {
  const first = indicatorsByRegion[0] ?? []
  return (
    <>
      <div className="flex items-baseline justify-between gap-2 border-t border-ink pb-1 pt-2.5" style={{ gridColumn: `1 / span ${columns + 1}` }}>
        <h4 className="label">{title}</h4>
        {note && <span className="text-s text-ink-3">{note}</span>}
      </div>
      {loading ? (
        <p className="py-1 text-s text-ink-3" style={{ gridColumn: `1 / span ${columns + 1}` }}>Loading…</p>
      ) : first.map((ind, row) => {
        const values = indicatorsByRegion.map((list) => list[row]?.value ?? null)
        const active = ind.datasetId === datasetId
        return (
          <GridRow
            key={ind.datasetId}
            label={(
              <button
                type="button"
                disabled={active}
                onClick={() => onSwitchDataset(ind.datasetId)}
                title={ind.label}
                className={`line-clamp-2 text-left ${active ? 'font-semibold text-ink' : 'text-link underline-offset-[3px] hover:underline'}`}
              >
                {ind.label}
              </button>
            )}
            sub={<span className={ind.overdue ? 'text-warn' : undefined}>{ind.year}{active ? ' · on screen' : ''}</span>}
            best={highestIndex(values)}
            cells={indicatorsByRegion.map((list, i) => {
              const cell = list[row]
              if (!cell || cell.value === null) return <span key={i} className="font-normal text-ink-3">{MISSING_VALUE}</span>
              return (
                <span key={i} className="block">
                  {formatValue(cell.value, cell.measure, 'tooltip', { domain: cell.domain })}
                  <span className="block font-normal text-ink-3">#{cell.rank} of {cell.count}</span>
                </span>
              )
            })}
          />
        )
      })}
    </>
  )
}

/**
 * The selection and pinned regions side by side: the active dataset's value,
 * #, share, distance from the mean and change, then the same regions on the
 * other datasets in its topic and on the key district indicators. Each row's
 * highest value is shaded, so the comparison reads across.
 */
export default function RegionCompare({
  names: requested,
  selected,
  model,
  measure,
  datasetId,
  manifest,
  onSelect,
  onUnpin,
  onSwitchDataset,
}: RegionCompareProps) {
  const level = model?.level === 'province' ? 'province' : 'district'
  // A region with no row this year gets no column of dashes: it is named once below the grid instead.
  const names = model ? requested.filter((n) => model.byName.has(n.toLowerCase())) : requested
  const absent = model ? requested.filter((n) => !model.byName.has(n.toLowerCase())) : []
  const resolve = level === 'province' ? resolveProvince : resolveDistrict
  const partial = model ? model.count < model.expectedCount : false
  const rows = names.map((n) => model?.byName.get(n.toLowerCase()) ?? null)
  const domain = model?.domain ?? []
  const toneMax = useMemo(
    () => changeScaleMax((model?.rows ?? []).map((r) => changeToneOf(r.value, r.previous?.value, measure.kind)).filter((v): v is number => v !== null && Number.isFinite(v))),
    [model, measure.kind],
  )
  const activeEntry = useMemo(() => manifest.find((d) => d.id === datasetId) ?? null, [manifest, datasetId])
  const domainSet = useMemo(() => domainSpecs(activeEntry, manifest, level), [activeEntry, manifest, level])
  const curated = useMemo(() => (level === 'district' ? curatedDistrictSpecs(manifest) : []), [manifest, level])
  const domainSnaps = useIndicatorSnapshots(domainSet.specs)
  const curatedSnaps = useIndicatorSnapshots(curated)
  const columns = names.length
  const noun = level === 'province' ? 'provinces' : 'districts'

  const values = rows.map((r) => r?.value ?? null)
  const fmt = (v: number) => formatValue(v, measure, 'tooltip', { domain: model?.domain })

  return (
    <section aria-label="Regions side by side" data-testid="region-compare" className="rounded border border-ink">
      <div className="overflow-x-auto px-3 pb-2 pt-2">
        <div
          className="grid min-w-full items-start"
          style={{ gridTemplateColumns: `minmax(7.5rem, 10rem) repeat(${columns}, minmax(8rem, 1fr))` }}
        >
          {/* The rail names the dataset; the corner gives the year the columns are read at. */}
          <div className="pb-1.5 pr-2">
            {model && <div className="num text-s font-semibold text-ink-2">{model.year}</div>}
          </div>
          {names.map((n) => (
            <div key={n} className="flex items-start justify-end gap-0.5 px-2 pb-1.5 text-right">
              <button
                type="button"
                onClick={() => onSelect(n)}
                className="min-h-[24px] min-w-0 text-right font-semi text-m font-bold leading-tight text-ink hover:underline"
                title={n === selected ? 'Selected' : `Select ${n}`}
              >
                {n === selected ? <span className="plate plate-current px-1 text-m">{n}</span> : n}
              </button>
              {n !== selected && (
                <button type="button" data-touch-target aria-label={`Unpin ${n}`} onClick={() => onUnpin(n)} className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-fill hover:text-ink active:bg-rule">
                  <CloseIcon aria-hidden sx={{ fontSize: 14 }} />
                </button>
              )}
            </div>
          ))}

          <GridRow label="Value" best={highestIndex(values)} cells={rows.map((r, i) => (r ? <span key={i}>{fmt(r.value)}</span> : <span key={i} className="font-normal text-ink-3">no value</span>))} />
          {model && (
            <GridRow label="#" sub={`#1 = highest of ${model.count} ${noun}`} cells={rows.map((r, i) => <span key={i}>{r ? `#${r.rank}` : MISSING_VALUE}</span>)} />
          )}
          {model?.total !== null && model?.total !== undefined && (
            <GridRow label={partial ? 'Share of reported' : 'Share of total'} sub={partial ? `${model?.count} of ${model?.expectedCount} ${noun} reported` : undefined} cells={rows.map((r, i) => <span key={i}>{r?.share !== null && r?.share !== undefined ? formatShare(r.share) : MISSING_VALUE}</span>)} />
          )}
          {model && (
            <GridRow
              label={`vs mean of ${noun}`}
              sub={<>mean <span className="num">{formatValue(model.mean, measure, 'table', { domain, derived: true })}</span></>}
              cells={rows.map((r, i) => <span key={i}>{r ? formatValue(r.value - model.mean, measure, 'delta', { domain, withUnit: measure.kind !== 'percent' }) : MISSING_VALUE}</span>)}
            />
          )}
          {rows.some((r) => r?.previous) && (
            <GridRow
              label="Change"
              sub={(() => {
                const years = new Set(rows.map((r) => r?.previous?.year).filter(Boolean))
                return years.size === 1 ? `since ${Array.from(years)[0]}` : 'since previous'
              })()}
              cells={rows.map((r, i) => {
                if (!r?.previous) return <span key={i} className="font-normal text-ink-3">{MISSING_VALUE}</span>
                const tone = changeToneOf(r.value, r.previous.value, measure.kind)
                return (
                  <span key={i} style={{ color: changeColor(tone ?? 0, toneMax) }}>
                    {formatValue(r.value - r.previous.value, measure, 'delta', { domain, withUnit: true })}
                    {measure.kind !== 'percent' && r.previous.value !== 0 && (
                      <span className="block font-normal">{formatRelativeChange(r.value / r.previous.value - 1)}</span>
                    )}
                  </span>
                )
              })}
            />
          )}

          {domainSet.specs.length > 0 && (
            <IndicatorRows
              title={`More in ${domainSet.label}`}
              note={domainSet.total > domainSet.specs.length ? `newest ${domainSet.specs.length} of ${domainSet.total}` : undefined}
              indicatorsByRegion={names.map((n) => domainSnaps.snapshots.map((s) => readIndicator(s, n)))}
              loading={domainSnaps.loading}
              datasetId={datasetId}
              onSwitchDataset={onSwitchDataset}
              columns={columns}
            />
          )}
          {curated.length > 0 && (
            <IndicatorRows
              title="Key district indicators"
              indicatorsByRegion={names.map((n) => curatedSnaps.snapshots.map((s) => readIndicator(s, n)))}
              loading={curatedSnaps.loading}
              datasetId={datasetId}
              onSwitchDataset={onSwitchDataset}
              columns={columns}
            />
          )}
        </div>
      </div>
      {absent.length > 0 && (
        <ul data-testid="compare-absent" className="border-t border-rule px-3 py-1 text-s text-ink-2">
          {absent.map((n) => (
            <li key={n} className="flex items-center justify-between gap-2 py-0.5">
              <span>{resolve(n) ? `${n} has no value in ${model?.year ?? 'this year'}.` : `${n} is not in this dataset.`}</span>
              {n !== selected && (
                <button type="button" onClick={() => onUnpin(n)} className="min-h-[24px] shrink-0 font-semibold text-link underline underline-offset-[3px]">
                  Unpin<span className="sr-only"> {n}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-rule px-3 py-1.5 text-s text-ink-3">
        A shaded cell is the row’s highest value. Shift+click a region on the map, table or plot to add or remove it.
      </p>
    </section>
  )
}

