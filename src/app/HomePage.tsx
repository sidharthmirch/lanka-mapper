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
import { displayTitle, shownAsSuffix, SUSPECT_LEGEND_CAPTION, symbolRMax } from '@/lib/displayedValues'
import { readUrlState, useUrlSync } from '@/hooks/useUrlSync'
import { rankingScale } from '@/lib/rankingScale'
import { summarizeRanking } from '@/lib/viewSummary'
import { compatibleWithTab, matchesFilters } from '@/lib/datasetFilters'
import { datasetRecency } from '@/lib/datasetRecency'
import { activationHadShift, useShiftActivation } from '@/lib/shiftActivation'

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

const CATALOG_POLL_INTERVAL = 20 * 60 * 1000
const ACTIVE_DATASET_POLL_INTERVAL = 6 * 60 * 1000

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
  // Narrowed, shallow-compared selector: playback emits ~12 value ticks per
  // second, so HomePage subscribes only to the state it renders.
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
    showTooltips,
    selectedMetric,
    availableMetrics,
    currentDatasetLevel,
    currentDatasetSource,
    currentDatasetSecondarySource,
    currentTab,
    tableData,
    seriesData,
    themeMode,
    datasetManifest,
    catalogLoading,
    lastCatalogSync,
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
      showTooltips: s.showTooltips,
      selectedMetric: s.selectedMetric,
      availableMetrics: s.availableMetrics,
      currentDatasetLevel: s.currentDatasetLevel,
      currentDatasetSource: s.currentDatasetSource,
      currentDatasetSecondarySource: s.currentDatasetSecondarySource,
      currentTab: s.currentTab,
      tableData: s.tableData,
      seriesData: s.seriesData,
      themeMode: s.themeMode,
      datasetManifest: s.datasetManifest,
      catalogLoading: s.catalogLoading,
      lastCatalogSync: s.lastCatalogSync,
      catalogCounts: s.catalogCounts,
      plotYearRange: s.plotYearRange,
      gradientPresetId: s.gradientPresetId,
    })),
  )

  // Actions are stable references on the store.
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
  useShiftActivation()
  // Every view reports a region click here: Shift+click pins it for comparison, a plain click selects it.
  const activateRegion = useCallback((name: string) => {
    if (activationHadShift()) toggleComparisonRegion(name)
    else selectRegion(name)
  }, [selectRegion, toggleComparisonRegion])
  const setShowChoropleth = useAppStore((s) => s.setShowChoropleth)
  const setShowCentroids = useAppStore((s) => s.setShowCentroids)
  const setMapAdminLevel = useAppStore((s) => s.setMapAdminLevel)
  const setShowCebLive = useAppStore((s) => s.setShowCebLive)
  const cebFloating = useAppStore((s) => s.cebFloating)
  const layersPanelOpen = useAppStore((s) => s.layersPanelOpen)
  const setLayersPanelOpen = useAppStore((s) => s.setLayersPanelOpen)
  const setSelectedMetric = useAppStore((s) => s.setSelectedMetric)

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
  // Rankings bars keep one scale over every year of the displayed series
  // (flagged values left out, as for the colour classes): D57, R8.3.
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

  // One quiet first-load hint for the map (D68, R10.6): dismissible, remembered,
  // and retired by the first selection the reader makes.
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
    if (initialSelectionRef.current === undefined) {
      initialSelectionRef.current = selectedRegionName
      return
    }
    if (selectedRegionName && selectedRegionName !== initialSelectionRef.current && !mapHintDismissed) dismissMapHint()
  }, [selectedRegionName, mapHintDismissed, dismissMapHint])

  // A dataset can be painted at its native granularity or any finer one
  // (values inherit downward).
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
  // Text equivalent of the map (D89): measure, year, extremes, median, coverage.
  const mapSummary = useMemo(() => {
    if (!mapModel) return null
    const unit = measureUnitLabel(mapMeasure, 'table')
    const measureTitle = shownTitle ? (!unit || shownTitle.includes(unit) ? shownTitle : `${shownTitle}, ${unit}`) : unit
    const noun = mapModel.level === 'province' ? 'provinces' : 'districts'
    return summarizeRanking({
      measure: measureTitle,
      year: mapModel.year,
      values: mapModel.rows,
      expected: mapModel.expectedCount,
      noun,
      format: (v) => formatValue(v, mapMeasure, 'inline', { domain: mapModel.domain, withUnit: false }),
    })
  }, [mapModel, mapMeasure, shownTitle])
  const subtitle = useMemo(() => {
    const shownAs = currentTab === 'map' || ((currentTab === 'plots' || currentTab === 'table') && displayed.option) ? shownAsSuffix(displayed.option) : null
    if (shownAs) return shownAs
    if (!activeDataset || currentTab === 'sources') return null
    const unit = measureUnitLabel(currentTab === 'table' ? measure : mapMeasure, 'table')
    return unit === '%' ? 'Percent' : unit || null
  }, [currentTab, displayed.option, activeDataset, measure, mapMeasure])
  const tooltipYear = mapPlaybackActive && playbackLinearYear !== null ? Math.round(playbackLinearYear) : currentYear
  const selectedRow = selectedRegionName && mapModel ? mapModel.byName.get(selectedRegionName.toLowerCase()) ?? null : null
  // The profile lives in the inspector; on the map a compact readout appears
  // only when the inspector is out of view.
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
    // The URL wins over persisted state: seed it before the catalog loads so
    // the first dataset fetched is the linked one.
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

  useEffect(() => {
    const interval = setInterval(() => {
      void initializeCatalog(true)
    }, CATALOG_POLL_INTERVAL)
    return () => clearInterval(interval)
  }, [initializeCatalog])

  useEffect(() => {
    if (!currentDataset || mapPlaybackActive) return undefined
    const interval = setInterval(() => {
      // Background revalidation keeps the current render until the payload lands.
      void loadDataset(currentDataset, currentYear, selectedMetric ?? undefined, { forceRefresh: true, silent: true })
    }, ACTIVE_DATASET_POLL_INTERVAL)
    return () => clearInterval(interval)
  }, [currentDataset, currentYear, selectedMetric, loadDataset, mapPlaybackActive])

  const handleDatasetChange = useCallback((datasetId: string) => {
    stopPlayback()
    const dataset = datasetManifest.find((entry) => entry.id === datasetId)
    if (!dataset) return
    const supportedYear = dataset.years.includes(currentYear) ? currentYear : dataset.years[dataset.years.length - 1]
    void loadDataset(datasetId, supportedYear)
  }, [currentYear, datasetManifest, loadDataset, stopPlayback])

  const handleToolbarDatasetSelect = useCallback((dataset: DatasetManifestEntry) => {
    setCurrentTab(resolveTabForDataset(dataset, currentTab))
    handleDatasetChange(dataset.id)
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

  const retryLoad = useCallback(() => {
    if (currentDataset) void loadDataset(currentDataset, currentYear, selectedMetric ?? undefined, { forceRefresh: true })
    else void initializeCatalog(true)
  }, [currentDataset, currentYear, selectedMetric, loadDataset, initializeCatalog])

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
  const showMapHint = currentTab === 'map' && mapHasRegions && !mapHintDismissed && !selectedRegionName
  const hintNoun = mapModel?.level === 'province' ? 'province' : 'district'

  const openProfile = () => {
    setInspectorOpenRequest((n) => n + 1)
    if (!sidebarOpen) toggleSidebar()
  }

  const selectionReadout = selectedRegionName ? (
    <div
      data-map-overlay-role="selection"
      role="status"
      aria-live="polite"
      className={`pointer-events-auto rounded border border-ink bg-surface shadow-float ${
        isMobileLayout ? 'flex items-center gap-2 py-1 pl-3 pr-1' : 'w-full min-w-[12rem] px-3 py-2'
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
              {selectedRow ? formatValue(selectedRow.value, mapMeasure, 'tooltip', { domain: mapModel?.domain }) : `No data for ${currentYear}`}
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
                {selectedRow ? formatValue(selectedRow.value, mapMeasure, 'tooltip', { domain: mapModel?.domain }) : `No data for ${currentYear}`}
              </div>
              {selectedRow && mapModel && (
                <div className="num text-s text-ink-2">{formatRank(selectedRow.rank, mapModel.count)} · {currentYear}</div>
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
              source={currentDatasetSource}
              year={activeDataset ? currentYear : null}
              regionName={selectedRegionName}
              onClearRegion={() => selectRegion(null)}
              catalogCounts={catalogCounts}
              lastSync={lastCatalogSync}
              catalogLoading={catalogLoading}
              onSync={() => void initializeCatalog(true)}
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
                  '--map-timeline-clearance': activeDataset
                    ? `calc(${isMobileLayout ? (showSelectionChip ? '8.75rem' : '5.5rem') : '8.5rem'} + ${showMapHint ? '2.75rem' : '0rem'})`
                    : '0px',
                } as CSSProperties}
              >
                {currentTab === 'map' && (
                  <>
                    <SriLankaMap
                      data={displayed.rows}
                      datasetLevel={currentDatasetLevel}
                      renderLevel={renderLevel}
                      selectedDistrict={selectedDistrict}
                      selectedProvince={selectedProvince}
                      onDistrictSelect={activateRegion}
                      onProvinceSelect={activateRegion}
                      showTooltips={showTooltips}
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

                    {data && data.length === 0 && !loading && (
                      <Box className="absolute left-1/2 top-1/2 z-[860] w-[min(22rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 rounded border border-rule bg-surface px-4 py-3 text-center shadow-float">
                        <p className="font-semi text-l font-bold text-ink">Nothing to map for {currentYear}</p>
                        <p className="mt-1 text-m text-ink-2">
                          {activeDataset?.level === 'national'
                            ? 'This series is national, with no regional breakdown.'
                            : 'This dataset has no regional values for this year.'}
                        </p>
                        <div className="mt-2.5 flex justify-center gap-2">
                          <button type="button" onClick={() => setCurrentTab('plots')} className={SECONDARY_BUTTON}>Open Plots</button>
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
                          title={shownTitle}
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
                          title={shownTitle}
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
                      {layersPanelOpen && (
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
                    {showCebLive && cebFloating && (
                      <FloatingPanel
                        label="CEB generation mix"
                        onClose={() => setShowCebLive(false)}
                        overlayRole="live-panel"
                        className="absolute left-1/2 top-3 z-[var(--layer-map-overlay)] ml-[-136px]"
                      >
                        <CebLivePanel />
                      </FloatingPanel>
                    )}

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
                      <LayersIcon sx={{ fontSize: 18 }} />
                      {contextLayerCount > 0 && <span className="num text-s font-bold">{contextLayerCount}</span>}
                    </button>


                    {activeDataset && (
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
                        {/* On phones the readout docks above the timeline, inside the measured
                            bottom band, so the fitted island is never under it. */}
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
                                : `Hover a ${hintNoun} for its value. Click to select it in every tab; Shift+click to pin more for side-by-side comparison.`}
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

                {loading && (
                  <div
                    data-testid="dataset-loading-overlay"
                    role="status"
                    className="absolute inset-0 z-[var(--layer-toast)] flex items-center justify-center bg-ground/50"
                  >
                    <div className="flex max-w-[calc(100%-2rem)] items-center gap-3 rounded border border-rule bg-surface px-4 py-3 shadow-float">
                      {prefersReducedMotion
                        ? <span aria-hidden className="h-5 w-5 shrink-0 rounded-full border-2 border-ink" />
                        : <CircularProgress size={20} thickness={5} sx={{ color: 'var(--ink)', flexShrink: 0 }} />}
                      <span className="truncate text-m font-semibold text-ink">
                        Loading {activeDataset?.name ?? 'dataset'}…
                      </span>
                    </div>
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
                <p className="font-semibold text-ink">Couldn’t load {activeDataset?.name ?? 'the dataset catalog'}.</p>
                <p className="mt-0.5 text-ink-2">
                  The source did not respond ({error}).{data && data.length > 0 ? ' The figures on screen are the last good copy.' : ' Retry, or pick another dataset.'}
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
