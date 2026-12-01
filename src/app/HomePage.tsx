'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import dynamic from 'next/dynamic'
import {
  Box,
  CircularProgress,
  ThemeProvider,
  createTheme,
  CssBaseline,
  useMediaQuery,
} from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import AddIcon from '@mui/icons-material/Add'
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline'
import { motion, useReducedMotion } from 'framer-motion'
import { useShallow } from 'zustand/react/shallow'
import Sidebar from '@/components/ui/Sidebar'
import CommandSurface from '@/components/ui/CommandSurface'
import { useAppStore } from '@/store'
import ErrorBoundary from '@/components/ui/ErrorBoundary'
import RankingsChart from '@/components/tabs/RankingsChart'
import MapTimeToolbar, { type MapPlaybackSpeed } from '@/components/map/MapTimeToolbar'
import MapColorLegend, { PlantLegend } from '@/components/map/MapColorLegend'
import CebLivePanel from '@/components/map/CebLivePanel'
import MapLayersPanel from '@/components/map/MapLayersPanel'
import LayersIcon from '@mui/icons-material/Layers'
import FloatingPanel from '@/components/map/FloatingPanel'
import {
  buildPlaybackSchedule,
  FRAMES_PER_GAP,
  getMapPlaybackFrameIntervalMs,
  getPlaybackStartFrameIndex,
  playbackFrameLinearYear,
  type PlaybackFrame,
} from '@/lib/mapPlaybackSchedule'
import type { AppTab, DatasetManifestEntry, MapAdminLevel } from '@/types'
import { applyRegionShadingGradientCssVars, getGradientScheme, swatchStops } from '@/lib/uiThemePresets'
import { themeTokens } from '@/lib/themeTokens'
import { formatRank, formatValue, measureUnitLabel } from '@/lib/formatDataValue'
import type { MapViewportPlacement } from '@/lib/mapViewport'
import { useActiveDataset, useActiveMeasure, usePlotSeriesSelection, useRegionModel } from '@/hooks/useAnalysis'
import { useDisplayedValues } from '@/hooks/useDisplayedValues'
import { valueQuality } from '@/lib/qualityRegister'
import { classColors as classColorsFor } from '@/lib/mapPalette'
import { displayTitle, measureTitle, shownAsSuffix, shownSubtitle, SUSPECT_LEGEND_CAPTION, symbolRMax } from '@/lib/displayedValues'
import { readUrlState, useUrlSync } from '@/hooks/useUrlSync'
import { rankingScale } from '@/lib/rankingScale'
import { summarizeRanking } from '@/lib/viewSummary'
import { compatibleWithTab, matchesFilters } from '@/lib/datasetFilters'
import { datasetRecency } from '@/lib/datasetRecency'
import { useShiftActivation } from '@/lib/shiftActivation'
import { useActivateRegion } from '@/hooks/useActivateRegion'
import { sourceLine } from '@/lib/sourceLabels'
import SuspectMark from '@/components/ui/SuspectMark'

/** Set once the first-load map hint is dismissed (or a region is picked). */
const MAP_HINT_KEY = 'lanka-mapper:map-hint-dismissed'

const SriLankaMap = dynamic(() => import('@/components/map/SriLankaMap'), {
  ssr: false,
  loading: () => (
    <Box className="flex h-full w-full items-center justify-center bg-ground">
      <span role="status" className="text-m text-ink-2">Loading map…</span>
    </Box>
  ),
})

const TimeSeriesChart = dynamic(() => import('@/components/tabs/TimeSeriesChart'))
const DataTable = dynamic(() => import('@/components/tabs/DataTable'))
const SourcesContent = dynamic(() => import('@/components/tabs/SourcesContent'))

const SECONDARY_BUTTON = 'min-h-[32px] rounded border border-rule-strong bg-surface px-2.5 text-m font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule'


function nearestDataYear(sortedYears: number[], y: number): number {
  if (sortedYears.length === 0) return y
  let best = sortedYears[0]
  let bestD = Math.abs(best - y)
  for (const yy of sortedYears) {
    const d = Math.abs(yy - y)
    if (d < bestD) {
      best = yy
      bestD = d
    }
  }
  return best
}

/** Pick map / plots / table from dataset capabilities and current tab. */
function resolveTabForDataset(d: DatasetManifestEntry, current: AppTab): AppTab {
  if (current === 'table') return 'table'
  if (d.hasGeo && !d.hasTime) return 'map'
  if (d.hasTime && !d.hasGeo) return 'plots'
  if (d.hasGeo && d.hasTime) {
    if (current === 'map' || current === 'plots') return current
    return 'map'
  }
  return 'table'
}

export default function HomePage() {
  // Narrow shallow-compared selector: playback ticks ~12 times a second, so subscribe only to what renders.
  const {
    sidebarOpen,
    currentDataset,
    currentYear,
    data,
    loading,
    error,
    showChoropleth,
    showCentroids,
    mapAdminLevel,
    showRivers,
    showPlants,
    showGrid,
    showBasins,
    showCebLive,
    selectedDistrict,
    selectedProvince,
    comparisonRegions,
    selectedMetric,
    availableMetrics,
    currentDatasetLevel,
    currentDatasetSecondarySource,
    currentTab,
    tableData,
    seriesData,
    themeMode,
    datasetManifest,
    catalogLoading,
    catalogCounts,
    plotYearRange,
    gradientPresetId,
  } = useAppStore(
    useShallow((s) => ({
      sidebarOpen: s.sidebarOpen,
      currentDataset: s.currentDataset,
      currentYear: s.currentYear,
      data: s.data,
      loading: s.loading,
      error: s.error,
      showChoropleth: s.showChoropleth,
      showCentroids: s.showCentroids,
      mapAdminLevel: s.mapAdminLevel,
      showRivers: s.showRivers,
      showPlants: s.showPlants,
      showGrid: s.showGrid,
      showBasins: s.showBasins,
      showCebLive: s.showCebLive,
      selectedDistrict: s.selectedDistrict,
      selectedProvince: s.selectedProvince,
      comparisonRegions: s.comparisonRegions,
      selectedMetric: s.selectedMetric,
      availableMetrics: s.availableMetrics,
      currentDatasetLevel: s.currentDatasetLevel,
      currentDatasetSecondarySource: s.currentDatasetSecondarySource,
      currentTab: s.currentTab,
      tableData: s.tableData,
      seriesData: s.seriesData,
      themeMode: s.themeMode,
      datasetManifest: s.datasetManifest,
      catalogLoading: s.catalogLoading,
      catalogCounts: s.catalogCounts,
      plotYearRange: s.plotYearRange,
      gradientPresetId: s.gradientPresetId,
    })),
  )

  const initializeCatalog = useAppStore((s) => s.initializeCatalog)
  const hydrateFromUrl = useAppStore((s) => s.hydrateFromUrl)
  const setPlotYearRange = useAppStore((s) => s.setPlotYearRange)
  const setPlotSeriesSelection = useAppStore((s) => s.setPlotSeriesSelection)
  const plotLens = useAppStore((s) => s.plotLens)
  const setPlotLens = useAppStore((s) => s.setPlotLens)
  const setCurrentTab = useAppStore((s) => s.setCurrentTab)
  const setThemeMode = useAppStore((s) => s.setThemeMode)
  const toggleSidebar = useAppStore((s) => s.toggleSidebar)
  const loadDataset = useAppStore((s) => s.loadDataset)
  const setYear = useAppStore((s) => s.setYear)
  const applyMapYearFromSeries = useAppStore((s) => s.applyMapYearFromSeries)
  const applyMapInterpolatedFrame = useAppStore((s) => s.applyMapInterpolatedFrame)
  const selectRegion = useAppStore((s) => s.selectRegion)
  const toggleComparisonRegion = useAppStore((s) => s.toggleComparisonRegion)
  const clearComparisonRegions = useAppStore((s) => s.clearComparisonRegions)
  useShiftActivation()
  // Every view reports a region click here: Shift+click pins it for comparison, a plain click selects it.
  const activateRegion = useActivateRegion()
  const setShowChoropleth = useAppStore((s) => s.setShowChoropleth)
  const setShowCentroids = useAppStore((s) => s.setShowCentroids)
  const setMapAdminLevel = useAppStore((s) => s.setMapAdminLevel)
  const setShowCebLive = useAppStore((s) => s.setShowCebLive)
  const cebFloating = useAppStore((s) => s.cebFloating)
  const layersPanelOpen = useAppStore((s) => s.layersPanelOpen)
  const setLayersPanelOpen = useAppStore((s) => s.setLayersPanelOpen)
  const setSelectedMetric = useAppStore((s) => s.setSelectedMetric)
  const pendingLoad = useAppStore((s) => s.pendingLoad)
  const regionNotice = useAppStore((s) => s.regionNotice)
  const dismissRegionNotice = useAppStore((s) => s.dismissRegionNotice)

  const activeDataset = useActiveDataset()
  const measure = useActiveMeasure()
  // The Table tab stays on published values; every map view reads the displayed model.
  const regionModel = useRegionModel()
  const displayed = useDisplayedValues()
  // The table's year is the shared year (never a playback frame); its source view names metric columns.
  const activeDatasetId = activeDataset?.id
  const tableQualityAt = useCallback(
    (region: string, metric?: string) => valueQuality(activeDatasetId, metric ?? selectedMetric, region, currentYear),
    [activeDatasetId, selectedMetric, currentYear],
  )
  const mapModel = displayed.model
  // The Plots tab draws the displayed series (the rate when one is shown) and opens on its largest.
  const plotSeries = displayed.option ? displayed.series.values : seriesData
  const plotSeriesSelection = usePlotSeriesSelection(plotSeries)
  const mapMeasure = displayed.measure
  // Rankings bars keep one scale over all years of the displayed series, flagged values excluded as for the colour classes (D57, R8.3).
  const displayedSeries = displayed.series.values
  const displayedQuality = displayed.quality
  const displayedMidpoint = displayed.midpoint
  const mapDomain = mapModel?.domain
  const rankingsScale = useMemo(() => {
    const pooled: number[] = []
    for (const [region, byYear] of Object.entries(displayedSeries)) {
      for (const [y, v] of Object.entries(byYear)) {
        if (Number.isFinite(v) && displayedQuality(region, Number(y))?.action !== 'flag') pooled.push(v)
      }
    }
    return rankingScale(pooled, pooled.length > 0 ? [] : mapDomain ?? [], mapMeasure, displayedMidpoint)
  }, [displayedSeries, displayedQuality, displayedMidpoint, mapDomain, mapMeasure])
  const [mapZoom, setMapZoom] = useState(8)
  const symbolMaxRadius = symbolRMax(mapZoom)

  const [mounted, setMounted] = useState(false)
  const [urlReady, setUrlReady] = useState(false)
  const prefersReducedMotion = useReducedMotion() ?? false
  /** The Top Regions card can be closed; an on-map button restores it. */
  const [rankingsHidden, setRankingsHidden] = useState(false)
  const [mapViewportPlacement, setMapViewportPlacement] = useState<MapViewportPlacement>('auto')
  const [mapPlaybackActive, setMapPlaybackActive] = useState(false)
  /** Bumped when the map's readout opens the inspector, so focus moves into it. */
  const [inspectorOpenRequest, setInspectorOpenRequest] = useState(0)
  const [mapPlaybackSpeed, setMapPlaybackSpeed] = useState<MapPlaybackSpeed>(1)
  const [mapPlaybackLoop, setMapPlaybackLoop] = useState(false)
  const [playbackLinearYear, setPlaybackLinearYear] = useState<number | null>(null)
  const playbackScheduleRef = useRef<PlaybackFrame[]>([])
  const playbackStepIndexRef = useRef(0)
  const playbackLinearYearRef = useRef<number | null>(null)
  const mobileSidebarInitializedRef = useRef(false)
  const commandSurfaceRef = useRef<HTMLDivElement | null>(null)
  const [commandRailTop, setCommandRailTop] = useState(0)
  const setPlaybackLinearYearSync = useCallback((y: number | null) => {
    playbackLinearYearRef.current = y
    setPlaybackLinearYear(y)
  }, [])
  const isMobileLayout = useMediaQuery('(max-width: 767px)')
  const contextLayerCount = [showRivers, showBasins, showPlants, showGrid, showCebLive].filter(Boolean).length
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)')
  const isDarkMode = themeMode === 'dark' || (themeMode === 'system' && prefersDark)

  const selectedRegionName = selectedProvince ?? selectedDistrict

  // First-load map hint (D68, R10.6): dismissible, remembered, retired by the first selection.
  const [mapHintDismissed, setMapHintDismissed] = useState(true)
  const initialSelectionRef = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    try {
      setMapHintDismissed(window.localStorage.getItem(MAP_HINT_KEY) === '1')
    } catch {
      setMapHintDismissed(false)
    }
  }, [])
  const dismissMapHint = useCallback(() => {
    setMapHintDismissed(true)
    try {
      window.localStorage.setItem(MAP_HINT_KEY, '1')
    } catch {
      // storage blocked: the hint stays dismissed for this visit
    }
  }, [])
  useEffect(() => {
    // A region that arrives with the link is not the reader's first selection.
    if (!urlReady) return
    if (initialSelectionRef.current === undefined) {
      initialSelectionRef.current = selectedRegionName
      return
    }
    if (selectedRegionName && selectedRegionName !== initialSelectionRef.current && !mapHintDismissed) dismissMapHint()
  }, [selectedRegionName, mapHintDismissed, dismissMapHint, urlReady])

  // A dataset paints at its native level or any finer one (values inherit downward).
  const availableAdminLevels = useMemo<MapAdminLevel[]>(() => {
    if (currentDatasetLevel === 'province') return ['province', 'district', 'city']
    if (currentDatasetLevel === 'district') return ['district', 'city']
    return []
  }, [currentDatasetLevel])

  const renderLevel: MapAdminLevel = useMemo(() => {
    const natural: MapAdminLevel = currentDatasetLevel === 'province' ? 'province' : 'district'
    if (mapAdminLevel && availableAdminLevels.includes(mapAdminLevel)) return mapAdminLevel
    return natural
  }, [mapAdminLevel, availableAdminLevels, currentDatasetLevel])

  const years = useMemo(() => activeDataset?.years ?? [currentYear], [activeDataset?.years, currentYear])
  const sortedYears = useMemo(() => [...years].sort((a, b) => a - b), [years])
  const mapPlaybackFrameMs = useMemo(() => getMapPlaybackFrameIntervalMs(mapPlaybackSpeed), [mapPlaybackSpeed])

  const canMapPlayback = Boolean(
    activeDataset?.hasTime
    && sortedYears.length >= 2
    && data
    && data.length > 0
    && Object.keys(seriesData).length > 0,
  )

  const mapClassColors = useMemo(
    () => (displayed.classification ? classColorsFor(displayed.classification, getGradientScheme(gradientPresetId)) : []),
    [displayed.classification, gradientPresetId],
  )
  /** What the map shows: "Crime by District per 100,000 residents". */
  const shownTitle = activeDataset ? displayTitle(activeDataset.name, displayed.option) : null
  /** The metric on screen when the dataset has more than one; every title and summary names it. */
  const shownMetric = availableMetrics.length > 1 ? selectedMetric : null
  /** The measure for summaries and the rankings card: "NCD Prevalence by District: Diabetes". */
  const viewTitle = activeDataset ? measureTitle(activeDataset.name, displayed.option, shownMetric) : null
  // Text equivalent of the map (D89): measure, year, extremes, median, coverage.
  const mapSummary = useMemo(() => {
    if (!mapModel) return null
    const unit = measureUnitLabel(mapMeasure, 'table')
    const summaryTitle = viewTitle ? (!unit || viewTitle.includes(unit) ? viewTitle : `${viewTitle}, ${unit}`) : unit
    const noun = mapModel.level === 'province' ? 'provinces' : 'districts'
    return summarizeRanking({
      measure: summaryTitle,
      year: mapModel.year,
      values: mapModel.rows,
      expected: mapModel.expectedCount,
      noun,
      format: (v) => formatValue(v, mapMeasure, 'inline', { domain: mapModel.domain, withUnit: false }),
    })
  }, [mapModel, mapMeasure, viewTitle])
  // The rail line under the title: the metric, then how values are shown or their unit ("Diabetes · %").
  const subtitle = useMemo(() => {
    if (!activeDataset || currentTab === 'sources') return null
    const shownAs = currentTab === 'map' || ((currentTab === 'plots' || currentTab === 'table') && displayed.option) ? shownAsSuffix(displayed.option) : null
    const unit = shownAs ?? (measureUnitLabel(currentTab === 'table' ? measure : mapMeasure, 'table') || null)
    return shownSubtitle(shownMetric, unit)
  }, [currentTab, displayed.option, activeDataset, measure, mapMeasure, shownMetric])
  const tooltipYear = mapPlaybackActive && playbackLinearYear !== null ? Math.round(playbackLinearYear) : currentYear
  const selectedRow = selectedRegionName && mapModel ? mapModel.byName.get(selectedRegionName.toLowerCase()) ?? null : null
  // The profile lives in the inspector; the map shows a compact readout only when the inspector is out of view.
  const showSelectionChip = Boolean(selectedRegionName) && (!sidebarOpen || isMobileLayout)

  // Random-pick candidates: what this view can show, within the catalog filter.
  const datasetFilters = useAppStore((s) => s.datasetFilters)
  const randomCandidates = useMemo(() => {
    if (currentTab === 'sources') return []
    return datasetManifest.filter((d) => compatibleWithTab(currentTab, d) && matchesFilters(d, datasetFilters) && d.id !== currentDataset)
  }, [currentTab, datasetManifest, datasetFilters, currentDataset])
  const activeRecency = useMemo(() => (activeDataset ? datasetRecency(activeDataset) : null), [activeDataset])

  const stopPlayback = useCallback(() => {
    setMapPlaybackActive(false)
    setPlaybackLinearYearSync(null)
    playbackScheduleRef.current = []
    playbackStepIndexRef.current = 0
  }, [setPlaybackLinearYearSync])

  const handleRandomPick = useCallback(() => {
    if (randomCandidates.length === 0) return
    const pick = randomCandidates[Math.floor(Math.random() * randomCandidates.length)]
    if (pick.years.length === 0) return
    stopPlayback()
    void loadDataset(pick.id, pick.years[pick.years.length - 1])
  }, [randomCandidates, loadDataset, stopPlayback])

  const theme = useMemo(() => {
    const t = themeTokens(isDarkMode)
    return createTheme({
      palette: {
        mode: isDarkMode ? 'dark' : 'light',
        // Switches, sliders and checkboxes read as ink; focus is drawn in the focus colour below.
        primary: { main: t.ink, contrastText: t.ground },
        background: { default: t.ground, paper: t.surface },
        text: { primary: t.ink, secondary: t.ink2, disabled: t.ink3 },
        divider: t.rule,
        error: { main: t.warn },
        warning: { main: t.warn },
        action: { hover: t.fill, selected: t.fill, focus: t.fill },
      },
      shape: { borderRadius: 3 },
      typography: {
        fontFamily: 'var(--font-ui), ui-sans-serif, system-ui, sans-serif',
        fontSize: 14,
        h6: { fontFamily: 'var(--font-semi), var(--font-ui), sans-serif', fontWeight: 700, fontSize: '1rem', lineHeight: 1.375 },
        subtitle2: { fontFamily: 'var(--font-semi), var(--font-ui), sans-serif', fontWeight: 600, fontSize: '0.875rem' },
        body1: { fontSize: '0.875rem' },
        body2: { fontSize: '0.875rem' },
        caption: { fontSize: '0.75rem' },
        button: { fontWeight: 600, fontSize: '0.875rem', textTransform: 'none', letterSpacing: 0 },
      },
      components: {
        MuiButton: {
          defaultProps: { disableElevation: true },
          styleOverrides: { root: { textTransform: 'none', borderRadius: 3 } },
        },
        MuiIconButton: { styleOverrides: { root: { borderRadius: 3 } } },
        MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
        MuiOutlinedInput: {
          styleOverrides: {
            root: {
              '& .MuiOutlinedInput-notchedOutline': { borderColor: t.ruleStrong },
              '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: t.ink },
              '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: t.focus },
            },
          },
        },
        MuiInputLabel: { styleOverrides: { root: { '&.Mui-focused': { color: t.focus } } } },
        MuiSwitch: {
          styleOverrides: {
            switchBase: { '&.Mui-checked + .MuiSwitch-track': { opacity: 0.6 } },
            track: { backgroundColor: t.ruleStrong, opacity: 1 },
          },
        },
        MuiTooltip: {
          styleOverrides: {
            tooltip: { backgroundColor: t.ink, color: t.ground, fontSize: '0.75rem', borderRadius: 3 },
            arrow: { color: t.ink },
          },
        },
        MuiMenu: { styleOverrides: { paper: { border: `1px solid ${t.rule}`, boxShadow: t.shadow } } },
        MuiPopover: { styleOverrides: { paper: { border: `1px solid ${t.rule}`, boxShadow: t.shadow } } },
        MuiAutocomplete: { styleOverrides: { paper: { border: `1px solid ${t.rule}`, boxShadow: t.shadow } } },
      },
    })
  }, [isDarkMode])

  useEffect(() => {
    setMounted(true)
    // The URL wins over persisted state; seed it before the catalog loads so the first fetch is the linked dataset.
    hydrateFromUrl(readUrlState(window.location.search))
    void initializeCatalog().finally(() => setUrlReady(true))
  }, [hydrateFromUrl, initializeCatalog])

  useUrlSync(urlReady)

  useLayoutEffect(() => {
    if (!mounted) return
    const surface = commandSurfaceRef.current
    if (!surface) return
    const update = () => setCommandRailTop(Math.ceil(surface.getBoundingClientRect().bottom + 8))
    const observer = new ResizeObserver(update)
    observer.observe(surface)
    update()
    return () => observer.disconnect()
  }, [isMobileLayout, mounted])

  useEffect(() => {
    if (!mounted || !isMobileLayout || mobileSidebarInitializedRef.current) return
    mobileSidebarInitializedRef.current = true
    if (sidebarOpen) toggleSidebar()
  }, [isMobileLayout, mounted, sidebarOpen, toggleSidebar])

  useEffect(() => {
    document.documentElement.dataset.theme = isDarkMode ? 'dark' : 'light'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeTokens(isDarkMode).rail)
  }, [isDarkMode])

  useEffect(() => {
    // Low to high, matching the map: light to dark in both themes.
    applyRegionShadingGradientCssVars(swatchStops(getGradientScheme(gradientPresetId)))
  }, [gradientPresetId])

  const handleDatasetChange = useCallback((datasetId: string) => {
    stopPlayback()
    if (!datasetManifest.some((entry) => entry.id === datasetId)) return
    // The store picks the year: the dataset's latest, or the one the reader chose for it before.
    void loadDataset(datasetId, currentYear)
  }, [currentYear, datasetManifest, loadDataset, stopPlayback])

  // The browser tab names the dataset on screen; the plain product name until one has loaded.
  const activeDatasetName = activeDataset?.name ?? null
  useEffect(() => {
    document.title = activeDatasetName ? `${activeDatasetName} · Lanka Mapper` : 'Lanka Mapper'
  }, [activeDatasetName])

  const handleToolbarDatasetSelect = useCallback((dataset: DatasetManifestEntry) => {
    // Load first, then move tab: the tab's history entry then takes the dataset when it lands (one Back step).
    handleDatasetChange(dataset.id)
    setCurrentTab(resolveTabForDataset(dataset, currentTab))
  }, [currentTab, handleDatasetChange, setCurrentTab])

  const handleYearChange = useCallback((year: number) => {
    stopPlayback()
    setYear(year)
  }, [setYear, stopPlayback])

  const handleToggleMapPlayback = useCallback(() => {
    if (!canMapPlayback) return
    if (mapPlaybackActive) {
      const snap = playbackLinearYearRef.current
      setMapPlaybackActive(false)
      setPlaybackLinearYearSync(null)
      applyMapYearFromSeries(nearestDataYear(sortedYears, snap ?? currentYear))
      return
    }
    const schedule = buildPlaybackSchedule(sortedYears, FRAMES_PER_GAP)
    if (schedule.length === 0) return
    playbackScheduleRef.current = schedule
    const startIdx = getPlaybackStartFrameIndex(schedule, currentYear)
    playbackStepIndexRef.current = startIdx
    const frame = schedule[startIdx]
    applyMapInterpolatedFrame(frame.y0, frame.y1, frame.t)
    setPlaybackLinearYearSync(playbackFrameLinearYear(frame))
    setMapPlaybackActive(true)
  }, [canMapPlayback, mapPlaybackActive, sortedYears, currentYear, applyMapYearFromSeries, applyMapInterpolatedFrame, setPlaybackLinearYearSync])

  useEffect(() => {
    if (!mapPlaybackActive) return undefined
    const schedule = playbackScheduleRef.current
    if (!schedule.length) {
      setMapPlaybackActive(false)
      setPlaybackLinearYearSync(null)
      return undefined
    }
    const intervalMs = getMapPlaybackFrameIntervalMs(mapPlaybackSpeed)
    const id = window.setInterval(() => {
      const sched = playbackScheduleRef.current
      if (!sched.length) return
      let next = playbackStepIndexRef.current + 1
      if (next >= sched.length) {
        if (mapPlaybackLoop) {
          next = 0
          playbackStepIndexRef.current = 0
          const f0 = sched[0]
          applyMapInterpolatedFrame(f0.y0, f0.y1, f0.t)
          setPlaybackLinearYearSync(playbackFrameLinearYear(f0))
        } else {
          const lastShown = playbackLinearYearRef.current ?? currentYear
          setMapPlaybackActive(false)
          setPlaybackLinearYearSync(null)
          playbackScheduleRef.current = []
          playbackStepIndexRef.current = 0
          applyMapYearFromSeries(nearestDataYear(sortedYears, lastShown))
        }
        return
      }
      playbackStepIndexRef.current = next
      const frame = sched[next]
      applyMapInterpolatedFrame(frame.y0, frame.y1, frame.t)
      setPlaybackLinearYearSync(playbackFrameLinearYear(frame))
    }, intervalMs)
    return () => window.clearInterval(id)
  }, [mapPlaybackActive, applyMapInterpolatedFrame, applyMapYearFromSeries, mapPlaybackLoop, mapPlaybackSpeed, sortedYears, currentYear, setPlaybackLinearYearSync])

  useEffect(() => {
    if (currentTab === 'map') return
    const lastShown = playbackLinearYearRef.current
    stopPlayback()
    if (lastShown != null) applyMapYearFromSeries(nearestDataYear(sortedYears, lastShown))
  }, [currentTab, sortedYears, applyMapYearFromSeries, stopPlayback])

  const handleMetricChange = useCallback((metric: string) => {
    stopPlayback()
    setSelectedMetric(metric)
  }, [setSelectedMetric, stopPlayback])

  // Retry fetches what failed: the pending dataset when a switch failed, else the one on screen.
  const retryLoad = useCallback(() => {
    if (pendingLoad) void loadDataset(pendingLoad.dataset, currentYear, pendingLoad.metric ?? undefined, { forceRefresh: true })
    else if (currentDataset) void loadDataset(currentDataset, currentYear, selectedMetric ?? undefined, { forceRefresh: true })
    else void initializeCatalog(true)
  }, [pendingLoad, currentDataset, currentYear, selectedMetric, loadDataset, initializeCatalog])
  const pendingName = pendingLoad ? datasetManifest.find((d) => d.id === pendingLoad.dataset)?.name ?? null : null

  if (!mounted) {
    return (
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <Box className="flex h-screen w-screen items-center justify-center bg-ground">
          <span role="status" className="text-m text-ink-2">Loading…</span>
        </Box>
      </ThemeProvider>
    )
  }

  const mapHasRegions = Boolean(data && data.length > 0 && mapModel)
  /** A national dataset: the map tab offers Plots and Table, with no time card or map-only overlays. */
  const isNational = currentDatasetLevel === 'national'
  const showMapHint = currentTab === 'map' && mapHasRegions && !mapHintDismissed && !selectedRegionName
  const hintNoun = mapModel?.level === 'province' ? 'province' : 'district'

  const openProfile = () => {
    setInspectorOpenRequest((n) => n + 1)
    if (!sidebarOpen) toggleSidebar()
  }

  const selectedQuality = selectedRegionName ? displayed.qualityAt(selectedRegionName) : null
  const selectionReadout = selectedRegionName ? (
    <div
      data-map-overlay-role="selection"
      role="status"
      aria-live={mapPlaybackActive ? 'off' : 'polite'}
      className={`pointer-events-auto rounded border border-ink bg-surface shadow-float ${
        isMobileLayout ? 'flex items-center gap-2 py-1 pl-3 pr-1' : 'w-fit min-w-[12rem] max-w-full self-end px-3 py-2'
      }`}
    >
      {isMobileLayout ? (
        <>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className="truncate text-m font-semibold text-ink">{selectedRegionName}</span>
              {selectedRow && mapModel && (
                <span className="num shrink-0 text-s text-ink-2">{formatRank(selectedRow.rank, mapModel.count)}</span>
              )}
            </div>
            <div className="num text-m font-bold text-ink">
              {selectedRow ? formatValue(selectedRow.value, mapMeasure, 'tooltip', { domain: mapModel?.domain }) : `No data for ${tooltipYear}`}
              {!selectedRow && selectedQuality?.action === 'withhold' && <SuspectMark text={selectedQuality.text} action="withhold" />}
            </div>
          </div>
          <button
            type="button"
            onClick={openProfile}
            className="min-h-[36px] shrink-0 rounded border border-rule-strong bg-surface px-2.5 text-s font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule"
          >
            Profile
          </button>
          <button
            type="button"
            onClick={() => selectRegion(null)}
            aria-label={`Clear selection: ${selectedRegionName}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-fill hover:text-ink active:bg-rule"
          >
            <CloseIcon sx={{ fontSize: 16 }} />
          </button>
        </>
      ) : (
        <>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-m font-semibold text-ink">{selectedRegionName}</div>
              <div className="num mt-0.5 text-l font-bold text-ink">
                {selectedRow ? formatValue(selectedRow.value, mapMeasure, 'tooltip', { domain: mapModel?.domain }) : `No data for ${tooltipYear}`}
                {!selectedRow && selectedQuality?.action === 'withhold' && <SuspectMark text={selectedQuality.text} action="withhold" />}
              </div>
              {selectedRow && mapModel && (
                <div className="num text-s text-ink-2">{formatRank(selectedRow.rank, mapModel.count)} · {tooltipYear}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => selectRegion(null)}
              aria-label={`Clear selection: ${selectedRegionName}`}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-fill hover:text-ink active:bg-rule"
            >
              <CloseIcon sx={{ fontSize: 16 }} />
            </button>
          </div>
          <button
            type="button"
            onClick={openProfile}
            className="mt-1.5 min-h-[28px] text-s font-semibold text-link underline hover:text-ink"
          >
            Open profile
          </button>
        </>
      )}
    </div>
  ) : null

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <ErrorBoundary>
        <a href="#main-content" className="skip-link">Skip to main content</a>
        <Box
          className="app-shell relative flex h-[100dvh] w-screen flex-col overflow-hidden"
          style={{ '--command-rail-top': `${commandRailTop}px` } as CSSProperties}
        >
          <div ref={commandSurfaceRef}>
            <CommandSurface
              datasetName={activeDataset?.name ?? null}
              subtitle={subtitle}
              source={activeDataset ? sourceLine(activeDataset) : null}
              year={activeDataset ? tooltipYear : null}
              regionName={selectedRegionName}
              onClearRegion={() => selectRegion(null)}
              pins={comparisonRegions}
              onRemovePin={toggleComparisonRegion}
              onClearAll={() => {
                selectRegion(null)
                clearComparisonRegions()
              }}
              catalogCounts={catalogCounts}
              catalogLoading={catalogLoading}
              isDark={isDarkMode}
              onSetDark={(dark) => setThemeMode(dark ? 'dark' : 'light')}
              currentTab={currentTab}
              onTabChange={setCurrentTab}
              datasetManifest={datasetManifest}
              onSelectDataset={handleToolbarDatasetSelect}
              recency={activeRecency}
            />
          </div>
          <Box role="main" className="flex min-h-0 w-full flex-1 gap-2 p-2">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.3 }}
                id="main-content"
                className={`relative min-h-0 min-w-0 flex-1 overflow-hidden bg-ground ${currentTab === 'map' ? 'rounded border border-rule' : ''}`}
                aria-busy={loading}
                style={{
                  '--map-rail-clearance': isMobileLayout && !sidebarOpen ? '3.8rem' : '0px',
                  '--map-timeline-clearance': activeDataset && !isNational
                    ?`calc(${isMobileLayout ? (showSelectionChip ? '8.75rem' : '5.5rem') : '8.5rem'} + ${showMapHint ? '2.75rem' : '0rem'})`
                    : '0px',
                } as CSSProperties}
              >
                {currentTab === 'map' && (
                  <>
                    <SriLankaMap
                      datasetLevel={currentDatasetLevel}
                      renderLevel={renderLevel}
                      selectedDistrict={selectedDistrict}
                      selectedProvince={selectedProvince}
                      onRegionSelect={activateRegion}
                      showChoropleth={showChoropleth}
                      showCentroids={showCentroids}
                      showRivers={showRivers}
                      showPlants={showPlants}
                      showGrid={showGrid}
                      showBasins={showBasins}
                      isDarkMode={isDarkMode}
                      measure={mapMeasure}
                      rawMeasure={displayed.rawMeasure}
                      model={mapModel}
                      year={tooltipYear}
                      display={displayed.display}
                      option={displayed.option}
                      rowsByName={displayed.byName}
                      missingDenominator={displayed.missingDenominator}
                      qualityAt={displayed.qualityAt}
                      classification={displayed.classification}
                      classColors={mapClassColors}
                      rawMax={displayed.rawMax}
                      rMax={symbolMaxRadius}
                      onZoomChange={setMapZoom}
                      comparisonRegions={comparisonRegions}
                      sidebarOpen={sidebarOpen}
                      mapPlaybackActive={mapPlaybackActive}
                      viewportPlacement={mapViewportPlacement}
                      rankingsVisible={mapHasRegions && !rankingsHidden}
                      railVisible={isMobileLayout && !sidebarOpen}
                      selectionVisible={showSelectionChip}
                      describedBy={mapSummary ? 'map-summary' : undefined}
                    />
                    {mapSummary && <p id="map-summary" data-testid="view-summary" className="sr-only">{mapSummary}</p>}

                    {(isNational || (data && data.length === 0)) && !loading && (
                      <Box
                        data-testid="map-empty"
                        className="absolute left-1/2 top-1/2 z-[860] w-[min(22rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 rounded border border-rule bg-surface px-4 py-3 text-center shadow-float"
                      >
                        {/* A national series has nothing regional in any year, so the sentence names no year. */}
                        <p className="font-semi text-l font-bold text-ink">{isNational ? 'Nothing regional to map' : `No regional values for ${currentYear}`}</p>
                        <p className="mt-1 text-m text-ink-2">
                          {isNational
                            ? 'This dataset has one figure for the whole country. See it over time in Plots, or as numbers in Table.'
                            : 'Another year may have them. Plots and Table show every year.'}
                        </p>
                        <div className="mt-2.5 flex justify-center gap-2">
                          {(!isNational || activeDataset?.hasTime) && (
                            <button type="button" onClick={() => setCurrentTab('plots')} className={SECONDARY_BUTTON}>Open Plots</button>
                          )}
                          <button type="button" onClick={() => setCurrentTab('table')} className={SECONDARY_BUTTON}>Open Table</button>
                        </div>
                      </Box>
                    )}

                    {mapHasRegions && mapModel && !rankingsHidden && isMobileLayout && (
                      <div data-map-overlay-role="rankings" className="absolute left-3 top-3 w-[min(248px,calc(100%-5rem))]">
                        <RankingsChart
                          defaultCollapsed
                          model={mapModel}
                          measure={mapMeasure}
                          scale={rankingsScale}
                          multiYear={sortedYears.length > 1 && Object.keys(displayed.series.values).length > 0}
                          title={viewTitle}
                          selected={selectedRegionName}
                          onSelect={activateRegion}
                          qualityAt={displayed.qualityAt}
                          playbackActive={mapPlaybackActive}
                          animationDurationMs={mapPlaybackFrameMs}
                        />
                      </div>
                    )}

                    {mapHasRegions && mapModel && !rankingsHidden && !isMobileLayout && (
                      <FloatingPanel
                        label="Top Regions"
                        onClose={() => setRankingsHidden(true)}
                        overlayRole="rankings"
                        className="absolute left-3 top-3 w-[min(248px,calc(100%-5rem))] md:w-[min(270px,calc(100%-1rem))] xl:w-[300px]"
                      >
                        <RankingsChart
                          model={mapModel}
                          measure={mapMeasure}
                          scale={rankingsScale}
                          multiYear={sortedYears.length > 1 && Object.keys(displayed.series.values).length > 0}
                          title={viewTitle}
                          selected={selectedRegionName}
                          onSelect={activateRegion}
                          qualityAt={displayed.qualityAt}
                          playbackActive={mapPlaybackActive}
                          animationDurationMs={mapPlaybackFrameMs}
                        />
                      </FloatingPanel>
                    )}

                    {mapHasRegions && rankingsHidden && (
                      <button
                        type="button"
                        onClick={() => setRankingsHidden(false)}
                        data-map-overlay-role="rankings"
                        className="absolute left-3 top-3 flex min-h-[32px] items-center gap-1 rounded border border-rule-strong bg-surface pl-2.5 pr-2 font-semi text-m font-bold text-ink shadow-float hover:border-ink hover:bg-fill active:bg-rule"
                      >
                        Top Regions
                        <AddIcon aria-hidden sx={{ fontSize: 16 }} />
                      </button>
                    )}

                    {/* Phones: the compact legend docks bottom-left above the timeline, clear of the rankings card. */}
                    <div
                      className={isMobileLayout
                        ? 'pointer-events-none absolute bottom-[calc(var(--map-timeline-clearance)+0.75rem)] left-3 z-[var(--layer-map-overlay)] flex max-w-[calc(100%-5.5rem)] flex-col items-start gap-2'
                        : `pointer-events-none absolute right-[calc(var(--map-rail-clearance)+0.75rem)] top-3 z-[var(--layer-map-overlay)] flex max-w-[min(18rem,calc(100%-1.5rem))] flex-col items-end gap-2 ${layersPanelOpen ? 'bottom-[calc(var(--map-timeline-clearance)+6.25rem)]' : ''}`}
                    >
                      {mapHasRegions && mapModel && (showChoropleth || displayed.display === 'symbols') && (
                        <MapColorLegend
                          display={displayed.display}
                          measure={mapMeasure}
                          rawMeasure={displayed.rawMeasure}
                          classification={displayed.classification}
                          colors={mapClassColors}
                          counts={displayed.classCounts}
                          noDataCount={displayed.noDataCount}
                          level={mapModel.level}
                          domain={mapModel.domain}
                          metricLabel={availableMetrics.length > 1 ? selectedMetric : null}
                          denominatorCaption={displayed.denominatorCaption}
                          note={displayed.note}
                          suspectCaption={displayed.suspectCount > 0 ? SUSPECT_LEGEND_CAPTION : null}
                          rawMax={displayed.rawMax}
                          rMax={symbolMaxRadius}
                          showTotals={showCentroids && displayed.display === 'normalized-choropleth' && displayed.rawMeasure.additive}
                          isDark={isDarkMode}
                          compact={isMobileLayout}
                        />
                      )}
                      {showPlants && !layersPanelOpen && <PlantLegend />}
                      {/* Opened on demand under the legend, never over it; it scrolls in the space left and can be dragged aside. */}
                      {layersPanelOpen && !isNational && (
                        <FloatingPanel
                          label="Map layers"
                          onClose={() => setLayersPanelOpen(false)}
                          overlayRole="layers-panel"
                          className="pointer-events-auto flex min-h-0 w-[18rem] max-w-full flex-col"
                        >
                          <MapLayersPanel isDark={isDarkMode} />
                        </FloatingPanel>
                      )}
                      {showSelectionChip && !isMobileLayout && selectionReadout}
                    </div>

                    {/* The generation mix starts docked in the layers panel; popped out, it floats here. */}
                    {showCebLive && cebFloating && !isNational && (
                      <FloatingPanel
                        label="CEB generation mix"
                        onClose={() => setShowCebLive(false)}
                        overlayRole="live-panel"
                        className="absolute left-1/2 top-3 z-[var(--layer-map-overlay)] ml-[-136px]"
                      >
                        <CebLivePanel />
                      </FloatingPanel>
                    )}

                    {/* One layers control: while the inspector is collapsed its rail carries it, so the map button steps aside. */}
                    {sidebarOpen && !isNational && (
                      <button
                        type="button"
                        onClick={() => setLayersPanelOpen(!layersPanelOpen)}
                        aria-pressed={layersPanelOpen}
                        aria-label={contextLayerCount ? `Map layers, ${contextLayerCount} on` : 'Map layers'}
                        title="Rivers, basins, power plants, grid and generation mix"
                        data-map-overlay-role="layers-button"
                        className={`absolute bottom-[calc(var(--map-timeline-clearance)+3.5rem)] right-[calc(var(--map-rail-clearance)+0.75rem)] z-[var(--layer-map-control)] flex h-9 min-w-9 items-center justify-center gap-1 rounded border px-1.5 shadow-float ${
                          layersPanelOpen ? 'toggle-on' : 'border-rule-strong bg-surface text-ink hover:border-ink hover:bg-fill active:bg-rule'
                        }`}
                      >
                        <LayersIcon aria-hidden sx={{ fontSize: 18 }} />
                        {contextLayerCount > 0 && <span aria-hidden className="num text-s font-bold">{contextLayerCount}</span>}
                      </button>
                    )}


                    {activeDataset && !isNational && (
                      <Box
                        data-map-overlay-role="timeline"
                        className={`absolute bottom-3 flex flex-col gap-2 md:bottom-6 xl:bottom-4 ${
                          isMobileLayout
                            ? sidebarOpen
                              ? 'left-3 right-3'
                              : 'left-3 right-[calc(4.5rem+env(safe-area-inset-right))]'
                            : sidebarOpen
                              ? 'left-4 right-auto w-[min(46rem,calc(100%-5.5rem))]'
                              : 'left-1/2 w-[min(46rem,calc(100%-2rem))] -translate-x-1/2'
                        }`}
                      >
                        {/* On phones the readout docks in the measured bottom band, so the fitted island is never under it. */}
                        {showSelectionChip && isMobileLayout && selectionReadout}
                        {showMapHint && (
                          <div
                            data-testid="map-hint"
                            role="note"
                            // Floats above the time card without changing its measured size, so the map framing never shifts for it.
                            className="pointer-events-auto absolute bottom-full left-0 mb-2 flex max-w-full items-center gap-2 rounded border border-rule bg-surface py-1 pl-3 pr-1 text-s text-ink-2 shadow-float"
                          >
                            <span>
                              {isMobileLayout
                                ? `Tap a ${hintNoun} for details.`
                                : `Click a ${hintNoun} to select it. Shift+click more to compare them.`}
                            </span>
                            <button
                              type="button"
                              onClick={dismissMapHint}
                              aria-label="Dismiss hint"
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-fill hover:text-ink active:bg-rule"
                            >
                              <CloseIcon sx={{ fontSize: 16 }} />
                            </button>
                          </div>
                        )}
                        <MapTimeToolbar
                          compact={isMobileLayout}
                          currentYear={currentYear}
                          playbackLinearYear={playbackLinearYear}
                          years={years}
                          loading={loading}
                          canPlayback={canMapPlayback}
                          playbackActive={mapPlaybackActive}
                          onTogglePlayback={handleToggleMapPlayback}
                          playbackSpeed={mapPlaybackSpeed}
                          onPlaybackSpeedChange={setMapPlaybackSpeed}
                          loopEnabled={mapPlaybackLoop}
                          onLoopChange={setMapPlaybackLoop}
                          onYearChange={handleYearChange}
                        />
                      </Box>
                    )}
                  </>
                )}

                {currentTab !== 'map' && (
                  // The collapsed mobile rail floats over the canvas' top-right corner.
                  <div className="h-full" style={{ paddingRight: 'var(--map-rail-clearance)' }}>
                {currentTab === 'plots' && (
                  <TimeSeriesChart
                    years={years}
                    seriesData={plotSeries}
                    dataset={activeDataset}
                    measure={displayed.option ? mapMeasure : measure}
                    title={displayed.option && shownTitle ? shownTitle : null}
                    metric={availableMetrics.length > 1 ? selectedMetric : null}
                    secondarySource={currentDatasetSecondarySource}
                    yearRange={plotYearRange ?? [sortedYears[0] ?? currentYear, sortedYears[sortedYears.length - 1] ?? currentYear]}
                    selectedSeries={plotSeriesSelection}
                    currentYear={currentYear}
                    selectedRegion={selectedRegionName}
                    comparisonRegions={comparisonRegions}
                    onSelectRegion={activateRegion}
                    onYearChange={handleYearChange}
                    onOpenTab={setCurrentTab}
                    isDark={isDarkMode}
                    qualityAt={displayed.quality}
                    lens={plotLens}
                    onLensChange={setPlotLens}
                  />
                )}

                {currentTab === 'table' && (
                  <DataTable
                    tableData={tableData}
                    model={regionModel}
                    measure={measure}
                    dataset={activeDataset}
                    year={currentYear}
                    years={sortedYears}
                    valueSeries={seriesData}
                    selectedRegion={selectedRegionName}
                    comparisonRegions={comparisonRegions}
                    onSelectRegion={activateRegion}
                    onTogglePin={toggleComparisonRegion}
                    onYearChange={handleYearChange}
                    onOpenTab={setCurrentTab}
                    loading={loading}
                    qualityAt={tableQualityAt}
                    rate={displayed.option && mapModel && displayed.display === 'normalized-choropleth'
                      ? { model: mapModel, measure: mapMeasure, label: displayed.option.label, denominator: displayed.denominatorCaption, series: displayed.series.values }
                      : null}
                  />
                )}

                {currentTab === 'sources' && (
                  <SourcesContent
                    datasetManifest={datasetManifest}
                    activeDataset={activeDataset}
                    measure={measure}
                    onSelectDataset={handleToolbarDatasetSelect}
                    onOpenTab={setCurrentTab}
                  />
                )}
                  </div>
                )}

                {/* Said once, where the eye is, after a dataset change moved or cleared the selection or pins. */}
                {regionNotice && !loading && (
                  <div
                    data-testid="region-notice"
                    role="status"
                    className="absolute left-1/2 top-3 z-[var(--layer-toast)] flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded border border-rule bg-surface py-1 pl-3 pr-1 text-s text-ink-2 shadow-float"
                  >
                    <span className="min-w-0">{regionNotice}</span>
                    <button
                      type="button"
                      onClick={dismissRegionNotice}
                      aria-label="Dismiss note"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-fill hover:text-ink active:bg-rule"
                    >
                      <CloseIcon aria-hidden sx={{ fontSize: 16 }} />
                    </button>
                  </div>
                )}

                {/* One loading indicator, never a veil: the previous view stays whole and legible until the new one replaces it. */}
                {loading && (
                  <div
                    data-testid="dataset-loading-overlay"
                    role="status"
                    className={`pointer-events-none absolute left-1/2 z-[var(--layer-toast)] flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded border border-rule bg-surface px-3 py-2 shadow-float ${
                      data ? 'top-3' : 'top-1/2 -translate-y-1/2'
                    }`}
                  >
                    {prefersReducedMotion
                      ? <span aria-hidden className="h-4 w-4 shrink-0 rounded-full border-2 border-ink" />
                      : <CircularProgress aria-hidden size={16} thickness={5} sx={{ color: 'var(--ink)', flexShrink: 0 }} />}
                    <span className="truncate text-m font-semibold text-ink">
                      Loading {pendingName ?? activeDataset?.name ?? 'dataset'}…
                    </span>
                  </div>
                )}
              </motion.div>

            <Sidebar
              open={sidebarOpen}
              onClose={toggleSidebar}
              loading={loading || catalogLoading}
              currentTab={currentTab}
              onOpenTab={setCurrentTab}
              showChoropleth={showChoropleth}
              showCentroids={showCentroids}
              renderLevel={renderLevel}
              availableAdminLevels={availableAdminLevels}
              onAdminLevelChange={setMapAdminLevel}
              showRivers={showRivers}
              showPlants={showPlants}
              showGrid={showGrid}
              showBasins={showBasins}
              showCebLive={showCebLive}
              onRandomPick={handleRandomPick}
              randomDisabled={randomCandidates.length === 0}
              onPlotYearRangeChange={setPlotYearRange}
              onPlotSeriesSelectionChange={setPlotSeriesSelection}
              onDatasetChange={handleDatasetChange}
              onMetricChange={handleMetricChange}
              onToggleChoropleth={setShowChoropleth}
              onToggleCentroids={setShowCentroids}
              darkMode={isDarkMode}
              mapPlaybackActive={mapPlaybackActive}
              mapPlaybackFrameMs={mapPlaybackFrameMs}
              mapViewportPlacement={mapViewportPlacement}
              onMapViewportPlacementChange={setMapViewportPlacement}
              openRequestId={inspectorOpenRequest}
            />
          </Box>

          {error && (
            <div role="alert" className="fixed bottom-20 left-1/2 z-[1300] flex w-[min(32rem,calc(100%-1.5rem))] -translate-x-1/2 items-start gap-3 rounded border border-warn bg-warn-fill px-3 py-3 shadow-float">
              <ErrorOutlineIcon aria-hidden className="mt-0.5 shrink-0 text-warn" sx={{ fontSize: 18 }} />
              <div className="min-w-0 flex-1 text-m">
                <p className="font-semibold text-ink">Couldn’t load {pendingName ?? activeDataset?.name ?? 'the dataset catalog'}.</p>
                <p className="mt-0.5 text-ink-2">
                  The source did not respond ({error}).{pendingName && activeDataset ? ` ${activeDataset.name} stays on screen.` : data && data.length > 0 ? ' The figures on screen are the last good copy.' : ' Retry, or pick another dataset.'}
                </p>
              </div>
              <button type="button" onClick={retryLoad} className={`${SECONDARY_BUTTON} shrink-0`}>
                Retry
              </button>
            </div>
          )}
        </Box>
      </ErrorBoundary>
    </ThemeProvider>
  )
}
