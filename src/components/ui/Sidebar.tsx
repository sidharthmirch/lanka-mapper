'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { useShallow } from 'zustand/react/shallow'
import {
  Box,
  ButtonBase,
  Collapse,
  IconButton,
  Skeleton,
  Slider,
  Switch,
  Tooltip,
  useMediaQuery,
} from '@mui/material'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import ShuffleIcon from '@mui/icons-material/Shuffle'
import type { AppTab, MapAdminLevel } from '@/types'
import { useAppStore } from '@/store'
import { useActiveDataset, useActiveMeasure, useRegionModel, useSelectedRegion } from '@/hooks/useAnalysis'
import { useDisplayedValues } from '@/hooks/useDisplayedValues'
import { showAsHelp, valueModeForChoice, type ShowAsChoice } from '@/lib/displayedValues'
import { REGION_SHADING_GRADIENT_CSS } from '@/lib/uiThemePresets'
import type { MapViewportPlacement } from '@/lib/mapViewport'
import PlotSeriesPicker from '@/components/tabs/PlotSeriesPicker'
import DatasetSummary from '@/components/inspector/DatasetSummary'
import RegionProfile from '@/components/inspector/RegionProfile'
import SnapshotStats from '@/components/inspector/SnapshotStats'

interface SidebarProps {
  /** Expanded (full panel) vs collapsed (narrow rail). */
  open: boolean
  /** Toggles expanded/collapsed; used for header close and rail expand. */
  onClose: () => void
  loading: boolean
  currentTab: AppTab
  onOpenTab: (tab: AppTab) => void
  showChoropleth: boolean
  showCentroids: boolean
  showBasins: boolean
  showRivers: boolean
  showPlants: boolean
  showGrid: boolean
  showCebLive: boolean
  renderLevel: MapAdminLevel
  availableAdminLevels: MapAdminLevel[]
  onAdminLevelChange: (level: MapAdminLevel) => void
  onRandomPick?: () => void
  randomDisabled?: boolean
  onPlotYearRangeChange: (range: [number, number]) => void
  onPlotSeriesSelectionChange: (names: string[]) => void
  onDatasetChange: (dataset: string) => void
  onMetricChange: (metric: string) => void
  onToggleChoropleth: (show: boolean) => void
  onToggleCentroids: (show: boolean) => void
  onToggleRivers: (show: boolean) => void
  onTogglePlants: (show: boolean) => void
  onToggleGrid: (show: boolean) => void
  onToggleBasins: (show: boolean) => void
  onToggleCebLive: (show: boolean) => void
  darkMode: boolean
  mapPlaybackActive?: boolean
  mapPlaybackFrameMs?: number
  mapViewportPlacement: MapViewportPlacement
  onMapViewportPlacementChange: (placement: MapViewportPlacement) => void
  /** Bumped when a control outside the inspector opens it for the user (e.g. "Open profile"). */
  openRequestId?: number
}

/** Match MapTimeToolbar: labels sit below the track. */
const plotYearRangeSliderSx = {
  mt: 0.5,
  px: { xs: 0.5, sm: 1 },
  boxSizing: 'border-box',
  overflow: 'visible',
  '& .MuiSlider-root.MuiSlider-marked': { marginBottom: '30px' },
  '& .MuiSlider-mark': { display: 'none' },
  '& .MuiSlider-markLabel': {
    fontSize: 11,
    fontFamily: 'var(--font-mono), ui-monospace, monospace',
    color: 'var(--ink-2)',
    whiteSpace: 'nowrap',
    lineHeight: 1.35,
    top: '46px',
    transform: 'translateX(-50%)',
    '@media (pointer: coarse)': { top: '52px' },
  },
  // MUI interleaves mark and label spans, so :first-of-type never matched;
  // pin the end labels inside the rail by index instead.
  '& .MuiSlider-markLabel[data-index="0"]': { transform: 'translateX(0)' },
} as const

function LayerRow({ swatch, label, hint, checked, onChange, disabled = false }: {
  swatch: ReactNode
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
  /** Not applicable to this dataset; the hint says why. */
  disabled?: boolean
}) {
  return (
    <label
      data-touch-target
      className={`flex items-center justify-between gap-2 rounded-md px-2 py-1 transition-colors ${disabled ? 'cursor-default' : 'cursor-pointer hover:bg-[var(--surface-2)]'}`}
    >
      <span className={`flex min-w-0 items-center gap-2 ${disabled ? 'opacity-60' : ''}`}>
        <span aria-hidden className="flex w-4 shrink-0 justify-center">{swatch}</span>
        <span className="min-w-0">
          <span className="block text-[12.5px] font-semibold text-[var(--ink)]">{label}</span>
          {hint && <span className="block text-[11px] leading-snug text-[var(--ink-3)]">{hint}</span>}
        </span>
      </span>
      <Switch size="small" checked={checked && !disabled} disabled={disabled} onChange={(_, value) => onChange(value)} inputProps={{ 'aria-label': label }} />
    </label>
  )
}

/** Segment states shared by the inspector's radio groups: hover, keyboard focus, selected, disabled. */
function segmentSx(checked: boolean) {
  return {
    color: checked ? 'var(--on-accent)' : 'var(--ink-2)',
    backgroundColor: checked ? 'var(--accent)' : 'var(--surface-2)',
    transition: 'background-color 150ms ease, color 150ms ease',
    '&:hover': { backgroundColor: checked ? 'var(--accent)' : 'var(--surface-3)', color: checked ? 'var(--on-accent)' : 'var(--ink)' },
    '&.Mui-focusVisible': { outline: '2px solid var(--accent)', outlineOffset: '1px' },
    '&.Mui-disabled': { opacity: 0.45 },
  } as const
}

/**
 * "Show as": the recommended rate, other valid rates, and Total. More than
 * three choices collapse to Rate | Total plus a select for which rate.
 */
function ShowAsControl({ choices, selected, help, disabled, onChoose }: {
  choices: ShowAsChoice[]
  selected: ShowAsChoice['id']
  help: string
  disabled: boolean
  onChoose: (id: ShowAsChoice['id']) => void
}) {
  const rates = choices.filter((c) => c.id !== 'total')
  const compact = choices.length > 3
  const isRate = selected !== 'total'
  const [lastRate, setLastRate] = useState<ShowAsChoice['id']>(isRate ? selected : rates[0]?.id ?? 'total')
  useEffect(() => {
    if (selected !== 'total') setLastRate(selected)
  }, [selected])
  const segments: ShowAsChoice[] = compact
    ? [{ id: isRate ? selected : (rates.some((r) => r.id === lastRate) ? lastRate : rates[0].id), label: 'Rate' }, { id: 'total', label: 'Total' }]
    : choices
  return (
    <section aria-labelledby="show-as-heading" className="border-t border-rule/70 pt-2">
      <h3 id="show-as-heading" className="term-label mb-1.5">Show as</h3>
      <Box
        role="radiogroup"
        aria-labelledby="show-as-heading"
        className="grid gap-1"
        sx={{ gridTemplateColumns: `repeat(${segments.length}, minmax(0, 1fr))` }}
      >
        {segments.map((choice) => {
          const checked = compact ? (choice.id === 'total') === !isRate : choice.id === selected
          return (
            <ButtonBase
              key={choice.label}
              role="radio"
              aria-checked={checked}
              disabled={disabled}
              onClick={() => onChoose(choice.id)}
              className="min-h-8 rounded-md px-1.5 py-1 text-[12px] font-semibold leading-tight"
              sx={segmentSx(checked)}
            >
              {choice.label}
            </ButtonBase>
          )
        })}
      </Box>
      {compact && isRate && (
        <>
          <label htmlFor="show-as-rate" className="sr-only">Rate</label>
          <select
            id="show-as-rate"
            value={selected}
            disabled={disabled}
            onChange={(e) => onChoose(e.target.value as ShowAsChoice['id'])}
            className="mt-1 h-8 w-full rounded-md border border-[var(--border-2)] bg-[var(--surface)] px-2 text-[12.5px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] focus-visible:border-[var(--accent)] focus-visible:outline-none disabled:opacity-45"
          >
            {rates.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </>
      )}
      <p className="mt-1 text-[12px] leading-snug text-[var(--ink-3)]">{help}</p>
    </section>
  )
}

function Disclosure({ title, meta, open, onToggle, children }: {
  title: string
  meta?: ReactNode
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <div className="border-t border-rule/70 pt-2">
      <ButtonBase
        onClick={onToggle}
        aria-expanded={open}
        className="min-h-[32px] rounded-md px-1 text-left hover:bg-[var(--surface-2)]"
        sx={{ color: 'var(--ink)', display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <span className="term-label">{title}</span>
        <span className="flex items-center gap-1.5">
          {meta}
          <ExpandMoreIcon sx={{ fontSize: 18, color: 'var(--ink-3)', transition: 'transform 0.2s ease', transform: open ? 'rotate(180deg)' : 'none' }} />
        </span>
      </ButtonBase>
      <Collapse in={open}>
        <div className="pt-1.5">{children}</div>
      </Collapse>
    </div>
  )
}

/**
 * The inspector answers "what am I looking at, and what does it say?":
 * compatible-dataset switching and provenance, the selected region's profile
 * (or the year's snapshot), then view controls for the active tab. Appearance
 * and catalog health live in the header.
 */
export default function Sidebar({
  open,
  onClose,
  loading,
  currentTab,
  onOpenTab,
  showChoropleth,
  showCentroids,
  showBasins,
  showRivers,
  showPlants,
  showGrid,
  showCebLive,
  renderLevel,
  availableAdminLevels,
  onAdminLevelChange,
  onRandomPick,
  randomDisabled = false,
  onPlotYearRangeChange,
  onPlotSeriesSelectionChange,
  onDatasetChange,
  onMetricChange,
  onToggleChoropleth,
  onToggleCentroids,
  onToggleRivers,
  onTogglePlants,
  onToggleGrid,
  onToggleBasins,
  onToggleCebLive,
  darkMode,
  mapPlaybackActive = false,
  mapPlaybackFrameMs = 450,
  mapViewportPlacement,
  onMapViewportPlacementChange,
  openRequestId = 0,
}: SidebarProps) {
  const isMobile = useMediaQuery('(max-width: 767px)')
  const prefersReducedMotion = useReducedMotion() ?? false
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const [layersOpen, setLayersOpen] = useState(false)

  const active = useActiveDataset()
  const rawMeasure = useActiveMeasure()
  const rawModel = useRegionModel()
  const displayed = useDisplayedValues()
  // Map and Plots read the displayed values (rates when normalised); the Table stays on published values.
  const showsDisplayed = currentTab === 'map' || currentTab === 'plots'
  const model = showsDisplayed ? displayed.model : rawModel
  const measure = showsDisplayed ? displayed.measure : rawMeasure
  const selected = useSelectedRegion()
  const {
    manifest,
    year,
    metric,
    metrics,
    seriesData,
    plotYearRange,
    plotSeriesSelection,
    comparison,
    selectRegion,
    toggleComparisonRegion,
    clearComparisonRegions,
    setValueMode,
  } = useAppStore(useShallow((s) => ({
    manifest: s.datasetManifest,
    year: s.currentYear,
    metric: s.selectedMetric,
    metrics: s.availableMetrics,
    seriesData: s.seriesData,
    plotYearRange: s.plotYearRange,
    plotSeriesSelection: s.plotSeriesSelection,
    comparison: s.comparisonRegions,
    selectRegion: s.selectRegion,
    toggleComparisonRegion: s.toggleComparisonRegion,
    clearComparisonRegions: s.clearComparisonRegions,
    setValueMode: s.setValueMode,
  })))

  const selectedChoice: ShowAsChoice['id'] = displayed.option?.id ?? 'total'
  const showAsText = displayed.decision ? showAsHelp(displayed.resolved, displayed.decision.reason) : ''
  const levelNoun = displayed.level === 'province' ? 'province' : 'district'
  /** The markers row: totals over a rate (rate = colour, total = size), or why it does not apply. */
  const markers = displayed.display === 'normalized-choropleth' && displayed.rawMeasure.additive
    ? { label: 'Totals as circles', hint: 'Circle area shows the published total; colour shows the rate', disabled: false }
    : displayed.display === 'symbols'
      ? { label: 'Totals as circles', hint: 'The map already sizes circles by the total', disabled: true }
      : { label: 'Totals as circles', hint: 'These values are rates or averages, so there is no total to size', disabled: true }

  const sortedYears = useMemo(() => [...(active?.years ?? [])].sort((a, b) => a - b), [active?.years])
  const sliderMarks = useMemo(() => {
    const labelled = new Set<number>()
    if (sortedYears.length <= 6) sortedYears.forEach((y) => labelled.add(y))
    else if (sortedYears.length > 0) {
      labelled.add(sortedYears[0])
      labelled.add(sortedYears[sortedYears.length - 1])
      const step = Math.max(2, Math.floor(sortedYears.length / 4))
      // Intermediate labels keep clear of the end labels so years never print over each other.
      const first = sortedYears[0]
      const last = sortedYears[sortedYears.length - 1]
      const gap = (last - first) * 0.12
      for (let i = step; i < sortedYears.length - 2; i += step) {
        if (sortedYears[i] - first >= gap && last - sortedYears[i] >= gap) labelled.add(sortedYears[i])
      }
    }
    return sortedYears.map((year) => ({ value: year, label: labelled.has(year) ? `${year}` : undefined }))
  }, [sortedYears])

  const plotRangeValue: [number, number] = plotYearRange && sortedYears.length > 0
    ? [
        Math.max(sortedYears[0], Math.min(plotYearRange[0], plotYearRange[1])),
        Math.min(sortedYears[sortedYears.length - 1], Math.max(plotYearRange[0], plotYearRange[1])),
      ]
    : sortedYears.length > 0
      ? [sortedYears[0], sortedYears[sortedYears.length - 1]]
      : [new Date().getFullYear(), new Date().getFullYear()]

  const seriesNames = useMemo(() => Object.keys(seriesData).sort((a, b) => a.localeCompare(b)), [seriesData])
  const enabledLayerCount = [showChoropleth, showCentroids && !markers.disabled, showRivers, showBasins, showPlants, showGrid, showCebLive].filter(Boolean).length
  const showRandom = currentTab !== 'sources' && Boolean(onRandomPick)

  // Focus moves into the sheet only when a person opened it. The first-load
  // collapse on phones used to bounce focus onto the rail, which showed its
  // tooltip and a stuck focus ripple without anyone touching anything.
  const userOpenedRef = useRef(false)
  useEffect(() => {
    if (openRequestId > 0) userOpenedRef.current = true
  }, [openRequestId])
  useEffect(() => {
    if (!isMobile || !open || !userOpenedRef.current) return
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const frame = requestAnimationFrame(() => {
      dialogRef.current?.querySelector<HTMLElement>('[data-sidebar-close]')?.focus()
    })
    return () => {
      cancelAnimationFrame(frame)
      userOpenedRef.current = false
      requestAnimationFrame(() => {
        const fallback = document.querySelector<HTMLElement>('[aria-label="Expand sidebar"]')
        ;(isMobile ? fallback : previousFocusRef.current)?.focus()
      })
    }
  }, [isMobile, open])

  const trapMobileDialogFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isMobile || !open || event.key !== 'Tab') return
    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    ).filter((el) => !el.hasAttribute('hidden') && el.getClientRects().length > 0 && window.getComputedStyle(el).visibility !== 'hidden')
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const analysis = loading && !model ? (
    <Box className="space-y-2">
      <Skeleton variant="rectangular" height={44} className="rounded-md" />
      <Skeleton variant="rectangular" height={132} className="rounded-md" />
    </Box>
  ) : selected ? (
    <RegionProfile
      name={selected}
      model={model}
      measure={measure}
      datasetId={active?.id ?? null}
      datasetName={active?.name ?? 'This dataset'}
      datasetNote={active?.description}
      manifest={manifest}
      currentTab={currentTab}
      comparison={comparison}
      playbackActive={mapPlaybackActive}
      frameMs={mapPlaybackFrameMs}
      onClear={() => selectRegion(null)}
      onOpenTab={onOpenTab}
      onTogglePin={toggleComparisonRegion}
      onSwitchDataset={onDatasetChange}
    />
  ) : model ? (
    <>
      <SnapshotStats model={model} measure={measure} playbackActive={mapPlaybackActive} frameMs={mapPlaybackFrameMs} onSelect={selectRegion} />
      <p className="text-[12px] leading-snug text-[var(--ink-3)]">
        Select a {model.level} on the map, in the table or in the plot legend to see its profile.
      </p>
    </>
  ) : active ? (
    <p className="rounded-md border border-dashed border-[var(--border-2)] px-3 py-3 text-[12.5px] leading-snug text-[var(--ink-2)]">
      {active.level === 'national'
        ? 'This is a national series with no regional breakdown. The Plots and Table tabs show it in full.'
        : 'No regional values for this year.'}
    </p>
  ) : null

  return (
    <>
      {isMobile && open && (
        <button
          type="button"
          data-testid="inspector-backdrop"
          aria-label="Dismiss dataset inspector"
          onClick={onClose}
          className="fixed inset-0 z-[var(--layer-sheet-backdrop)] cursor-default bg-[rgba(15,19,17,0.46)] backdrop-blur-[1px] md:hidden"
        />
      )}
      <motion.div
        ref={dialogRef}
        data-testid="dataset-inspector"
        layout
        initial={false}
        animate={{ opacity: 1 }}
        transition={{ layout: { type: 'tween', duration: prefersReducedMotion ? 0 : 0.3, ease: [0.22, 1, 0.36, 1] } }}
        role={isMobile && open ? 'dialog' : undefined}
        aria-modal={isMobile && open ? true : undefined}
        aria-label={isMobile && open ? 'Dataset inspector' : undefined}
        onKeyDown={trapMobileDialogFocus}
        onKeyDownCapture={(event) => {
          if (isMobile && open && event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
        className={`fixed z-[var(--layer-inspector)] flex flex-col overflow-hidden rounded-md border border-[var(--border)] bg-surface/95 shadow-[var(--shadow-sm)] backdrop-blur-sm md:relative md:h-full md:shrink-0 ${open ? 'inset-x-0 bottom-0 top-auto max-h-[min(78dvh,44rem)] min-w-0 rounded-b-none pb-[env(safe-area-inset-bottom)] md:inset-auto md:max-h-none md:w-[300px] md:rounded-md md:pb-0 lg:w-[330px] xl:w-[360px]' : 'right-2 top-[var(--command-rail-top)] h-auto max-h-[calc(100dvh-var(--command-rail-top)-1rem)] w-[52px] md:inset-auto md:h-full md:w-[52px]'}`}
        style={{ color: 'var(--ink)' }}
      >
        {!open ? (
          <Box className="flex h-full min-h-0 flex-col items-center gap-2 px-1 py-2.5">
            <Tooltip title="Open inspector" placement="left" disableFocusListener disableTouchListener>
              <IconButton
                onClick={() => {
                  userOpenedRef.current = true
                  onClose()
                }}
                size="small"
                aria-label="Expand sidebar"
                className="bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
                sx={{ width: { xs: 44, sm: 36 }, height: { xs: 44, sm: 36 } }}
              >
                <ChevronLeftIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            {showRandom && (
              <Tooltip title="Random dataset" placement="left" disableFocusListener disableTouchListener>
                <span>
                  <IconButton
                    size="small"
                    onClick={onRandomPick}
                    disabled={randomDisabled}
                    aria-label="Random dataset"
                    className="bg-[var(--surface-2)] hover:bg-[var(--surface-3)]"
                    sx={{ width: { xs: 44, sm: 36 }, height: { xs: 44, sm: 36 } }}
                  >
                    <ShuffleIcon fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
            )}
            {currentTab === 'map' && (
              <Tooltip title="Region shading" placement="left" disableFocusListener disableTouchListener>
                <label data-touch-target className="flex h-11 w-11 cursor-pointer items-center justify-center">
                  <Switch
                    size="small"
                    checked={showChoropleth}
                    onChange={(_, checked) => onToggleChoropleth(checked)}
                    inputProps={{ 'aria-label': 'Region shading' }}
                  />
                </label>
              </Tooltip>
            )}
          </Box>
        ) : (
          <>
            <Box className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
              <h2 className="font-serif-identity text-[13px] font-semibold text-[var(--ink)]">Inspector</h2>
              <IconButton data-sidebar-close onClick={onClose} size="small" aria-label="Collapse sidebar" className="shrink-0 bg-[var(--surface-2)] hover:bg-[var(--surface-3)]">
                <ChevronRightIcon />
              </IconButton>
            </Box>

            <Box className="flex-1 space-y-4 overflow-y-auto px-4 pb-5 pt-3">
              <DatasetSummary
                manifest={manifest}
                active={active}
                year={year}
                measure={measure}
                currentTab={currentTab}
                metric={metric}
                metrics={metrics}
                onDatasetChange={onDatasetChange}
                onMetricChange={onMetricChange}
                onRandomPick={showRandom ? onRandomPick : undefined}
                randomDisabled={randomDisabled}
                onViewSource={() => onOpenTab('sources')}
              />

              <div className="space-y-2" aria-live="polite">{analysis}</div>

              {comparison.length > 0 && (
                <section aria-labelledby="pinned-heading" className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h3 id="pinned-heading" className="term-label">Pinned for comparison</h3>
                    <button type="button" onClick={clearComparisonRegions} className="min-h-[28px] text-[12px] text-[var(--ink-2)] underline underline-offset-[3px] hover:text-[var(--ink)]">
                      Clear
                    </button>
                  </div>
                  <ul className="flex flex-wrap gap-1.5">
                    {comparison.map((name) => (
                      <li key={name} className="flex items-center gap-1 rounded-[5px] border border-dashed border-[var(--accent)] py-0.5 pl-2 pr-0.5 text-[12px] font-semibold">
                        <button type="button" onClick={() => selectRegion(name)} className="hover:text-[var(--accent)]">{name}</button>
                        <button type="button" aria-label={`Unpin ${name}`} onClick={() => toggleComparisonRegion(name)} className="flex h-5 w-5 items-center justify-center rounded-[4px] text-[var(--ink-3)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]">
                          <span aria-hidden>×</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {currentTab === 'plots' && sortedYears.length > 1 && (
                <section aria-labelledby="plot-range-heading" className="rounded-md border border-[var(--border)] px-3 pb-3 pt-2.5">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <h3 id="plot-range-heading" className="term-label">Plot years</h3>
                    <span className="num text-[12.5px] font-semibold text-[var(--accent)]">{plotRangeValue[0]}–{plotRangeValue[1]}</span>
                  </div>
                  <Slider
                    value={plotRangeValue}
                    min={sortedYears[0]}
                    max={sortedYears[sortedYears.length - 1]}
                    marks={sliderMarks}
                    step={null}
                    onChange={(_, value) => {
                      if (Array.isArray(value) && value.length === 2) onPlotYearRangeChange([value[0], value[1]])
                    }}
                    getAriaLabel={(i) => (i === 0 ? 'First plotted year' : 'Last plotted year')}
                    valueLabelDisplay="auto"
                    size="small"
                    sx={{
                      ...plotYearRangeSliderSx,
                      [`& .MuiSlider-markLabel[data-index="${sortedYears.length - 1}"]`]: { transform: 'translateX(-100%)' },
                    }}
                  />
                </section>
              )}

              {currentTab === 'plots' && seriesNames.length > 0 && (
                <PlotSeriesPicker
                  seriesNames={seriesNames}
                  selected={plotSeriesSelection.filter((n) => seriesNames.includes(n))}
                  seriesData={displayed.option ? displayed.series.values : seriesData}
                  priority={[selected, ...comparison].filter((n): n is string => Boolean(n))}
                  onChange={onPlotSeriesSelectionChange}
                  isDark={darkMode}
                />
              )}

              {currentTab === 'map' && (
                <>
                  <section aria-labelledby="framing-heading" className="border-t border-rule/70 pt-2">
                    <h3 id="framing-heading" className="term-label mb-1.5">Map framing</h3>
                    <Box role="radiogroup" aria-label="Map framing" className="grid grid-cols-4 gap-1">
                      {(['auto', 'left', 'center', 'right'] as const).map((placement) => {
                        const checked = mapViewportPlacement === placement
                        return (
                          <ButtonBase
                            key={placement}
                            role="radio"
                            aria-checked={checked}
                            onClick={() => onMapViewportPlacementChange(placement)}
                            className="min-h-8 rounded-md px-1 text-[12px] font-semibold capitalize"
                            sx={{
                              color: checked ? 'var(--on-accent)' : 'var(--ink-2)',
                              backgroundColor: checked ? 'var(--accent)' : 'var(--surface-2)',
                            }}
                          >
                            {placement}
                          </ButtonBase>
                        )
                      })}
                    </Box>
                  </section>

                  {displayed.choices.length > 0 && (
                    <ShowAsControl
                      choices={displayed.choices}
                      selected={selectedChoice}
                      help={showAsText}
                      disabled={loading}
                      onChoose={(id) => setValueMode(valueModeForChoice(id, displayed.resolved.recommended))}
                    />
                  )}

                  <Disclosure
                    title="Layers"
                    meta={<span className="num text-[11px] text-[var(--ink-3)]">{enabledLayerCount} on</span>}
                    open={layersOpen}
                    onToggle={() => setLayersOpen((v) => !v)}
                  >
                    {availableAdminLevels.length > 1 && (
                      <div className="mb-2 px-1">
                        <span className="mb-1 block text-[12px] font-semibold text-[var(--ink-2)]" id="heat-level-label">Shade by</span>
                        <div role="group" aria-labelledby="heat-level-label" className="flex gap-1 rounded-md border border-[var(--border)] p-0.5">
                          {availableAdminLevels.map((level) => {
                            const pressed = renderLevel === level
                            return (
                              <ButtonBase
                                key={level}
                                onClick={() => onAdminLevelChange(level)}
                                aria-pressed={pressed}
                                className="min-h-7 flex-1 rounded-[5px] px-1 text-[12px] font-semibold capitalize"
                                sx={{ color: pressed ? 'var(--on-accent)' : 'var(--ink-2)', backgroundColor: pressed ? 'var(--accent)' : 'transparent' }}
                              >
                                {level === 'city' ? 'Cities' : `${level}s`}
                              </ButtonBase>
                            )
                          })}
                        </div>
                        <p className="mt-1 text-[11px] leading-snug text-[var(--ink-3)]">Finer areas inherit their parent region’s value.</p>
                      </div>
                    )}
                    <LayerRow swatch={<span className="h-3 w-4 rounded-[3px] border border-[var(--border-2)]" style={{ background: REGION_SHADING_GRADIENT_CSS }} />} label="Region shading" hint="Colours regions by the selected year’s value" checked={showChoropleth} onChange={onToggleChoropleth} />
                    <LayerRow
                      swatch={<span className="h-2.5 w-2.5 rounded-full border border-[var(--border-2)] bg-[var(--ink-3)]" />}
                      label={markers.label}
                      hint={markers.disabled ? markers.hint : `${markers.hint}, one per ${levelNoun}`}
                      checked={showCentroids}
                      disabled={markers.disabled}
                      onChange={onToggleCentroids}
                    />
                    <LayerRow swatch={<span className="h-[3px] w-4 rounded-full" style={{ background: darkMode ? '#5fa8d3' : '#2e6f9e' }} />} label="Rivers" checked={showRivers} onChange={onToggleRivers} />
                    <LayerRow swatch={<span className="h-3 w-4 rounded-[3px] border border-dashed" style={{ borderColor: darkMode ? '#6fc2b4' : '#2c7a6e' }} />} label="River basins" hint="HydroBASINS watersheds; not clickable" checked={showBasins} onChange={onToggleBasins} />
                    <LayerRow swatch={<span className="flex gap-0.5"><span className="h-1.5 w-1.5 rounded-full bg-[#4ea3d1]" /><span className="h-1.5 w-1.5 rounded-full bg-[#f2c14e]" /></span>} label="Power plants" hint="CSE-listed hydro, solar and wind, sized by capacity" checked={showPlants} onChange={onTogglePlants} />
                    <LayerRow swatch={<span className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: darkMode ? '#cf9b46' : '#9a6a24' }} />} label="CEB grid" hint="Transmission lines from OpenStreetMap" checked={showGrid} onChange={onToggleGrid} />
                    <LayerRow swatch={<span className="flex h-2.5 w-4 overflow-hidden rounded-[2px]"><span className="w-1/2 bg-[#8a8f98]" /><span className="w-1/4 bg-[#4ea3d1]" /><span className="w-1/4 bg-[#6fcf97]" /></span>} label="CEB generation mix" hint="National snapshot; shows its reading time" checked={showCebLive} onChange={onToggleCebLive} />
                  </Disclosure>
                </>
              )}
            </Box>
          </>
        )}
      </motion.div>
    </>
  )
}
