'use client'

import { useMemo, useState, type ReactNode } from 'react'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import { Box, Chip, FormControl, MenuItem, Select, Typography } from '@mui/material'
import type { AppTab, DatasetManifestEntry, MeasureSpec } from '@/types'
import { sourceCarrier, sourceLine } from '@/lib/sourceLabels'
import { formatCount, measureUnitLabel, MISSING_VALUE } from '@/lib/formatDataValue'
import { formatDataTime, formatObservationPeriod, parseDataTime } from '@/lib/freshness'
import { getParseDiagnostics } from '@/services/dataService'
import { datasetQualityEntries } from '@/lib/qualityRegister'
import { getSource, sourceIdForDataset } from '@/lib/sourceInventory'
import { useAppStore } from '@/store'
import { activeFilterCount, ALL_PUBLISHERS, compatibleWithTab, describeFilters, matchesFilters } from '@/lib/datasetFilters'
import { domainById, primaryDomain, relatedDatasets } from '@/lib/datasetDomains'
import { cadenceLabel, datasetRecency } from '@/lib/datasetRecency'
import { formatAge } from '@/lib/freshness'
import { yearCoverage } from '@/lib/timelineLabels'

const MAX_OPTIONS = 180

interface DatasetSummaryProps {
  manifest: DatasetManifestEntry[]
  active: DatasetManifestEntry | null
  /** Year on screen, to report which upstream rows were left out of it. */
  year: number
  measure: MeasureSpec
  currentTab: AppTab
  metric: string | null
  metrics: string[]
  onDatasetChange: (id: string) => void
  onMetricChange: (metric: string) => void
  onRandomPick?: () => void
  randomDisabled?: boolean
  onViewSource: () => void
  /** Controls that change what the view means ("Show as"), placed straight under the picker and metric. */
  afterPicker?: ReactNode
}

const KIND_LABEL: Record<MeasureSpec['kind'], string> = {
  count: 'count',
  currency: 'money',
  quantity: 'quantity',
  percent: 'percentage',
  rate: 'rate',
  index: 'index',
}

const compatibleWith = compatibleWithTab
const RELATED_PREVIEW = 5

/**
 * What is on screen and where it comes from: the compatible-dataset picker,
 * the metric, a plain-language line about the data, and its provenance.
 */
export default function DatasetSummary({
  manifest,
  active,
  year,
  measure,
  currentTab,
  metric,
  metrics,
  onDatasetChange,
  onMetricChange,
  onRandomPick,
  randomDisabled = false,
  onViewSource,
  afterPicker,
}: DatasetSummaryProps) {
  // The inventory source this dataset was pulled from (Sources tab detail view).
  const inventorySource = active ? getSource(sourceIdForDataset(active.id) ?? '') : undefined
  const openInventorySource = () => {
    if (!inventorySource) return
    const store = useAppStore.getState()
    store.setSourceView({ id: inventorySource.id })
    store.setCurrentTab('sources')
  }
  const filters = useAppStore((s) => s.datasetFilters)
  const clearFilters = useAppStore((s) => s.clearDatasetFilters)
  const filtering = activeFilterCount(filters) > 0
  const [relatedOpen, setRelatedOpen] = useState(false)
  // The picker lists what this view can show, narrowed by the catalog filter (the active dataset always stays).
  const pool = useMemo(
    () => manifest.filter((d) => compatibleWith(currentTab, d) && matchesFilters(d, filters)),
    [manifest, currentTab, filters],
  )
  const options = useMemo(() => {
    const list = active ? [active, ...pool.filter((d) => d.id !== active.id)] : pool
    return list.slice(0, MAX_OPTIONS)
  }, [pool, active])
  const compatibleCount = pool.length
  const filterText = filtering
    ? describeFilters(filters, {
      publisher: (id) => ALL_PUBLISHERS.find((p) => p.id === id)?.label ?? id,
      domain: (id) => domainById(id).label,
    })
    : ''
  // Same-topic datasets this view can show, for stepping through a domain without searching.
  const domain = active ? primaryDomain(active) : null
  const related = useMemo(() => (active ? relatedDatasets(active, pool) : []), [active, pool])
  const ring = useMemo(() => (active ? [active, ...related].sort((a, b) => a.name.localeCompare(b.name)) : []), [active, related])
  const ringIndex = active ? ring.findIndex((d) => d.id === active.id) : -1
  const step = (delta: number) => {
    if (ring.length < 2) return
    onDatasetChange(ring[(ringIndex + delta + ring.length) % ring.length].id)
  }
  const recency = active ? datasetRecency(active) : null
  const pickerLabel = currentTab === 'map' ? 'Map-compatible datasets' : currentTab === 'plots' ? 'Datasets with a time series' : 'All datasets'

  const one = compatibleCount === 1
  const pickerNoun = currentTab === 'map'
    ? (one ? 'dataset can be mapped' : 'datasets can be mapped')
    : currentTab === 'plots'
      ? (one ? 'dataset has a time series' : 'datasets have a time series')
      : (one ? 'dataset' : 'datasets')
  const countText = compatibleCount > MAX_OPTIONS
    ? `${formatCount(compatibleCount)} ${pickerNoun}; the list shows the first ${MAX_OPTIONS}.`
    : `${formatCount(compatibleCount)} ${pickerNoun}.`

  // Rows the data layer left out of this year's regions (totals, unknown labels).
  const diagnostics = active ? getParseDiagnostics()[`${active.path}@${year}`] : undefined
  // Reviewed upstream findings (src/data/data-quality.json); details in the Sources tab.
  const findings = active ? datasetQualityEntries(active.id) : []
  const withheldCount = findings.filter((f) => f.action === 'withhold').length
  const flaggedCount = findings.filter((f) => f.action === 'flag').length
  const latest = formatObservationPeriod(active?.latestObservation)
  const fetched = parseDataTime(active?.fetchedAt)
  const unit = measureUnitLabel(measure, 'table')
  const agency = active ? sourceLine(active) : ''

  return (
    <section aria-label="Dataset" className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="label">Dataset</h3>
        {onRandomPick && (
          <button
            type="button"
            onClick={onRandomPick}
            disabled={randomDisabled}
            className="min-h-[28px] rounded px-1.5 text-s font-semibold text-link underline underline-offset-[3px] hover:bg-fill active:bg-rule disabled:cursor-not-allowed disabled:text-ink-3 disabled:no-underline"
          >
            Random dataset
          </button>
        )}
      </div>

      <FormControl fullWidth size="small" variant="outlined">
        <Select
          value={active?.id ?? ''}
          onChange={(event) => onDatasetChange(event.target.value)}
          inputProps={{ 'aria-label': pickerLabel }}
          renderValue={(id) => {
            const d = manifest.find((entry) => entry.id === id)
            return <span className="block truncate text-m font-semibold" title={d?.name}>{d?.name ?? ''}</span>
          }}
          MenuProps={{ slotProps: { paper: { sx: { maxHeight: 420 } } } }}
          sx={{ borderRadius: '3px', '& .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--rule-strong)' } }}
        >
          {options.map((d) => (
            <MenuItem key={d.id} value={d.id} className="mx-1 my-0.5 rounded">
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%', minWidth: 0 }}>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" className="truncate font-semibold">{d.name}</Typography>
                  <Typography variant="caption" className="block truncate text-ink-3">
                    {sourceCarrier(d)} · {yearCoverage(d.years)}
                  </Typography>
                </Box>
                <Chip
                  label={d.level === 'district' ? 'District' : d.level === 'province' ? 'Province' : 'National'}
                  size="small"
                  variant="outlined"
                  sx={{ height: 20, fontSize: 12, fontWeight: 600, borderRadius: '3px', borderColor: 'var(--rule-strong)', color: 'var(--ink-2)', flexShrink: 0 }}
                />
              </Box>
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      {manifest.length > 0 && <p className="text-s text-ink-3">
        {countText}{' '}
        {filtering ? (
          <>
            Filtered to {filterText}.{' '}
            <button type="button" onClick={clearFilters} className="font-semibold text-link underline underline-offset-[3px]">Clear filters</button>
          </>
        ) : 'Search finds any dataset.'}
      </p>}

      {metrics.length > 1 && (
        <FormControl fullWidth size="small" variant="outlined">
          <span id="metric-label" className="label mb-1 block">Metric</span>
          <Select
            labelId="metric-label"
            value={metric ?? ''}
            onChange={(event) => onMetricChange(event.target.value)}
            sx={{ borderRadius: '3px', '& .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--rule-strong)' } }}
          >
            {metrics.map((m) => (
              <MenuItem key={m} value={m} className="mx-1 my-0.5 rounded">
                <Typography variant="body2" className="font-semibold">{m}</Typography>
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      )}

      {afterPicker}

      {active && domain && (
        <section aria-labelledby="related-heading" data-testid="related-datasets" className="rounded border border-rule">
          <div className="flex items-center gap-1 px-2 py-1">
            <h3 id="related-heading" className="label min-w-0 flex-1 truncate" title={domain.label}>
              {domain.label}
              <span className="num ml-1 font-normal text-ink-3">{ring.length > 1 ? `${ringIndex + 1} of ${ring.length}` : 'no others in this view'}</span>
            </h3>
            <button type="button" aria-label={`Previous dataset in ${domain.label}`} disabled={ring.length < 2} onClick={() => step(-1)} className="flex h-7 w-7 items-center justify-center rounded text-ink-2 hover:bg-fill hover:text-ink active:bg-rule disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-2">
              <ChevronLeftIcon sx={{ fontSize: 18 }} />
            </button>
            <button type="button" aria-label={`Next dataset in ${domain.label}`} disabled={ring.length < 2} onClick={() => step(1)} className="flex h-7 w-7 items-center justify-center rounded text-ink-2 hover:bg-fill hover:text-ink active:bg-rule disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-2">
              <ChevronRightIcon sx={{ fontSize: 18 }} />
            </button>
          </div>
          {related.length > 0 && (
            <ul className="border-t border-rule py-0.5">
              {(relatedOpen ? related : related.slice(0, RELATED_PREVIEW)).map((d) => {
                const r = datasetRecency(d)
                return (
                  <li key={d.id}>
                    <button type="button" onClick={() => onDatasetChange(d.id)} className="flex w-full items-baseline justify-between gap-2 px-2 py-1 text-left hover:bg-fill active:bg-rule">
                      <span className="min-w-0 truncate text-s text-ink" title={d.name}>{d.name}</span>
                      <span className={`num shrink-0 text-s ${r.overdue ? 'text-warn' : 'text-ink-3'}`} title={r.overdue ? 'Not updated in a while' : undefined}>
                        {d.level === 'national' ? 'national' : d.level} · {r.latestYear ?? MISSING_VALUE}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {related.length > RELATED_PREVIEW && (
            <button type="button" onClick={() => setRelatedOpen((v) => !v)} aria-expanded={relatedOpen} className="w-full border-t border-rule px-2 py-1 text-left text-s font-semibold text-link hover:bg-fill">
              {relatedOpen ? 'Show fewer' : `Show ${related.length - RELATED_PREVIEW} more`}
            </button>
          )}
        </section>
      )}

      {active && (
        <div className="space-y-1.5 text-s">
          <p className="text-ink-2">
            {agency}
            {' · '}{yearCoverage(active.years)}
            {' · '}{active.level === 'national' ? 'national' : `by ${active.level}`}
            {unit ? <> · <span className="num">{unit}</span></> : ` · ${KIND_LABEL[measure.kind]}`}
          </p>
          {(latest || fetched) && (
            <p className={recency?.overdue ? 'text-warn' : 'text-ink-3'} data-testid="summary-recency">
              {latest ? <>Latest observation <span className="num">{latest}</span></> : null}
              {recency?.overdue && recency.ageYears !== null ? <>, <span className="num">{formatAge(recency.ageYears * 365.25 * 86_400_000)}</span> old ({cadenceLabel(recency, active.tags?.includes('census'))})</> : null}
              {latest && fetched ? ' · ' : null}
              {fetched ? <span className="text-ink-3">retrieved <span className="num">{formatDataTime(fetched, false)}</span></span> : null}
            </p>
          )}
          {diagnostics && (diagnostics.totals.length > 0 || diagnostics.dropped.length > 0) && (
            <p
              className="text-ink-3"
              title={[...diagnostics.totals.map((t) => `total: ${t}`), ...diagnostics.dropped.map((d) => `unrecognised: ${d}`)].join('; ')}
            >
              {[
                diagnostics.totals.length ? `${diagnostics.totals.length} total row${diagnostics.totals.length === 1 ? '' : 's'} excluded` : null,
                diagnostics.dropped.length ? `${diagnostics.dropped.length} unrecognised label${diagnostics.dropped.length === 1 ? '' : 's'} left out` : null,
              ].filter(Boolean).join(' · ')} in <span className="num">{year}</span>.
            </p>
          )}
          {(withheldCount > 0 || flaggedCount > 0) && (
            <p data-testid="summary-quality" className="text-ink-3">
              {[
                withheldCount ? `${withheldCount} value${withheldCount === 1 ? '' : 's'} withheld` : null,
                flaggedCount ? `${flaggedCount} value${flaggedCount === 1 ? '' : 's'} marked suspect` : null,
              ].filter(Boolean).join(', ')}; the reasons are under View source.
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              // The provenance view is the source list's header, not a source's detail.
              useAppStore.getState().setSourceView(null)
              onViewSource()
            }}
            className="min-h-[28px] text-s font-semibold text-link underline underline-offset-[3px] hover:decoration-2"
          >
            View source and citation
          </button>
          {inventorySource && (
            <button
              type="button"
              onClick={openInventorySource}
              className="block min-h-[28px] text-left text-s font-semibold text-link underline underline-offset-[3px] hover:decoration-2"
            >
              All tables from {inventorySource.name}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
