'use client'

import { useMemo, type ReactNode } from 'react'
import CloseIcon from '@mui/icons-material/Close'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import { Tooltip } from '@mui/material'
import type { AppTab, DatasetManifestEntry, MeasureSpec } from '@/types'
import type { RegionModel } from '@/lib/regionModel'
import type { ValueQuality } from '@/lib/qualityRegister'
import {
  formatRank,
  formatRelativeChange,
  formatShare,
  formatValue,
  formatValueParts,
} from '@/lib/formatDataValue'
import { domainSpecs, readIndicator, useDistrictIndicators, useIndicatorSnapshots, type DistrictIndicator } from '@/hooks/useDistrictIndicators'
import { changeColor, changeScaleMax, changeToneOf } from '@/lib/changeTone'
import { useAnimatedScalar } from '@/hooks/useAnimatedScalar'
import { useAppStore } from '@/store'
import ChangeBaseSelect from '@/components/ui/ChangeBaseSelect'

interface RegionProfileProps {
  name: string
  model: RegionModel | null
  measure: MeasureSpec
  datasetId: string | null
  datasetName: string
  /** The dataset's description; a boundary note there qualifies "change since". */
  datasetNote?: string
  /** A reviewed finding on this region's value in the year shown: why it is withheld or suspect. */
  quality?: ValueQuality | null
  manifest: DatasetManifestEntry[]
  currentTab: AppTab
  comparison: string[]
  playbackActive: boolean
  frameMs: number
  onClear: () => void
  onOpenTab: (tab: AppTab) => void
  onTogglePin: (name: string) => void
  onSwitchDataset: (datasetId: string) => void
}

/** "+185% vs mean" for magnitudes; percentage points for percent measures. */
function comparisonText(value: number, reference: number, measure: MeasureSpec, domain: number[]): string {
  if (measure.kind === 'percent') return formatValue(value - reference, measure, 'delta', { domain })
  if (measure.kind === 'rate' || measure.kind === 'index' || reference === 0) {
    return formatValue(value - reference, measure, 'delta', { domain, withUnit: true })
  }
  return formatRelativeChange(value / reference - 1)
}

function Row({ label, children, hint, footnote }: { label: string; children: ReactNode; hint?: ReactNode; footnote?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="min-w-0 text-s text-ink-2">
        {label}
        {footnote && (
          <Tooltip title={footnote} enterTouchDelay={0} leaveTouchDelay={4000} placement="top">
            <button
              type="button"
              aria-label={`Note: ${footnote}`}
              data-touch-target
              className="ml-0.5 inline-flex h-6 min-w-6 items-center justify-center rounded align-[-3px] text-ink-3 hover:text-link"
            >
              <InfoOutlinedIcon sx={{ fontSize: 14 }} />
            </button>
          </Tooltip>
        )}
        {hint ? <span className="block text-s text-ink-3">{hint}</span> : null}
      </dt>
      <dd className="num shrink-0 text-right text-s font-semibold text-ink">{children}</dd>
    </div>
  )
}

function ActionButton({ children, onClick, pressed }: { children: ReactNode; onClick: () => void; pressed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={`min-h-[32px] rounded border px-2.5 text-s font-semibold active:bg-rule ${
        pressed
          ? 'toggle-on'
          : 'border-rule-strong bg-surface text-ink hover:border-ink hover:bg-fill'
      }`}
    >
      {children}
    </button>
  )
}

/** Readout for the selected region: value, rank, share of total (additive only), distance from district and provincial means, change since the previous observation, and its place on every curated district indicator. */
export default function RegionProfile({
  name,
  model,
  measure,
  datasetId,
  datasetName,
  datasetNote,
  quality = null,
  manifest,
  currentTab,
  comparison,
  playbackActive,
  frameMs,
  onClear,
  onOpenTab,
  onTogglePin,
  onSwitchDataset,
}: RegionProfileProps) {
  const row = model?.byName.get(name.toLowerCase()) ?? null
  const levelLabel = model?.level === 'province' ? 'Province' : 'District'
  const isDistrict = model ? model.level === 'district' : true
  const animated = useAnimatedScalar(row?.value ?? 0, playbackActive, frameMs)
  const headline = row ? formatValueParts(animated, measure, 'headline', { domain: model?.domain }) : null
  const domain = model?.domain ?? []
  const pinned = comparison.some((r) => r.toLowerCase() === name.toLowerCase())
  const { indicators, loading } = useDistrictIndicators(isDistrict ? name : null, manifest)
  const activeEntry = useMemo(() => manifest.find((d) => d.id === datasetId) ?? null, [manifest, datasetId])
  const domainSet = useMemo(() => domainSpecs(activeEntry, manifest, isDistrict ? 'district' : 'province'), [activeEntry, manifest, isDistrict])
  const { snapshots: domainSnaps, loading: domainLoading } = useIndicatorSnapshots(domainSet.specs)
  // The chosen base year, once the model measured from it (otherwise each region's previous observation).
  const changeBase = useAppStore((st) => st.changeBase)
  const baseInUse = changeBase !== null && model?.rows.some((r) => r.previous?.year === changeBase) ? changeBase : null
  const toneMax = useMemo(
    () => changeScaleMax((model?.rows ?? []).map((r) => changeToneOf(r.value, r.previous?.value, measure.kind)).filter((v): v is number => v !== null && Number.isFinite(v))),
    [model, measure.kind],
  )
  const noun = model?.level === 'province' ? 'provinces' : 'districts'
  const provinceMean = row?.province && model?.level === 'district' ? model.provinceMeans.get(row.province) : undefined
  const provinceSize = row?.province && model ? model.rows.filter((r) => r.province === row.province).length : 0

  return (
    <section aria-labelledby="region-profile-heading" data-testid="region-profile" className="rounded border border-ink">
      <header className="flex items-start justify-between gap-2 border-b border-rule px-3 pb-2 pt-2">
        <div className="min-w-0">
          <h3 id="region-profile-heading" className="truncate font-semi text-l font-bold text-ink">{name}</h3>
          <p className="text-s text-ink-2">
            Selected {levelLabel.toLowerCase()}
            {row?.province && model?.level === 'district' ? ` · ${row.province}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClear}
          aria-label={`Clear selection: ${name}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-ink-2 hover:bg-fill hover:text-ink active:bg-rule"
        >
          <CloseIcon sx={{ fontSize: 16 }} />
        </button>
      </header>

      <div className="px-3 pb-3 pt-2">
        {row && headline && model ? (
          <>
            <p className="flex flex-wrap items-baseline gap-x-1.5">
              {headline.prefix && <span className="unit">{headline.prefix}</span>}
              <span className="num text-l font-bold text-ink">{headline.number}</span>
              {headline.unit && <span className="unit">{headline.unit}</span>}
            </p>
            <p className="mt-1 text-s text-ink-2">
              <span className="plate plate-current">{formatRank(row.rank, model.count)}</span>
              {model.count < model.expectedCount ? ` reporting ${noun}` : ` ${noun}`}
              {row.share !== null && (
                <>
                  {' · '}
                  <span className="num font-semibold text-ink">{formatShare(row.share)}</span>
                  {model.count === model.expectedCount ? ' of the national total' : ` of the ${model.count} listed`}
                </>
              )}
              {' · '}<span className="num">{model.year}</span>
            </p>

            <dl className="mt-2 divide-y divide-rule border-t border-rule">
              <Row label={`vs mean of ${noun}`} hint={<>mean <span className="num">{formatValue(model.mean, measure, 'table', { domain, derived: true })}</span>, unweighted</>}>
                {comparisonText(row.value, model.mean, measure, domain)}
              </Row>
              {provinceMean !== undefined && provinceSize > 1 && row.province && (
                <Row label={`vs ${row.province.replace(/ Province$/, '')} mean`} hint={provinceSize <= 2 ? `only ${provinceSize} districts: a small group` : `${provinceSize} districts`}>
                  {comparisonText(row.value, provinceMean, measure, domain)}
                </Row>
              )}
              {row.previous ? (
                <Row
                  label={`Change since ${row.previous.year}`}
                  footnote={/boundar/i.test(datasetNote ?? '') ? 'Boundaries can differ between observations. The dataset note lists where they do.' : undefined}
                >
                  <span style={{ color: changeColor(changeToneOf(row.value, row.previous.value, measure.kind) ?? 0, toneMax) }}>
                    {formatValue(row.value - row.previous.value, measure, 'delta', { domain })}
                    {measure.kind !== 'percent' && row.previous.value !== 0 && (
                      <span className="ml-1.5 font-normal">{formatRelativeChange(row.value / row.previous.value - 1)}</span>
                    )}
                  </span>
                </Row>
              ) : (
                <Row label={baseInUse !== null ? `Change since ${baseInUse}` : 'Change'}>
                  <span className="font-normal text-ink-3">{baseInUse !== null ? `no value in ${baseInUse}` : 'no earlier observation'}</span>
                </Row>
              )}
            </dl>
            <ChangeBaseSelect className="mt-1.5" />
          </>
        ) : (
          <p className="text-s text-ink-2">
            {quality?.action === 'withhold'
              ? <><span className="font-semibold text-ink">No value shown for <span className="num">{model?.year ?? 'this year'}</span>.</span> {quality.text}.</>
              : <>{datasetName} has no value for {name} in <span className="num">{model?.year ?? 'this year'}</span>.</>}
          </p>
        )}

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {currentTab !== 'map' && <ActionButton onClick={() => onOpenTab('map')}>Show on map</ActionButton>}
          {currentTab !== 'plots' && <ActionButton onClick={() => onOpenTab('plots')}>Plot this {levelLabel.toLowerCase()}</ActionButton>}
          {currentTab !== 'table' && <ActionButton onClick={() => onOpenTab('table')}>Find in table</ActionButton>}
          <ActionButton onClick={() => onTogglePin(name)} pressed={pinned}>{pinned ? 'Pinned' : 'Pin to compare'}</ActionButton>
        </div>
      </div>

      {domainSet.specs.length > 0 && (
        <IndicatorSection
          title={`More in ${domainSet.label}`}
          note={domainSet.total > domainSet.specs.length ? `newest ${domainSet.specs.length} of ${domainSet.total}` : '#1 = highest value'}
          loading={domainLoading}
          loadingText="Loading related datasets…"
          indicators={domainSnaps.map((snap) => readIndicator(snap, name))}
          datasetId={datasetId}
          onSwitchDataset={onSwitchDataset}
        />
      )}

      {isDistrict && (
        <IndicatorSection
          title="Key district indicators"
          note="#1 = highest value"
          loading={loading}
          loadingText="Loading district indicators…"
          indicators={indicators}
          datasetId={datasetId}
          onSwitchDataset={onSwitchDataset}
        />
      )}
    </section>
  )
}

/**
 * One region on a set of other datasets: value, # and year, each a link that
 * switches the view to that dataset (with the region still selected).
 */
export function IndicatorSection({ title, note, loading, loadingText, indicators, datasetId, onSwitchDataset }: {
  title: string
  note: string
  loading: boolean
  loadingText: string
  indicators: DistrictIndicator[]
  datasetId: string | null
  onSwitchDataset: (datasetId: string) => void
}) {
  return (
    <div className="border-t border-rule px-3 pb-2 pt-2">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="label min-w-0 truncate" title={title}>{title}</h4>
        <span className="shrink-0 text-s text-ink-3">{note}</span>
      </div>
      {loading ? (
        <p className="mt-1.5 text-s text-ink-3">{loadingText}</p>
      ) : (
        <ul className="mt-1">
          {indicators.map((ind) => {
            const active = ind.datasetId === datasetId
            return (
              <li key={ind.datasetId}>
                <button
                  type="button"
                  onClick={() => onSwitchDataset(ind.datasetId)}
                  aria-current={active ? 'true' : undefined}
                  disabled={active}
                  className={`w-full rounded px-1.5 py-1 text-left ${active ? 'cursor-default bg-fill' : 'hover:bg-fill active:bg-rule'}`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={`min-w-0 truncate text-s text-ink ${active ? 'font-semibold' : ''}`} title={ind.label}>{ind.label}</span>
                    <span className="num text-s font-semibold text-ink">
                      {ind.value === null ? <span className="font-normal text-ink-3">no value</span> : formatValue(ind.value, ind.measure, 'tooltip', { domain: ind.domain })}
                    </span>
                  </span>
                  <span className="flex items-baseline justify-between gap-2 text-s text-ink-3">
                    <span className={`num ${ind.overdue ? 'text-warn' : ''}`} title={ind.overdue ? 'Not updated in a while' : undefined}>{ind.year}{ind.series ? ` · ${ind.series}` : ''}{active ? ' · on screen' : ''}</span>
                    <span className="num">{ind.rank !== null ? `#${ind.rank} of ${ind.count}` : 'not reported'}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
