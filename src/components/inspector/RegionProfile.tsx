'use client'

import type { ReactNode } from 'react'
import CloseIcon from '@mui/icons-material/Close'
import { Tooltip } from '@mui/material'
import type { AppTab, DatasetManifestEntry, MeasureSpec } from '@/types'
import type { RegionModel } from '@/lib/regionModel'
import {
  formatRank,
  formatRelativeChange,
  formatShare,
  formatValue,
  formatValueParts,
} from '@/lib/formatDataValue'
import { useDistrictIndicators } from '@/hooks/useDistrictIndicators'
import { useAnimatedScalar } from '@/hooks/useAnimatedScalar'

interface RegionProfileProps {
  name: string
  model: RegionModel | null
  measure: MeasureSpec
  datasetId: string | null
  datasetName: string
  /** The dataset's description; a boundary note there qualifies "change since". */
  datasetNote?: string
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
      <dt className="min-w-0 text-[12.5px] text-[var(--ink-2)]">
        {label}
        {footnote && (
          <Tooltip title={footnote} enterTouchDelay={0} leaveTouchDelay={4000} placement="top">
            <button
              type="button"
              aria-label={`Note: ${footnote}`}
              className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] align-super text-[11px] text-[var(--ink-3)] hover:text-[var(--accent)]"
            >
              †
            </button>
          </Tooltip>
        )}
        {hint ? <span className="block text-[12px] text-[var(--ink-3)]">{hint}</span> : null}
      </dt>
      <dd className="num shrink-0 text-right text-[12.5px] font-semibold text-[var(--ink)]">{children}</dd>
    </div>
  )
}

function ActionButton({ children, onClick, pressed }: { children: ReactNode; onClick: () => void; pressed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={`min-h-[32px] rounded-md border px-2.5 text-[12px] font-semibold transition-colors ${
        pressed
          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]'
          : 'border-[var(--border-2)] text-[var(--ink-2)] hover:border-[var(--accent)] hover:text-[var(--ink)]'
      }`}
    >
      {children}
    </button>
  )
}

/**
 * One readout for the selected region: its value, rank, share of the total
 * (additive measures only), distance from the district and provincial means,
 * change since its previous observation, and where it sits on every curated
 * district indicator. Our answer to "analyze a location".
 */
export default function RegionProfile({
  name,
  model,
  measure,
  datasetId,
  datasetName,
  datasetNote,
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
  const noun = model?.level === 'province' ? 'provinces' : 'districts'
  const provinceMean = row?.province && model?.level === 'district' ? model.provinceMeans.get(row.province) : undefined
  const provinceSize = row?.province && model ? model.rows.filter((r) => r.province === row.province).length : 0

  return (
    <section aria-labelledby="region-profile-heading" data-testid="region-profile" className="rounded-md border border-[var(--accent)]">
      <header className="flex items-start justify-between gap-2 border-b border-[var(--border)] px-3 pb-2 pt-2.5">
        <div className="min-w-0">
          <h3 id="region-profile-heading" className="truncate text-[17px] font-semibold leading-tight text-[var(--ink)]">{name}</h3>
          <p className="text-[12px] text-[var(--ink-3)]">
            Selected {levelLabel.toLowerCase()}
            {row?.province && model?.level === 'district' ? ` · ${row.province}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClear}
          aria-label={`Clear selection: ${name}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--ink-3)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]"
        >
          <CloseIcon sx={{ fontSize: 16 }} />
        </button>
      </header>

      <div className="px-3 pb-3 pt-2">
        {row && headline && model ? (
          <>
            <p className="flex flex-wrap items-baseline gap-x-1.5">
              {headline.prefix && <span className="unit text-[13px]">{headline.prefix}</span>}
              <span className="num text-[26px] font-bold leading-none text-[var(--accent)]">{headline.number}</span>
              {headline.unit && <span className="unit text-[12px]">{headline.unit}</span>}
            </p>
            <p className="mt-1 text-[12.5px] text-[var(--ink-2)]">
              <span className="num font-semibold text-[var(--ink)]">{formatRank(row.rank, model.count)}</span>
              {model.count < model.expectedCount ? ` reporting ${noun}` : ` ${noun}`}
              {row.share !== null && (
                <>
                  {' · '}
                  <span className="num font-semibold text-[var(--ink)]">{formatShare(row.share)}</span>
                  {model.count === model.expectedCount ? ' of the national total' : ` of the ${model.count} listed`}
                </>
              )}
              {' · '}<span className="num">{model.year}</span>
            </p>

            <dl className="mt-2 divide-y divide-rule/70 border-t border-[var(--border)]">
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
                  {formatValue(row.value - row.previous.value, measure, 'delta', { domain })}
                  {measure.kind !== 'percent' && row.previous.value !== 0 && (
                    <span className="ml-1.5 font-normal text-[var(--ink-2)]">{formatRelativeChange(row.value / row.previous.value - 1)}</span>
                  )}
                </Row>
              ) : (
                <Row label="Change">
                  <span className="font-normal text-[var(--ink-3)]">no earlier observation</span>
                </Row>
              )}
            </dl>
          </>
        ) : (
          <p className="text-[12.5px] text-[var(--ink-2)]">
            {datasetName} has no value for {name} in <span className="num">{model?.year ?? 'this year'}</span>.
          </p>
        )}

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {currentTab !== 'map' && <ActionButton onClick={() => onOpenTab('map')}>Show on map</ActionButton>}
          {currentTab !== 'plots' && <ActionButton onClick={() => onOpenTab('plots')}>Plot this {levelLabel.toLowerCase()}</ActionButton>}
          {currentTab !== 'table' && <ActionButton onClick={() => onOpenTab('table')}>Find in table</ActionButton>}
          <ActionButton onClick={() => onTogglePin(name)} pressed={pinned}>{pinned ? 'Pinned' : 'Pin to compare'}</ActionButton>
        </div>
      </div>

      {isDistrict && (
        <div className="border-t border-[var(--border)] px-3 pb-2.5 pt-2">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="term-label">Across indicators</h4>
            <span className="text-[12px] text-[var(--ink-3)]">rank 1 = highest value</span>
          </div>
          {loading ? (
            <p className="mt-1.5 text-[12px] text-[var(--ink-3)]">Loading district indicators…</p>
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
                      className={`w-full rounded-[5px] px-1.5 py-1 text-left transition-colors ${
                        active ? 'cursor-default bg-[var(--surface-2)]' : 'hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={`min-w-0 truncate text-[12.5px] text-[var(--ink)] ${active ? 'font-semibold' : ''}`}>{ind.label}</span>
                        <span className="num text-[12.5px] font-semibold text-[var(--ink)]">
                          {formatValue(ind.value, ind.measure, 'tooltip', { domain: ind.domain })}
                        </span>
                      </span>
                      <span className="flex items-baseline justify-between gap-2 text-[11px] text-[var(--ink-3)]">
                        <span className="num">{ind.year}{active ? ' · on screen' : ''}</span>
                        <span className="num">{ind.rank !== null ? `rank ${ind.rank} of ${ind.count}` : 'not reported'}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
