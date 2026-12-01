'use client'

import { IconButton, Tooltip } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined'
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined'
import TabBar from '@/components/tabs/TabBar'
import CatalogHealthMenu from '@/components/ui/CatalogHealthMenu'
import DatasetSearch from '@/components/ui/DatasetSearch'
import DatasetFiltersControl from '@/components/ui/DatasetFiltersControl'
import UpdateDisabledIcon from '@mui/icons-material/UpdateDisabled'
import type { AppTab, DatasetManifestEntry } from '@/types'
import type { DatasetRecency } from '@/lib/datasetRecency'

export interface CommandSurfaceProps {
  datasetName: string | null
  /** What the view shows, in its unit: "per 100,000 residents", "persons". */
  subtitle?: string | null
  /** The dataset's source, written by `sourceLine`. */
  source: string | null
  /** The shared analysis year (map, plots reference line, table). */
  year: number | null
  /** The shared selected region, shown as a removable chip. */
  regionName: string | null
  onClearRegion: () => void
  /** Regions pinned for comparison (Shift+click), oldest first; each is a removable chip beside the selection. */
  pins?: readonly string[]
  onRemovePin?: (name: string) => void
  /** Clears the selection and every pin. */
  onClearAll?: () => void
  catalogCounts: { total: number; ldflk: number; nuuuwan: number; local: number }
  catalogLoading: boolean
  isDark: boolean
  onSetDark: (dark: boolean) => void
  currentTab: AppTab
  onTabChange: (tab: AppTab) => void
  datasetManifest: DatasetManifestEntry[]
  onSelectDataset: (dataset: DatasetManifestEntry) => void
  /** The active dataset's recency; flagged beside the year when overdue. */
  recency?: DatasetRecency | null
}

/**
 * The rail names the product, what is shown and in what unit, and holds
 * search; the row under it carries the views and the shared year and region.
 */
export default function CommandSurface({
  datasetName,
  subtitle = null,
  source,
  year,
  regionName,
  onClearRegion,
  pins = [],
  onRemovePin,
  onClearAll,
  catalogCounts,
  catalogLoading,
  isDark,
  onSetDark,
  currentTab,
  onTabChange,
  datasetManifest,
  onSelectDataset,
  recency = null,
}: CommandSurfaceProps) {
  const stale = recency?.overdue && recency.latestYear !== null && recency.ageYears !== null ? recency : null
  const sourceLabel = source
  const shownPins = pins.filter((name) => name.toLowerCase() !== regionName?.toLowerCase())
  const chipButton = 'flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-2 hover:bg-fill hover:text-ink active:bg-rule'

  return (
    <header data-testid="command-surface" className="shrink-0">
      <div className="rail bg-rail text-rail-ink">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-1.5 md:min-h-[52px] md:flex-nowrap">
          <div data-testid="command-brand" className="order-1 shrink-0" title="Lanka Mapper">
            <span data-testid="command-brand-label" className="whitespace-nowrap font-semi text-l font-bold">
              Lanka Mapper
            </span>
          </div>
          <span aria-hidden className="order-1 hidden h-7 w-px shrink-0 bg-rail-rule md:block" />

          <div data-testid="analysis-context" className="order-3 min-w-0 basis-full md:order-2 md:flex-1 md:basis-auto">
            {datasetName ? (
              <div className="flex min-w-0 items-baseline gap-2 md:block">
                <h1
                  data-testid="active-dataset-title"
                  className="min-w-0 truncate font-semi text-l font-bold md:text-title"
                  title={datasetName}
                >
                  {datasetName}
                </h1>
                {(subtitle || sourceLabel) && (
                  <p className="max-w-[45%] shrink-0 truncate text-s text-rail-ink-2 md:max-w-none" title={[subtitle, sourceLabel].filter(Boolean).join(' · ')}>
                    {subtitle && <span data-testid="context-shown-as">{subtitle}</span>}
                    {subtitle && sourceLabel ? ' · ' : ''}
                    {sourceLabel}
                  </p>
                )}
              </div>
            ) : (
              <span className="text-m text-rail-ink-2">Loading the dataset catalog…</span>
            )}
          </div>

          <div className="order-4 flex basis-full items-center gap-1.5 md:order-3 md:basis-auto">
            <DatasetSearch datasetManifest={datasetManifest} onSelectDataset={onSelectDataset} className="min-w-0 flex-1 md:w-[min(360px,30vw)] md:flex-none" />
            <DatasetFiltersControl manifest={datasetManifest} currentTab={currentTab} />
          </div>

          <div data-testid="command-meta" className="order-2 ml-auto flex shrink-0 items-center gap-1 md:order-4 md:ml-0">
            <CatalogHealthMenu counts={catalogCounts} loading={catalogLoading} />
            <Tooltip title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}>
              <IconButton
                onClick={() => onSetDark(!isDark)}
                size="small"
                aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
                sx={{
                  width: 32,
                  height: 32,
                  color: 'var(--rail-ink-2)',
                  '&:hover': { color: 'var(--rail-ink)', backgroundColor: 'var(--rail-hover)' },
                  '&:active': { backgroundColor: 'var(--rail-rule)' },
                }}
              >
                {isDark ? <LightModeOutlinedIcon sx={{ fontSize: 18 }} /> : <DarkModeOutlinedIcon sx={{ fontSize: 18 }} />}
              </IconButton>
            </Tooltip>
          </div>
        </div>
      </div>

      <div className="flex min-h-[40px] items-center gap-2 border-b border-rule bg-surface px-2 sm:px-3">
        <div className="min-w-0 flex-1">
          <TabBar currentTab={currentTab} onTabChange={onTabChange} />
        </div>
        {regionName && (
          <span
            data-testid="context-region"
            className="hidden max-w-[12rem] shrink-0 items-center gap-1 rounded border border-ink py-0.5 pl-2 pr-0.5 text-s font-semibold text-ink sm:flex"
          >
            <span className="truncate">{regionName}</span>
            <button
              type="button"
              onClick={onClearRegion}
              aria-label={`Clear selection: ${regionName}`}
              data-touch-target
              className={chipButton}
            >
              <CloseIcon sx={{ fontSize: 14 }} />
            </button>
          </span>
        )}
        {shownPins.length > 0 && (
          <ul data-testid="context-pins" aria-label="Pinned for comparison" className="hidden min-w-0 shrink items-center gap-1 overflow-hidden md:flex">
            {shownPins.map((name) => (
              <li
                key={name}
                title={`${name}, pinned for comparison`}
                className="flex min-w-[4.5rem] max-w-[10rem] shrink items-center gap-1 rounded border border-dashed border-ink-2 py-0.5 pl-2 pr-0.5 text-s font-semibold text-ink"
              >
                <span className="truncate">{name}</span>
                <button type="button" onClick={() => onRemovePin?.(name)} aria-label={`Unpin ${name}`} data-touch-target className={chipButton}>
                  <CloseIcon sx={{ fontSize: 14 }} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {onClearAll && shownPins.length + (regionName ? 1 : 0) > 1 && (
          <button
            type="button"
            data-testid="context-clear-all"
            onClick={onClearAll}
            className="hidden shrink-0 rounded px-1.5 py-1 text-s font-semibold text-ink-2 underline decoration-rule underline-offset-2 hover:bg-fill hover:text-ink active:bg-rule sm:block"
          >
            Clear all
          </button>
        )}
        {stale && (
          <Tooltip
            title={`The newest figures are from ${stale.latestYear}, ${stale.ageYears} years ago. This series is ${stale.cadenceYears === 1 ? 'usually updated yearly' : `usually updated every ${stale.cadenceYears} years`}, so newer data is overdue. Filters › Latest data narrows the catalog to recent data.`}
          >
            <span
              data-testid="context-stale"
              tabIndex={0}
              className="flex shrink-0 items-center gap-1 rounded border border-warn bg-warn-fill px-1.5 py-0.5 text-s font-semibold text-warn"
            >
              <UpdateDisabledIcon aria-hidden sx={{ fontSize: 14 }} />
              <span className="hidden sm:inline">Data ends</span>
              <span className="num">{stale.latestYear}</span>
              <span className="sr-only">, {stale.ageYears} years old</span>
            </span>
          </Tooltip>
        )}
        {year !== null && (
          <span data-testid="context-year" className="plate plate-current shrink-0" title="Year shown in every view">
            {year}
          </span>
        )}
      </div>
    </header>
  )
}
