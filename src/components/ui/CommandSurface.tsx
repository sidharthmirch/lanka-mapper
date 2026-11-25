'use client'

import { IconButton, Tooltip } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined'
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined'
import TabBar from '@/components/tabs/TabBar'
import CatalogHealthMenu from '@/components/ui/CatalogHealthMenu'
import AppearanceMenu from '@/components/ui/AppearanceMenu'
import type { AppTab, DatasetManifestEntry, DatasetSource } from '@/types'
import { sourceShortLabel } from '@/lib/sourceLabels'

export interface CommandSurfaceProps {
  datasetName: string | null
  /** What the map shows when it is not the published value: "per 100,000 residents". */
  shownAs?: string | null
  source: DatasetSource | null
  /** The shared analysis year (map, plots reference line, table). */
  year: number | null
  /** The shared selected region, shown as a removable chip. */
  regionName: string | null
  onClearRegion: () => void
  catalogCounts: { total: number; ldflk: number; nuuuwan: number; local: number }
  lastSync: number | null
  catalogLoading: boolean
  onSync: () => void
  isDark: boolean
  onSetDark: (dark: boolean) => void
  currentTab: AppTab
  onTabChange: (tab: AppTab) => void
  datasetManifest: DatasetManifestEntry[]
  onSelectDataset: (dataset: DatasetManifestEntry) => void
}

/**
 * The header owns analysis context (what dataset, which year, which region),
 * navigation, global discovery, one catalog-health signal and appearance.
 * Figures and lineage live in the inspector.
 */
export default function CommandSurface({
  datasetName,
  shownAs = null,
  source,
  year,
  regionName,
  onClearRegion,
  catalogCounts,
  lastSync,
  catalogLoading,
  onSync,
  isDark,
  onSetDark,
  currentTab,
  onTabChange,
  datasetManifest,
  onSelectDataset,
}: CommandSurfaceProps) {
  return (
    <header
      data-testid="command-surface"
      className="command-surface shrink-0 overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
    >
      <div className="flex w-full items-center gap-2 px-2.5 py-1.5 sm:gap-3 sm:px-3 sm:py-2">
        <div data-testid="analysis-context" className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden sm:gap-3">
          <div data-testid="command-brand" className="hidden shrink-0 items-center gap-1.5 xl:flex" title="Lanka Mapper">
            <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[2px] bg-[var(--accent)]" />
            <span data-testid="command-brand-label" className="font-serif-identity text-[11px] font-medium text-[var(--ink-3)]">
              Lanka Mapper
            </span>
          </div>
          <span aria-hidden className="hidden h-3.5 w-px shrink-0 bg-[var(--border)] xl:block" />

          {datasetName ? (
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
              <h1
                data-testid="active-dataset-title"
                className="min-w-0 truncate text-[15px] font-semibold leading-tight tracking-[-0.01em] text-[var(--ink)] sm:text-[16px]"
                title={datasetName}
              >
                {datasetName}
              </h1>
              {shownAs && (
                <span data-testid="context-shown-as" className="hidden min-w-0 shrink truncate text-[13px] text-[var(--ink-2)] sm:inline" title={shownAs}>
                  {shownAs}
                </span>
              )}
              {source && (
                <span className="hidden shrink-0 text-[11px] font-medium text-[var(--ink-3)] lg:inline">{sourceShortLabel(source)}</span>
              )}
              {year !== null && (
                <span data-testid="context-year" className="num shrink-0 rounded-[5px] border border-[var(--border-2)] px-1.5 py-0.5 text-[12px] font-semibold text-[var(--accent)]">
                  {year}
                </span>
              )}
              {regionName && (
                <span
                  data-testid="context-region"
                  className="hidden max-w-[11rem] shrink-0 items-center gap-1 rounded-[5px] border border-[var(--accent)] bg-[var(--accent-soft)] py-0.5 pl-2 pr-0.5 text-[12px] font-semibold text-[var(--ink)] sm:flex"
                >
                  <span className="truncate">{regionName}</span>
                  <button
                    type="button"
                    onClick={onClearRegion}
                    aria-label={`Clear selection: ${regionName}`}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-[var(--ink-2)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]"
                  >
                    <CloseIcon sx={{ fontSize: 13 }} />
                  </button>
                </span>
              )}
            </div>
          ) : (
            <span className="text-[12px] text-[var(--ink-3)]">Loading the dataset catalog…</span>
          )}
        </div>

        <div data-testid="command-meta" className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          <CatalogHealthMenu counts={catalogCounts} lastSync={lastSync} loading={catalogLoading} onSync={onSync} />
          <AppearanceMenu isDark={isDark} onSetDark={onSetDark} />
          <Tooltip title={isDark ? 'Switch to light' : 'Switch to dark'}>
            <IconButton
              onClick={() => onSetDark(!isDark)}
              size="small"
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              sx={{ width: 32, height: 32, color: 'var(--ink-2)', borderRadius: '6px', '&:hover': { color: 'var(--ink)', backgroundColor: 'var(--surface-2)' } }}
            >
              {isDark ? <LightModeOutlinedIcon sx={{ fontSize: 16 }} /> : <DarkModeOutlinedIcon sx={{ fontSize: 16 }} />}
            </IconButton>
          </Tooltip>
        </div>
      </div>
      <div className="border-t border-rule/80" aria-hidden />
      <TabBar
        currentTab={currentTab}
        onTabChange={onTabChange}
        datasetManifest={datasetManifest}
        onSelectDataset={onSelectDataset}
        embedded
      />
    </header>
  )
}
