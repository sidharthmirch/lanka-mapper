'use client'

import { useMemo } from 'react'
import { Box, Chip, FormControl, MenuItem, Select, Typography } from '@mui/material'
import type { AppTab, DatasetManifestEntry, MeasureSpec } from '@/types'
import { sourceFullLabel, sourceShortLabel } from '@/lib/sourceLabels'
import { measureUnitLabel } from '@/lib/formatDataValue'
import { formatDataTime, formatObservationPeriod, parseDataTime } from '@/lib/freshness'
import { getParseDiagnostics } from '@/services/dataService'
import { datasetQualityEntries } from '@/lib/qualityRegister'
import { getSource, sourceIdForDataset } from '@/lib/sourceInventory'
import { useAppStore } from '@/store'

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
}

const KIND_LABEL: Record<MeasureSpec['kind'], string> = {
  count: 'count',
  currency: 'money',
  quantity: 'quantity',
  percent: 'percentage',
  rate: 'rate',
  index: 'index',
}

function yearsLabel(years: number[]): string {
  if (years.length === 0) return 'no years'
  const sorted = [...years].sort((a, b) => a - b)
  if (sorted.length === 1) return `${sorted[0]}`
  return `${sorted.length} years, ${sorted[0]}–${sorted[sorted.length - 1]}`
}

function compatibleWith(tab: AppTab, d: DatasetManifestEntry): boolean {
  if (tab === 'map') return d.hasGeo
  if (tab === 'plots') return d.hasTime
  return true
}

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
}: DatasetSummaryProps) {
  // The inventory source this dataset was pulled from (Sources tab detail view).
  const inventorySource = active ? getSource(sourceIdForDataset(active.id) ?? '') : undefined
  const openInventorySource = () => {
    if (!inventorySource) return
    const store = useAppStore.getState()
    store.setSourceView({ id: inventorySource.id })
    store.setCurrentTab('sources')
  }
  const options = useMemo(() => {
    const compatible = manifest.filter((d) => compatibleWith(currentTab, d))
    const list = active ? [active, ...compatible.filter((d) => d.id !== active.id)] : compatible
    return list.slice(0, MAX_OPTIONS)
  }, [manifest, active, currentTab])
  const compatibleCount = manifest.filter((d) => compatibleWith(currentTab, d)).length
  const pickerLabel = currentTab === 'map' ? 'Map-compatible datasets' : currentTab === 'plots' ? 'Datasets with a time series' : 'All datasets'

  // Rows the data layer left out of this year's regions (totals, unknown labels).
  const diagnostics = active ? getParseDiagnostics()[`${active.path}@${year}`] : undefined
  // Reviewed upstream findings (src/data/data-quality.json); details in the Sources tab.
  const findings = active ? datasetQualityEntries(active.id) : []
  const withheldCount = findings.filter((f) => f.action === 'withhold').length
  const flaggedCount = findings.filter((f) => f.action === 'flag').length
  const latest = formatObservationPeriod(active?.latestObservation)
  const fetched = parseDataTime(active?.fetchedAt)
  const unit = measureUnitLabel(measure, 'table')
  const agency = !active
    ? ''
    : active.secondarySource
      ? `${active.secondarySource} via ${sourceShortLabel(active.source)}`
      : sourceFullLabel(active.source)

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
                    {sourceShortLabel(d.source)} · {yearsLabel(d.years)}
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
      <p className="text-s text-ink-3">
        {pickerLabel}: {compatibleCount > MAX_OPTIONS ? `first ${MAX_OPTIONS} of ${compatibleCount}. ` : `${compatibleCount}. `}
        Search above finds any dataset.
      </p>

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

      {active && (
        <div className="space-y-1.5 text-s">
          {active.description && (
            <p className="line-clamp-3 text-ink" title={active.description}>{active.description}</p>
          )}
          <p className="text-ink-2">
            {agency}
            {' · '}{yearsLabel(active.years)}
            {' · '}{active.level === 'national' ? 'national' : `by ${active.level}`}
            {unit ? <> · <span className="num">{unit}</span> ({KIND_LABEL[measure.kind]})</> : ` · ${KIND_LABEL[measure.kind]}`}
          </p>
          {(latest || fetched) && (
            <p className="text-ink-3">
              {latest ? <>Latest observation <span className="num">{latest}</span></> : null}
              {latest && fetched ? ' · ' : null}
              {fetched ? <>fetched <span className="num">{formatDataTime(fetched, false)}</span></> : null}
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
              Reviewed upstream issues: {[
                withheldCount ? `${withheldCount} withheld as no data` : null,
                flaggedCount ? `${flaggedCount} marked suspect` : null,
              ].filter(Boolean).join(', ')}. Details under View source.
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
