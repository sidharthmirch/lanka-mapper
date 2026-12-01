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
import LayersIcon from '@mui/icons-material/Layers'
import FormatColorFillIcon from '@mui/icons-material/FormatColorFill'
import { onRadioGroupKeyDown } from '@/lib/radioGroupKeys'
import CloseIcon from '@mui/icons-material/Close'
import type { AppTab, MapAdminLevel } from '@/types'
import { useAppStore } from '@/store'
import { useActiveDataset, useActiveMeasure, usePlotSeriesSelection, useRegionModel, useSelectedRegion } from '@/hooks/useAnalysis'
import { useDisplayedValues } from '@/hooks/useDisplayedValues'
import { compactShowAsLabels, showAsHelp, valueModeForChoice, WHOLE_REGION_LABEL, type ShowAsChoice } from '@/lib/displayedValues'
import { GRADIENT_PRESETS, REGION_SHADING_GRADIENT_CSS, swatchStops } from '@/lib/uiThemePresets'
import { REFERENCE_LAYER_STYLE } from '@/lib/mapLayerPalette'
import type { MapViewportPlacement } from '@/lib/mapViewport'
import PlotSeriesPicker from '@/components/tabs/PlotSeriesPicker'
import DatasetSummary from '@/components/inspector/DatasetSummary'
import RegionProfile from '@/components/inspector/RegionProfile'
import RegionCompare from '@/components/inspector/RegionCompare'
import { useActivateRegion } from '@/hooks/useActivateRegion'
import ViewColumnIcon from '@mui/icons-material/ViewColumn'
import { formatValue } from '@/lib/formatDataValue'
import SnapshotStats from '@/components/inspector/SnapshotStats'

interface SidebarProps {
  /** Full panel, or the narrow rail when false. */
  open: boolean
  /** Header close and rail expand. */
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
  darkMode: boolean
  mapPlaybackActive?: boolean
  mapPlaybackFrameMs?: number
  mapViewportPlacement: MapViewportPlacement
  onMapViewportPlacementChange: (placement: MapViewportPlacement) => void
  /** Bumped when a control outside the inspector opens it for the user (e.g. "Open profile"). */
  openRequestId?: number
}

/** Labels sit below the track, and the square plate thumbs match the map time card (MapTimeToolbar). Inset by half a thumb so the end thumbs stay inside the panel. */
const plotYearRangeSliderSx = {
  mt: 0.5,
  mx: '7px',
  width: 'calc(100% - 14px)',
  boxSizing: 'border-box',
  overflow: 'visible',
  color: 'var(--ink)',
  '& .MuiSlider-rail': { opacity: 1, height: 4, borderRadius: 0, backgroundColor: 'var(--rule)' },
  '& .MuiSlider-track': { border: 'none', height: 4, borderRadius: 0, backgroundColor: 'var(--ink-2)' },
  '& .MuiSlider-thumb': {
    width: 14,
    height: 14,
    borderRadius: '3px',
    backgroundColor: 'var(--plate)',
    border: '2px solid var(--ink)',
    boxShadow: 'none',
    '&::before': { boxShadow: 'none' },
    '&:hover': { boxShadow: '0 0 0 3px var(--rule)' },
    '&.Mui-focusVisible': { boxShadow: 'none', outline: '2px solid var(--focus)', outlineOffset: '2px' },
    '&.Mui-active': { boxShadow: '0 0 0 4px var(--rule)' },
  },
  '& .MuiSlider-root.MuiSlider-marked': { marginBottom: '30px' },
  '& .MuiSlider-mark': { display: 'none' },
  '& .MuiSlider-markLabel': {
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums lining-nums',
    color: 'var(--ink-2)',
    whiteSpace: 'nowrap',
    lineHeight: 1.35,
    top: '46px',
    transform: 'translateX(-50%)',
    '@media (pointer: coarse)': { top: '52px' },
  },
  // MUI interleaves mark and label spans, so the end labels are pinned by index.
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
      className={`flex items-center justify-between gap-2 rounded px-2 py-1 ${disabled ? 'cursor-default' : 'cursor-pointer hover:bg-fill'}`}
    >
      <span className={`flex min-w-0 items-center gap-2 ${disabled ? 'opacity-60' : ''}`}>
        <span aria-hidden className="flex w-4 shrink-0 justify-center">{swatch}</span>
        <span className="min-w-0">
          <span className="block text-m font-semibold text-ink">{label}</span>
          {hint && <span className="block text-s text-ink-3">{hint}</span>}
        </span>
      </span>
      <Switch size="small" checked={checked && !disabled} disabled={disabled} onChange={(_, value) => onChange(value)} inputProps={{ 'aria-label': label }} />
    </label>
  )
}

/** Segment states shared by the inspector's choice groups: the selected option sits on a white plate (.option-on). */
function segmentSx(checked: boolean) {
  return {
    color: checked ? 'var(--ink)' : 'var(--ink-2)',
    backgroundColor: checked ? 'var(--surface)' : 'var(--fill)',
    border: '1px solid',
    borderColor: checked ? 'var(--ink)' : 'transparent',
    fontWeight: checked ? 700 : 600,
    transition: 'background-color 150ms ease, color 150ms ease',
    '&:hover': { backgroundColor: checked ? 'var(--surface)' : 'var(--rule)', color: 'var(--ink)' },
    '&:active': { backgroundColor: checked ? 'var(--fill)' : 'var(--rule-strong)' },
    '&.Mui-focusVisible': { outline: '2px solid var(--focus)', outlineOffset: '1px' },
    '&.Mui-disabled': { opacity: 0.45 },
  } as const
}

/** "Show as": the recommended rate, other valid rates, and Total. Over three choices collapse to Rate | Total plus a select for the rate. */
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
  // Short segment labels: the shared denominator noun moves to the heading, so no label wraps.
  const short = compactShowAsLabels(choices)
  const segments: ShowAsChoice[] = compact
    ? [{ id: isRate ? selected : (rates.some((r) => r.id === lastRate) ? lastRate : rates[0].id), label: 'Rate' }, { id: 'total', label: WHOLE_REGION_LABEL }]
    : choices.map((c) => ({ ...c, label: short.labels[c.id] ?? c.label }))
  const rows = !compact && short.stacked
  return (
    <section aria-labelledby="show-as-heading" className="border-t border-rule pt-2">
      <h3 id="show-as-heading" className="label mb-1.5">Show as{!compact && short.noun ? `, relative to ${short.noun}` : ''}</h3>
      <Box
        role="radiogroup"
        aria-labelledby="show-as-heading"
        onKeyDown={onRadioGroupKeyDown}
        className="grid gap-1"
        sx={{ gridTemplateColumns: rows ? '1fr' : `repeat(${segments.length}, minmax(0, 1fr))` }}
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
              className={`min-h-8 whitespace-nowrap rounded px-1.5 py-1 text-s leading-tight ${rows ? '!justify-start' : ''}`}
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
            className="mt-1 h-8 w-full rounded border border-rule-strong bg-surface px-2 text-m font-semibold text-ink hover:border-ink disabled:opacity-45"
          >
            {rates.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </>
      )}
      <p className="mt-1 text-s text-ink-3">{help}</p>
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
    <div className="border-t border-rule pt-2">
      <ButtonBase
        onClick={onToggle}
        aria-expanded={open}
        className="min-h-[32px] rounded px-1 text-left hover:bg-fill active:bg-rule"
        sx={{ color: 'var(--ink)', display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <span className="label">{title}</span>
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
 * The inspector: compatible-dataset switching and provenance, the selected
 * region's profile (or the year's snapshot), then view controls for the active
 * tab. Theme and catalog health live on the rail.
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
  const [mapOptionsOpen, setMapOptionsOpen] = useState(false)
  const [datasetOpenInCompare, setDatasetOpenInCompare] = useState(false)

  const active = useActiveDataset()
  const rawMeasure = useActiveMeasure()
  const rawModel = useRegionModel()
  const displayed = useDisplayedValues()
  // Map, Plots and Table read the displayed values (rates when normalised), so every tab ranks alike.
  const showsDisplayed = currentTab !== 'sources'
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
    comparison,
    selectRegion,
    toggleComparisonRegion,
    clearComparisonRegions,
    setValueMode,
    gradientPresetId,
    setGradientPresetId,
    inspectorCompare,
    setInspectorCompare,
  } = useAppStore(useShallow((s) => ({
    manifest: s.datasetManifest,
    year: s.currentYear,
    metric: s.selectedMetric,
    metrics: s.availableMetrics,
    seriesData: s.seriesData,
    plotYearRange: s.plotYearRange,
    comparison: s.comparisonRegions,
    selectRegion: s.selectRegion,
    toggleComparisonRegion: s.toggleComparisonRegion,
    clearComparisonRegions: s.clearComparisonRegions,
    setValueMode: s.setValueMode,
    gradientPresetId: s.gradientPresetId,
    setGradientPresetId: s.setGradientPresetId,
    inspectorCompare: s.inspectorCompare,
    setInspectorCompare: s.setInspectorCompare,
  })))
  // The selection and the pinned regions, once each: the columns of the side-by-side view.
  const compareNames = useMemo(() => {
    const seen = new Set<string>()
    return [selected, ...comparison].filter((n): n is string => {
      if (!n || seen.has(n.toLowerCase())) return false
      seen.add(n.toLowerCase())
      return true
    })
  }, [selected, comparison])
  const canCompare = compareNames.length >= 2
  const activateRegion = useActivateRegion()
  const compareMode = inspectorCompare && canCompare
  const [viewportWidth, setViewportWidth] = useState(1280)
  useEffect(() => {
    const update = () => setViewportWidth(window.innerWidth)
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  // Wide enough for every column up to about three fifths of the window; the grid scrolls past that.
  const compareWidth = Math.max(360, Math.min(Math.round(viewportWidth * 0.62), 180 + 150 * compareNames.length))
  // The picker lists what the Plots tab draws (the rate when one is shown).
  const plotSeries = displayed.option ? displayed.series.values : seriesData
  const plotSeriesSelection = usePlotSeriesSelection(plotSeries)
  const refLayers = darkMode ? REFERENCE_LAYER_STYLE.dark : REFERENCE_LAYER_STYLE.light

  const selectedChoice: ShowAsChoice['id'] = displayed.option?.id ?? 'total'
  const showAsText = displayed.decision ? showAsHelp(displayed.resolved, displayed.decision.reason) : ''
  const levelNoun = displayed.level === 'province' ? 'province' : 'district'
  /** The markers row: totals over a rate (rate = colour, total = size), or why it does not apply. */
  const markers = displayed.display === 'normalized-choropleth' && displayed.rawMeasure.additive
    ? { label: 'Totals as circles', hint: 'The shading shows the rate; circle area shows the published total', disabled: false }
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
  const contextLayerCount = [showRivers, showBasins, showPlants, showGrid, showCebLive].filter(Boolean).length
  const enabledLayerCount = [showChoropleth, showCentroids && !markers.disabled].filter(Boolean).length + contextLayerCount
  const layersPanelOpen = useAppStore((s) => s.layersPanelOpen)
  const setLayersPanelOpen = useAppStore((s) => s.setLayersPanelOpen)
  const showRandom = currentTab !== 'sources' && Boolean(onRandomPick)

  // Focus moves into the sheet only when a person opened it, so the first-load phone collapse doesn't focus (and tooltip) the rail.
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
        const fallback = document.querySelector<HTMLElement>('[aria-label="Expand inspector"]')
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

  // "Show as" changes what every view means (map colours, plot lines, the table's ranked column), so it sits under the picker.
  const showAs = currentTab !== 'sources' && displayed.choices.length > 0 ? (
    <ShowAsControl
      choices={displayed.choices}
      selected={selectedChoice}
      help={showAsText}
      disabled={loading}
      onChoose={(id) => setValueMode(valueModeForChoice(id, displayed.resolved.recommended))}
    />
  ) : null

  const analysis = loading && !model ? (
    <Box className="space-y-2">
      <Skeleton variant="rectangular" height={44} className="rounded" />
      <Skeleton variant="rectangular" height={132} className="rounded" />
    </Box>
  ) : compareMode ? (
    <RegionCompare
      names={compareNames}
      selected={selected}
      model={model}
      measure={measure}
      datasetId={active?.id ?? null}
      datasetName={active?.name ?? 'This dataset'}
      manifest={manifest}
      onSelect={activateRegion}
      onUnpin={toggleComparisonRegion}
      onSwitchDataset={onDatasetChange}
    />
  ) : selected && active?.level !== 'national' ? (
    // A national series has no regional values, so a leftover selection gets the plain note below, not a profile of blanks.
    <RegionProfile
      name={selected}
      model={model}
      measure={measure}
      datasetId={active?.id ?? null}
      datasetName={active?.name ?? 'This dataset'}
      datasetNote={active?.description}
      quality={displayed.qualityAt(selected)}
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
      <SnapshotStats model={model} measure={measure} playbackActive={mapPlaybackActive} frameMs={mapPlaybackFrameMs} onSelect={activateRegion} />
      <p className="text-s text-ink-3">
        Select a {model.level} on the map, in the table or in the plot legend to see its profile.
      </p>
    </>
  ) : active ? (
    <p className="rounded border border-dashed border-rule-strong px-3 py-3 text-m text-ink-2">
      {active.level === 'national'
        ? 'This dataset has one figure for the whole country. Plots shows it over time and Table as numbers.'
        : 'No regional values for this year.'}
    </p>
  ) : null

  return (
    <>
      {isMobile && open && (
        <button
          type="button"
          data-testid="inspector-backdrop"
          aria-label="Close inspector"
          onClick={onClose}
          className="fixed inset-0 z-[var(--layer-sheet-backdrop)] cursor-default bg-ink/40 md:hidden"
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
        aria-label={isMobile && open ? 'Inspector' : undefined}
        onKeyDown={trapMobileDialogFocus}
        style={open && compareMode && !isMobile ? { width: compareWidth } : undefined}
        onKeyDownCapture={(event) => {
          if (isMobile && open && event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
        className={`fixed z-[var(--layer-inspector)] flex flex-col overflow-hidden rounded border border-rule bg-surface text-ink md:relative md:h-full md:shrink-0 md:shadow-none ${open ? 'inset-x-0 bottom-0 top-auto max-h-[min(78dvh,44rem)] min-w-0 rounded-b-none pb-[env(safe-area-inset-bottom)] shadow-float md:inset-auto md:max-h-none md:w-[300px] md:rounded md:pb-0 lg:w-[330px] xl:w-[360px]' : 'right-2 top-[var(--command-rail-top)] h-auto max-h-[calc(100dvh-var(--command-rail-top)-1rem)] w-[52px] shadow-float md:inset-auto md:h-full md:w-[52px]'}`}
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
                aria-label="Expand inspector"
                className="bg-fill hover:bg-rule active:bg-rule-strong"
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
                    className="bg-fill hover:bg-rule active:bg-rule-strong"
                    sx={{ width: { xs: 44, sm: 36 }, height: { xs: 44, sm: 36 } }}
                  >
                    <ShuffleIcon fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
            )}
            {currentTab === 'map' && (
              <Tooltip title={showChoropleth ? 'Hide region shading' : 'Show region shading'} placement="left" disableFocusListener disableTouchListener>
                <button
                  type="button"
                  data-touch-target
                  aria-pressed={showChoropleth}
                  aria-label="Region shading"
                  onClick={() => onToggleChoropleth(!showChoropleth)}
                  className={`flex h-11 w-11 items-center justify-center rounded border sm:h-9 sm:w-9 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus ${
                    showChoropleth ? 'plate-ink' : 'border-rule-strong bg-surface text-ink-2 hover:border-ink hover:text-ink'
                  }`}
                >
                  <FormatColorFillIcon fontSize="small" aria-hidden />
                </button>
              </Tooltip>
            )}
            {currentTab === 'map' && (
              <Tooltip title={layersPanelOpen ? 'Close map layers' : 'Rivers, basins, plants and grid'} placement="left" disableFocusListener disableTouchListener>
                <button
                  type="button"
                  data-touch-target
                  aria-pressed={layersPanelOpen}
                  aria-label="Map layers"
                  onClick={() => setLayersPanelOpen(!layersPanelOpen)}
                  className={`flex h-11 w-11 items-center justify-center gap-0.5 rounded border sm:h-9 sm:w-9 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus ${
                    layersPanelOpen ? 'plate-ink' : 'border-rule-strong bg-surface text-ink-2 hover:border-ink hover:text-ink'
                  }`}
                >
                  <LayersIcon fontSize="small" aria-hidden />
                </button>
              </Tooltip>
            )}
          </Box>
        ) : (
          <>
            <Box className="flex items-center justify-between gap-2 border-b border-rule px-3 py-2">
              <h2 className="font-semi text-l font-bold text-ink">Inspector</h2>
              {canCompare && (
                <span className="ml-auto flex items-stretch">
                  <Tooltip title={compareMode ? 'Close Compare' : 'Show the selection and pinned regions side by side'}>
                    <button
                      type="button"
                      aria-pressed={compareMode}
                      data-testid="inspector-compare-toggle"
                      onClick={() => setInspectorCompare(!inspectorCompare)}
                      className={`flex min-h-[30px] items-center gap-1 rounded-l border px-2 text-s font-semibold ${compareMode ? 'toggle-on' : 'border-rule-strong bg-surface text-ink hover:border-ink hover:bg-fill'}`}
                    >
                      <ViewColumnIcon aria-hidden sx={{ fontSize: 16 }} />
                      Compare
                    </button>
                  </Tooltip>
                  <Tooltip title="Clear Compare: unpin every region">
                    <button
                      type="button"
                      aria-label="Clear Compare"
                      data-testid="inspector-compare-clear"
                      onClick={clearComparisonRegions}
                      className="flex min-h-[30px] min-w-[30px] items-center justify-center rounded-r border border-l-0 border-rule-strong bg-surface text-ink hover:bg-fill active:bg-rule"
                    >
                      <CloseIcon aria-hidden sx={{ fontSize: 16 }} />
                    </button>
                  </Tooltip>
                </span>
              )}
              <IconButton data-sidebar-close onClick={onClose} size="small" aria-label="Collapse inspector" className="shrink-0 bg-fill hover:bg-rule active:bg-rule-strong">
                <ChevronRightIcon />
              </IconButton>
            </Box>

            <Box className="flex-1 space-y-4 overflow-y-auto px-3 pb-4 pt-3">
              {/* In Compare the comparison leads; the dataset block folds to one line above it. */}
              {compareMode && (
                <div className="space-y-2" aria-live={mapPlaybackActive ? 'off' : 'polite'}>{analysis}</div>
              )}
              {compareMode && (
                <button
                  type="button"
                  aria-expanded={datasetOpenInCompare}
                  onClick={() => setDatasetOpenInCompare((v) => !v)}
                  className="flex min-h-[32px] w-full items-center justify-between gap-2 rounded border-t border-rule px-1 pt-1 text-left hover:bg-fill active:bg-rule"
                >
                  <span className="min-w-0 truncate text-s"><span className="label">Dataset</span> <span className="text-ink">{active?.name ?? ''}</span></span>
                  <ExpandMoreIcon aria-hidden sx={{ fontSize: 18, color: 'var(--ink-3)', transition: 'transform 0.2s ease', transform: datasetOpenInCompare ? 'rotate(180deg)' : 'none' }} />
                </button>
              )}
              {(!compareMode || datasetOpenInCompare) && (
                <>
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
                    afterPicker={showAs}
                  />
                </>
              )}

              {!compareMode && (
                <div className="space-y-2" aria-live={mapPlaybackActive ? 'off' : 'polite'}>{analysis}</div>
              )}

              {/* Pinned regions waiting for a partner; once Compare can open, its header button and clear control take over. */}
              {comparison.length > 0 && !compareMode && (
                <section aria-labelledby="pinned-heading" className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 id="pinned-heading" className="label">Pinned for Compare</h3>
                    {!canCompare && (
                      <button type="button" onClick={clearComparisonRegions} className="min-h-[28px] text-s text-link underline hover:text-ink">
                        Clear Compare
                      </button>
                    )}
                  </div>
                  {!canCompare && <p className="text-s text-ink-3">Select a region or Shift+click another to open Compare.</p>}
                  <ul className="flex flex-wrap gap-1.5">
                    {comparison.map((name) => {
                      const row = model?.byName.get(name.toLowerCase()) ?? null
                      return (
                      <li key={name} className="flex items-center gap-1 rounded border border-dashed border-ink py-0.5 pl-2 pr-0.5 text-s font-semibold">
                        <button type="button" onClick={() => activateRegion(name)} className="hover:underline">
                          {name}
                          {row && model && <span className="num ml-1 font-normal text-ink-2">{formatValue(row.value, measure, 'tooltip', { domain: model.domain })} · #{row.rank}</span>}
                        </button>
                        <button type="button" data-touch-target aria-label={`Unpin ${name}`} onClick={() => toggleComparisonRegion(name)} className="flex h-6 w-6 items-center justify-center rounded text-ink-3 hover:bg-fill hover:text-ink active:bg-rule">
                          <CloseIcon aria-hidden sx={{ fontSize: 14 }} />
                        </button>
                      </li>
                      )
                    })}
                  </ul>
                </section>
              )}

              {currentTab === 'plots' && sortedYears.length > 1 && (
                <section aria-labelledby="plot-range-heading" className="border-t border-rule pt-2">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <h3 id="plot-range-heading" className="label">Plot years</h3>
                    <span className="num text-m font-bold text-ink">{plotRangeValue[0]}–{plotRangeValue[1]}</span>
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
                  seriesData={plotSeries}
                  priority={[selected, ...comparison].filter((n): n is string => Boolean(n))}
                  onChange={onPlotSeriesSelectionChange}
                  isDark={darkMode}
                />
              )}

              {currentTab === 'map' && (
                <>
                  <Disclosure
                    title="Layers"
                    meta={<span className="num text-s text-ink-3">{enabledLayerCount} on</span>}
                    open={layersOpen}
                    onToggle={() => setLayersOpen((v) => !v)}
                  >
                    {availableAdminLevels.length > 1 && (
                      <div className="mb-2 px-1">
                        <span className="label mb-1 block" id="heat-level-label">Shade by</span>
                        <div role="group" aria-labelledby="heat-level-label" className="flex gap-1">
                          {availableAdminLevels.map((level) => {
                            const pressed = renderLevel === level
                            return (
                              <ButtonBase
                                key={level}
                                onClick={() => onAdminLevelChange(level)}
                                aria-pressed={pressed}
                                className="min-h-7 flex-1 rounded px-1 text-s capitalize"
                                sx={segmentSx(pressed)}
                              >
                                {level === 'city' ? 'Local areas' : `${level}s`}
                              </ButtonBase>
                            )
                          })}
                        </div>
                        <p className="mt-1 text-s text-ink-3">A finer area shows its parent region’s value; it has no figure of its own.</p>
                      </div>
                    )}
                    <LayerRow swatch={<span className="h-3 w-4 rounded border border-rule-strong" style={{ background: REGION_SHADING_GRADIENT_CSS }} />} label="Region shading" hint="Colours regions by the selected year’s value" checked={showChoropleth} onChange={onToggleChoropleth} />
                    <div className="mb-1 px-2 pl-8">
                      <span className="label mb-1 block" id="ramp-label">Colour scheme</span>
                      <div role="radiogroup" aria-labelledby="ramp-label" onKeyDown={onRadioGroupKeyDown} className="flex gap-1">
                        {GRADIENT_PRESETS.map((preset) => {
                          const checked = gradientPresetId === preset.id
                          return (
                            <ButtonBase
                              key={preset.id}
                              role="radio"
                              aria-checked={checked}
                              onClick={() => setGradientPresetId(preset.id)}
                              className="min-h-7 flex-1 gap-1.5 rounded px-1.5 text-s"
                              sx={segmentSx(checked)}
                            >
                              <span aria-hidden className="h-2.5 w-6 rounded border border-rule-strong" style={{ background: `linear-gradient(90deg, ${swatchStops(preset).join(', ')})` }} />
                              {preset.label}
                            </ButtonBase>
                          )
                        })}
                      </div>
                    </div>
                    <LayerRow
                      swatch={<span className="h-2.5 w-2.5 rounded-full border border-rule-strong bg-ink-3" />}
                      label={markers.label}
                      hint={markers.disabled ? markers.hint : `${markers.hint}, one per ${levelNoun}`}
                      checked={showCentroids}
                      disabled={markers.disabled}
                      onChange={onToggleCentroids}
                    />
                    {/* Context layers live on the map, beside what they explain; this row opens them. */}
                    <button
                      type="button"
                      onClick={() => setLayersPanelOpen(!layersPanelOpen)}
                      aria-pressed={layersPanelOpen}
                      className="mt-1 flex w-full items-center justify-between gap-2 rounded border border-rule-strong bg-surface px-2 py-1.5 text-left hover:border-ink hover:bg-fill active:bg-rule"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span aria-hidden className="flex w-4 shrink-0 justify-center"><span className="h-[3px] w-4 rounded-full" style={{ background: refLayers.river }} /></span>
                        <span className="min-w-0">
                          <span className="block text-m font-semibold text-ink">Rivers, basins, plants, grid</span>
                          <span className="block text-s text-ink-3">{contextLayerCount ? `${contextLayerCount} on · ` : ''}{layersPanelOpen ? 'Panel open on the map' : 'Open the layers panel on the map'}</span>
                        </span>
                      </span>
                      <LayersIcon fontSize="small" aria-hidden />
                    </button>
                  </Disclosure>

                  {/* Framing only moves the island in the frame, so it waits behind a disclosure. */}
                  <Disclosure title="Map options" open={mapOptionsOpen} onToggle={() => setMapOptionsOpen((v) => !v)}>
                    <section aria-labelledby="framing-heading" className="px-1">
                      <h3 id="framing-heading" className="label mb-1.5">Map framing</h3>
                      <Box role="radiogroup" aria-labelledby="framing-heading" onKeyDown={onRadioGroupKeyDown} className="grid grid-cols-4 gap-1">
                        {(['auto', 'left', 'center', 'right'] as const).map((placement) => {
                          const checked = mapViewportPlacement === placement
                          return (
                            <ButtonBase
                              key={placement}
                              role="radio"
                              aria-checked={checked}
                              onClick={() => onMapViewportPlacementChange(placement)}
                              className="min-h-8 rounded px-1 text-s capitalize"
                              sx={segmentSx(checked)}
                            >
                              {placement}
                            </ButtonBase>
                          )
                        })}
                      </Box>
                      <p className="mt-1 text-s text-ink-3">Where the island sits in the map area; the data does not change.</p>
                    </section>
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
