'use client'

import { create } from 'zustand'
import type { PlotLensId } from '@/lib/plotLens'
import { persist, devtools } from 'zustand/middleware'
import type { AppTab, DatasetSource, MapAdminLevel, MapData, MeasureOverrides, TabularData, ThemeMode, DatasetManifestEntry } from '@/types'
import {
  fetchDataset,
  fetchDatasetCatalog,
  fetchDatasetSeries,
  fetchDistrictData,
  fetchProvinceData,
  getCatalogMeta,
  getDefaultMetricForYear,
  getMetricsForYear,
  inferDatasetLevel,
  normalizeDistrict,
  normalizeProvince,
  onSourceDecimalsLearned,
} from '@/services/dataService'
import { widenSourceDecimals } from '@/lib/measure'
import { DEFAULT_GRADIENT_ID, isGradientPresetId } from '@/lib/uiThemePresets'
import { buildMapDataAtYear, buildMapDataInterpolated } from '@/lib/mapInterpolation'
import { defaultPlotSeries as defaultPlotSeriesFor } from '@/lib/seriesOrder'
import { canonicalProvinceName, isProvinceName, provinceOfDistrict } from '@/lib/regionNames'
import { resolveDistrict } from '@/lib/regions'
import type { ValueMode } from '@/lib/displayedValues'
import type { SourceView } from '@/lib/sourceInventory'
import { NO_FILTERS, type DatasetFilters } from '@/lib/datasetFilters'
import { ALL_REFERENCE_PARTS, PLANT_CATEGORIES, type ReferencePart } from '@/lib/mapLayerPalette'

interface LoadDatasetOptions {
  forceRefresh?: boolean
  /** Background revalidations (catalog polls) must not blank the visible map/table/series in flight; state clears only when the dataset identity changes. */
  silent?: boolean
  /** The load applies a URL (a link or Back/Forward): its year and tab are kept as written. */
  fromUrl?: boolean
}

/** Deep-linkable analysis state (`?dataset=&metric=&year=&region=&pins=&tab=`). */
export interface UrlAnalysisState {
  dataset?: string
  metric?: string
  year?: number
  region?: string
  /** Regions pinned for comparison; omitted means none. */
  pins?: string[]
  tab?: AppTab
  /** "Show as" choice; omitted means 'auto'. */
  norm?: ValueMode
  /** Plots lens; omitted means automatic. */
  lens?: PlotLensId
  /** Year change is measured from; omitted means each region's previous observation. */
  base?: number
  /** Sources tab: the open source and section (URL-only, never persisted). */
  source?: SourceView | null
}

/** The playback frame on the map, when playback is between two data years. */
interface MapFrame {
  y0: number
  y1: number
  t: number
}

interface AppState {
  /** The shared selection: district or province, matching the dataset's level. Every view reads it; `selectRegion` is the one writer. */
  selectedDistrict: string | null
  selectedProvince: string | null
  /** Extra regions pinned for comparison in Plots and on the map. */
  comparisonRegions: string[]

  datasetManifest: DatasetManifestEntry[]
  /** Precision learned from loaded tables, per dataset (read through `resolveMeasure`, src/lib/formatDataValue.ts). Cleared when a newly built catalog arrives: its entries start from their own measures. */
  measureOverrides: MeasureOverrides
  catalogLoading: boolean
  lastCatalogSync: number | null
  catalogCounts: {
    total: number
    ldflk: number
    nuuuwan: number
    local: number
  }

  currentDataset: string | null
  currentYear: number
  data: MapData[] | null
  selectedMetric: string | null
  currentDatasetLevel: 'district' | 'province' | 'national' | null
  currentDatasetSource: DatasetSource | null
  currentDatasetSecondarySource: string | null
  availableMetrics: string[]
  tableData: TabularData | null
  seriesData: Record<string, Record<number, number>>
  /** Inclusive year range for the Plots tab (map tab uses currentYear). */
  plotYearRange: [number, number] | null
  plotSeriesSelection: string[]
  /** True until the reader picks series; the Plots tab then derives its default from the displayed values (rates when a rate is shown) via usePlotSeriesSelection, not this raw-value list. */
  plotSeriesAuto: boolean
  /** Chart form on the Plots tab; null = the lens the data defaults to (src/lib/plotLens.ts). */
  plotLens: PlotLensId | null
  /** Year change is measured from in every view; null = each region's previous observation. */
  changeBase: number | null
  /** Sources tab: the source whose detail is open; null = the source list. URL-only, not persisted. */
  sourceView: SourceView | null
  loading: boolean
  /** The dataset and metric being fetched while the previous view stays on screen; null when nothing is pending. Kept after a failed load so Retry knows what to fetch. */
  pendingLoad: { dataset: string; metric: string | null } | null
  error: string | null
  /** Year the reader chose per dataset (scrubber, year list, plots): a dataset opens on it, else on its latest year. Session only. */
  chosenYears: Record<string, number>
  /** One-line note after a dataset change moved or cleared the selection or pins ("Kegalle is not in this dataset; comparison cleared."). */
  regionNotice: string | null
  dismissRegionNotice: () => void

  sidebarOpen: boolean
  showChoropleth: boolean
  showCentroids: boolean
  /** Choropleth boundary granularity. `null` follows the dataset's native level; a value overrides it (a province dataset drilled to cities). Reset to `null` when the dataset changes. */
  mapAdminLevel: MapAdminLevel | null
  /** Optional map data layers (off by default). */
  showRivers: boolean
  showPlants: boolean
  showGrid: boolean
  /** River-basin watershed overlay (HydroBASINS). */
  showBasins: boolean
  /** Live CEB generation-mix panel. */
  showCebLive: boolean
  /** The generation mix floats over the map; otherwise it is docked in the layers panel. */
  cebFloating: boolean
  /** Grid was switched on by turning plants on and not touched since: plants off takes it off too. */
  gridFollowsPlants: boolean
  /** Plant categories drawn (PLANT_CATEGORIES ids). */
  plantCategories: string[]
  /** Names on major rivers and on basins. */
  showRiverLabels: boolean
  showBasinLabels: boolean
  /** Parts of the rivers, basins and grid layers that are drawn (REFERENCE_PARTS ids). */
  referenceParts: ReferencePart[]
  /** The map's floating layers panel. */
  layersPanelOpen: boolean
  /** Catalog filter shared by search, the picker, related datasets and the random pick. */
  datasetFilters: DatasetFilters
  /** Inspector widened to show the selection and pinned regions side by side. */
  inspectorCompare: boolean
  currentTab: AppTab
  themeMode: ThemeMode
  /** Choropleth / region shading color ramp. */
  gradientPresetId: string
  /** What the map shows: 'auto' follows the map decision, 'total' draws symbols, an option id picks that rate. Reset to 'auto' when dataset or metric changes; URL `norm`. */
  valueMode: ValueMode
  /** Interpolated playback frame; null when the map shows a data year. */
  mapFrame: MapFrame | null
  /** Select a region by name from any view; routes to district/province by dataset level. */
  selectRegion: (name: string | null) => void
  toggleComparisonRegion: (name: string) => void
  /** Replace the pins (a link or Back/Forward); names are written canonically, at most six. */
  setComparisonRegions: (names: readonly string[]) => void
  clearComparisonRegions: () => void
  /** Move the shared year. Uses preloaded series when possible, never resets plot choices. */
  setYear: (year: number) => void
  /** Seed state from the URL before the catalog loads (dataset/year/metric/tab/region). */
  hydrateFromUrl: (state: UrlAnalysisState) => void
  initializeCatalog: (forceRefresh?: boolean) => Promise<void>
  loadDataset: (datasetId: string, year: number, metric?: string, options?: LoadDatasetOptions) => Promise<void>
  setSelectedMetric: (metric: string) => void
  setShowChoropleth: (show: boolean) => void
  setShowCentroids: (show: boolean) => void
  setMapAdminLevel: (level: MapAdminLevel | null) => void
  setShowRivers: (show: boolean) => void
  setShowPlants: (show: boolean) => void
  setShowGrid: (show: boolean) => void
  setShowBasins: (show: boolean) => void
  setShowCebLive: (show: boolean) => void
  setCebFloating: (floating: boolean) => void
  setPlantCategories: (ids: string[]) => void
  setShowRiverLabels: (show: boolean) => void
  setShowBasinLabels: (show: boolean) => void
  toggleReferencePart: (part: ReferencePart) => void
  setLayersPanelOpen: (open: boolean) => void
  setDatasetFilters: (patch: Partial<DatasetFilters>) => void
  clearDatasetFilters: () => void
  setInspectorCompare: (on: boolean) => void
  setCurrentTab: (tab: AppTab) => void
  setPlotYearRange: (range: [number, number]) => void
  setPlotSeriesSelection: (names: string[]) => void
  setPlotLens: (lens: PlotLensId | null) => void
  setChangeBase: (base: number | null) => void
  setSourceView: (view: SourceView | null) => void
  setThemeMode: (mode: ThemeMode) => void
  setGradientPresetId: (id: string) => void
  setValueMode: (mode: ValueMode) => void
  toggleSidebar: () => void
  /** Updates map data + year from preloaded time series (no network). False when the series cannot serve that year. */
  applyMapYearFromSeries: (year: number) => boolean
  /** Linearly interpolates values between two data years for smooth playback. */
  applyMapInterpolatedFrame: (y0: number, y1: number, t: number) => void
}


let _loadRequestId = 0

/** De-dupe in-flight loadDataset calls with the same (datasetId, year, metric, forceRefresh). Tab, metric and poll wiring can fire one fetch several times in a render burst; `_loadRequestId` only stops stale *writes*, not duplicate round-trips. */
const _inFlightLoads = new Map<string, Promise<void>>()
let _latestLoadKey: string | null = null

function buildLoadDedupKey(datasetId: string, year: number, metric: string | undefined, forceRefresh: boolean): string {
  return `${datasetId}::${year}::${metric ?? ''}::${forceRefresh ? '1' : '0'}`
}

function pickDefaultDataset(manifest: DatasetManifestEntry[]): DatasetManifestEntry | null {
  if (manifest.length === 0) return null

  const mapFriendly = manifest.find((dataset) => dataset.level !== 'national')
  return mapFriendly ?? manifest[0]
}

/** Series key matching a region name, case-insensitively (series keys keep source casing). */
function findSeriesKey(seriesData: Record<string, Record<number, number>>, name: string | null): string | null {
  if (!name) return null
  const lowered = name.toLowerCase()
  return Object.keys(seriesData).find((key) => key.toLowerCase() === lowered) ?? null
}

/** A region name as the store keeps it: the canonical province, else the canonical district spelling. */
function canonicalRegion(name: string): string {
  return canonicalProvinceName(name) ?? normalizeDistrict(name)
}

/** Canonical, deduplicated (case-insensitively), at most the last six. */
function canonicalPins(names: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of names) {
    const name = raw.trim() ? canonicalRegion(raw.trim()) : ''
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    out.push(name)
  }
  return out.slice(-6)
}

function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

export interface RegionFit {
  selectedDistrict: string | null
  selectedProvince: string | null
  comparisonRegions: string[]
  /** What moved or was cleared, in one line; null when nothing changed. */
  notice: string | null
}

/**
 * Fit the selection and pins to a dataset's level. Province data: a district
 * moves up to its province (pins deduplicated, never the selected region).
 * District data: a province has no meaning and is dropped. National data:
 * everything is dropped. Unknown level (nothing loaded): unchanged.
 */
export function fitRegionsToLevel(
  selection: { selectedDistrict: string | null; selectedProvince: string | null },
  pins: readonly string[],
  level: 'district' | 'province' | 'national' | null,
): RegionFit {
  if (level === null) return { ...selection, comparisonRegions: [...pins], notice: null }
  const moved: string[] = []
  const dropped: { name: string; pinned: boolean }[] = []
  const fit = (name: string, pinned: boolean): string | null => {
    const province = canonicalProvinceName(name)
    if (level === 'province') {
      if (province) return province
      const up = provinceOfDistrict(name)
      if (up) {
        moved.push(`${name} → ${up}`)
        return up
      }
    } else if (level === 'district' && !province) {
      // A name that is no district (a mistyped link) is dropped, not kept as a selection nothing matches.
      const district = resolveDistrict(name)
      if (district) return district
    }
    dropped.push({ name, pinned })
    return null
  }
  const selected = selection.selectedProvince ?? selection.selectedDistrict
  const nextSelected = selected ? fit(selected, false) : null
  const seen = new Set(nextSelected ? [nextSelected.toLowerCase()] : [])
  const comparisonRegions: string[] = []
  for (const pin of pins) {
    const next = fit(pin, true)
    if (!next || seen.has(next.toLowerCase())) continue
    seen.add(next.toLowerCase())
    comparisonRegions.push(next)
  }
  const notes: string[] = []
  if (moved.length > 0) notes.push(`This dataset is by province: ${moved.join(', ')}.`)
  if (dropped.length > 0) {
    const selectionGone = dropped.some((d) => !d.pinned)
    const pinsGone = dropped.some((d) => d.pinned)
    // "Comparison cleared" only when no pin is left; otherwise say the rest were kept.
    const pinsLeft = comparisonRegions.length > 0
    const what = selectionGone && pinsGone ? (pinsLeft ? 'selection cleared, the other pins kept' : 'selection and comparison cleared')
      : selectionGone ? 'selection cleared'
        : pinsLeft ? 'removed from the comparison' : 'comparison cleared'
    notes.push(level === 'national'
      ? `This dataset has one figure for the whole country; ${what}.`
      : `${listNames(dropped.map((d) => d.name))} ${dropped.length > 1 ? 'are' : 'is'} not in this dataset; ${what}.`)
  }
  const isProvince = level === 'province'
  return {
    selectedDistrict: isProvince ? null : nextSelected,
    selectedProvince: isProvince ? nextSelected : null,
    comparisonRegions,
    notice: notes.length > 0 ? notes.join(' ') : null,
  }
}

function withRegionInPlot(selection: string[], seriesKey: string | null): string[] {
  if (!seriesKey || selection.includes(seriesKey)) return selection
  return [...selection, seriesKey]
}

export const useAppStore = create<AppState>()(
  devtools(
    persist(
      (set, get) => ({
        selectedDistrict: null,
        selectedProvince: null,
        comparisonRegions: [],

        datasetManifest: [],
        measureOverrides: {},
        catalogLoading: false,
        lastCatalogSync: null,
        catalogCounts: {
          total: 0,
          ldflk: 0,
          nuuuwan: 0,
          local: 0,
        },

        currentDataset: null,
        currentYear: new Date().getFullYear(),
        data: null,
        selectedMetric: null,
        currentDatasetLevel: null,
        currentDatasetSource: null,
        currentDatasetSecondarySource: null,
        availableMetrics: [],
        tableData: null,
        seriesData: {},
        plotYearRange: null,
        plotSeriesSelection: [],
        plotSeriesAuto: true,
        plotLens: null,
        changeBase: null,
        sourceView: null,
        loading: false,
        pendingLoad: null,
        error: null,
        chosenYears: {},
        regionNotice: null,
        dismissRegionNotice: () => set({ regionNotice: null }),

        sidebarOpen: true,
        showChoropleth: true,
        showCentroids: false,
        mapAdminLevel: null,
        showRivers: false,
        showPlants: false,
        showGrid: false,
        showBasins: false,
        showCebLive: false,
        cebFloating: false,
        gridFollowsPlants: false,
        plantCategories: PLANT_CATEGORIES.map((c) => c.id),
        showRiverLabels: true,
        showBasinLabels: true,
        referenceParts: ALL_REFERENCE_PARTS,
        layersPanelOpen: false,
        datasetFilters: NO_FILTERS,
        inspectorCompare: false,
        currentTab: 'map',
        themeMode: 'light',
        gradientPresetId: DEFAULT_GRADIENT_ID,
        valueMode: 'auto',
        mapFrame: null,

        selectRegion: (name) => {
          if (!name) {
            set({ selectedDistrict: null, selectedProvince: null })
            return
          }
          const { currentDatasetLevel, seriesData, plotSeriesSelection } = get()
          const province = canonicalProvinceName(name)
          // Canonical spelling, so "Monaragala" from a link finds "Moneragala".
          const district = normalizeDistrict(name)
          const next = currentDatasetLevel === 'province' || (province && currentDatasetLevel !== 'district')
            ? { selectedProvince: province ?? provinceOfDistrict(district) ?? name, selectedDistrict: null }
            : { selectedDistrict: district, selectedProvince: null }
          const key = findSeriesKey(seriesData, next.selectedProvince ?? next.selectedDistrict)
          set({ ...next, plotSeriesSelection: withRegionInPlot(plotSeriesSelection, key) })
        },

        toggleComparisonRegion: (name) => {
          const { comparisonRegions, seriesData, plotSeriesSelection } = get()
          const lowered = name.toLowerCase()
          if (comparisonRegions.some((r) => r.toLowerCase() === lowered)) {
            set({ comparisonRegions: comparisonRegions.filter((r) => r.toLowerCase() !== lowered) })
            return
          }
          set({
            comparisonRegions: [...comparisonRegions, name].slice(-6),
            plotSeriesSelection: withRegionInPlot(plotSeriesSelection, findSeriesKey(seriesData, name)),
          })
        },

        setComparisonRegions: (names) => {
          const { seriesData, plotSeriesSelection } = get()
          const comparisonRegions = canonicalPins(names)
          set({
            comparisonRegions,
            plotSeriesSelection: comparisonRegions.reduce((acc, name) => withRegionInPlot(acc, findSeriesKey(seriesData, name)), plotSeriesSelection),
          })
        },

        clearComparisonRegions: () => set({ comparisonRegions: [] }),

        setYear: (year) => {
          const state = get()
          const dataset = state.datasetManifest.find((d) => d.id === state.currentDataset)
          if (!dataset) return
          // The reader chose this year for this dataset: it opens on it again later.
          set({ chosenYears: { ...state.chosenYears, [dataset.id]: year } })
          if (state.applyMapYearFromSeries(year)) {
            // The map moved instantly from the preloaded series; the table
            // catches up for the same year without blanking anything.
            void fetchDataset(year, dataset.path)
              .then((tableData) => {
                if (get().currentDataset === dataset.id && get().currentYear === year) set({ tableData })
              })
              .catch(() => undefined)
            return
          }
          void state.loadDataset(dataset.id, year, state.selectedMetric ?? undefined, { silent: true })
        },

        hydrateFromUrl: (url) => {
          const next: Partial<AppState> = {}
          if (url.dataset) next.currentDataset = url.dataset
          if (url.year !== undefined) next.currentYear = url.year
          if (url.metric) next.selectedMetric = url.metric
          else if (url.dataset) next.selectedMetric = null
          // A link names its tab only when it is not the map.
          if (url.tab) next.currentTab = url.tab
          else if (url.dataset) next.currentTab = 'map'
          // The link's "Show as" choice, or the recommendation.
          if (url.dataset || url.norm) next.valueMode = url.norm ?? 'auto'
          if (url.dataset || url.lens) next.plotLens = url.lens ?? null
          if (url.dataset || url.base) next.changeBase = url.base ?? null
          if (url.source !== undefined) next.sourceView = url.source
          if (url.region !== undefined) {
            const province = url.region ? canonicalProvinceName(url.region) : null
            next.selectedProvince = province
            next.selectedDistrict = province ? null : url.region ? normalizeDistrict(url.region) : null
          }
          if (url.pins) next.comparisonRegions = canonicalPins(url.pins)
          else if (url.dataset) next.comparisonRegions = []
          set(next)
        },

        initializeCatalog: async (forceRefresh = false) => {
          set({ catalogLoading: true, error: null })

          try {
            const manifest = await fetchDatasetCatalog({ forceRefresh })
            const meta = getCatalogMeta()
            const activeDatasetId = get().currentDataset
            const resolvedActiveDataset = activeDatasetId
              ? manifest.find((dataset) => dataset.id === activeDatasetId)
              : null
            const fallbackDataset = pickDefaultDataset(manifest)
            const datasetToLoad = resolvedActiveDataset ?? fallbackDataset

            set({
              datasetManifest: manifest,
              measureOverrides: manifest === get().datasetManifest ? get().measureOverrides : {},
              catalogLoading: false,
              lastCatalogSync: meta.lastSyncedAt,
              catalogCounts: meta.counts,
            })

            if (!datasetToLoad) {
              return
            }

            const nextYear = datasetToLoad.years.includes(get().currentYear)
              ? get().currentYear
              : datasetToLoad.years[datasetToLoad.years.length - 1]

            await get().loadDataset(datasetToLoad.id, nextYear, get().selectedMetric ?? undefined, { forceRefresh })
          } catch (err) {
            set({
              catalogLoading: false,
              error: err instanceof Error ? err.message : 'Failed to load live dataset catalog',
            })
          }
        },

        loadDataset: async (datasetId, year, metric, options = {}) => {
          const dataset = get().datasetManifest.find((entry) => entry.id === datasetId)
          if (!dataset) {
            set({ error: 'Dataset not found', loading: false })
            return
          }

          const startState = get()
          const sameDataset = startState.currentDataset === datasetId
          // A new dataset opens on its latest year, unless the year comes from a URL or the reader
          // chose a year for this dataset before; a year the dataset does not have never sticks.
          const latestYear = dataset.years.length > 0 ? Math.max(...dataset.years) : year
          const chosenYear = startState.chosenYears[datasetId]
          const wantedYear = sameDataset || options.fromUrl ? year : chosenYear ?? latestYear
          const supportedYear = dataset.years.includes(wantedYear) ? wantedYear : latestYear

          const availableMetrics = getMetricsForYear(datasetId, supportedYear)
          const requestedMetric = metric ?? (sameDataset ? startState.selectedMetric : null) ?? getDefaultMetricForYear(datasetId, supportedYear)
          const selectedMetric = availableMetrics.includes(requestedMetric)
            ? requestedMetric
            : getDefaultMetricForYear(datasetId, supportedYear)

          // A new dataset resets granularity and "Show as"; a new metric resets "Show as"; year changes keep both.
          // Written in the same update as the dataset, so the URL never records the old dataset with the reset mode.
          const metricChanged = sameDataset && startState.selectedMetric !== null && startState.selectedMetric !== selectedMetric
          const resetForNewDataset = !sameDataset
            ? { mapAdminLevel: null, valueMode: 'auto' as const }
            : metricChanged ? { valueMode: 'auto' as const } : {}

          const forceRefresh = Boolean(options.forceRefresh)
          const dedupKey = buildLoadDedupKey(datasetId, supportedYear, selectedMetric, forceRefresh)
          const existing = _inFlightLoads.get(dedupKey)
          // Reuse a load only while it is still the newest one: after A, B, A the first A is stale and must run again.
          if (existing && _latestLoadKey === dedupKey) {
            return existing
          }
          _latestLoadKey = dedupKey

          // Silent refresh (same dataset, data on screen): keep the old payload rendered, no spinner.
          const currentState = get()
          // Same dataset + metric (year move or poll): keep map, plot choices and selection.
          const isSameSeries = currentState.currentDataset === datasetId
            && currentState.selectedMetric === selectedMetric
          const keepExistingRender = Boolean(options.silent)
            && isSameSeries
            && currentState.data !== null

          const requestId = ++_loadRequestId

          if (keepExistingRender) {
            set({
              ...resetForNewDataset,
              error: null,
              currentDataset: datasetId,
              currentYear: supportedYear,
              selectedMetric,
              currentDatasetSource: dataset.source,
              currentDatasetSecondarySource: dataset.secondarySource ?? null,
              availableMetrics,
            })
          } else {
            // The previous view stays on screen, whole and legible, until the new one is ready;
            // `pendingLoad` names what is coming for the one loading indicator.
            set({
              loading: true,
              error: null,
              pendingLoad: { dataset: datasetId, metric: selectedMetric },
              ...(sameDataset ? {} : { regionNotice: null }),
            })
          }

          const run = async () => {
          try {
            const levelHint = dataset.level
            let resolvedLevel: 'district' | 'province' | 'national' = levelHint
            let data: MapData[] = []

            const districtData = (levelHint === 'district' || levelHint === 'national')
              ? await fetchDistrictData(supportedYear, dataset.path, selectedMetric, options)
              : []

            if (districtData.length > 0) {
              resolvedLevel = 'district'
              data = districtData.map((district) => ({
                name: district.name,
                district: district.district,
                value: district.value,
                originalValue: district.originalValue,
              }))
            }

            if (data.length === 0 && (levelHint === 'province' || levelHint === 'national')) {
              const provinceData = await fetchProvinceData(supportedYear, dataset.path, selectedMetric, options)
              if (provinceData.length > 0) {
                resolvedLevel = 'province'
                // One row per province; a label that is not one of the nine has no polygon.
                data = provinceData
                  .filter((province) => isProvinceName(province.name))
                  .map((province) => ({ name: province.name, value: province.value, originalValue: province.originalValue }))
              }
            }

            if (data.length === 0 && levelHint === 'national') {
              resolvedLevel = await inferDatasetLevel(supportedYear, dataset.path, options)
            }

            const tableData = await fetchDataset(supportedYear, dataset.path, options)

            const shouldLoadSeries = dataset.hasTime
            const rawSeries = shouldLoadSeries
              ? await fetchDatasetSeries(datasetId, selectedMetric, options)
              : []
            // Series keys must match the map's region names so playback, plot highlight and the profile's previous observation join up (local tables use police divisions or misspell).
            const canonicalName = dataset.level === 'district'
              ? normalizeDistrict
              : dataset.level === 'province'
                ? normalizeProvince
                : (name: string) => name
            const seriesData = rawSeries.reduce<Record<string, Record<number, number>>>((acc, point) => {
              const name = canonicalName(point.name)
              if (!(name in acc)) acc[name] = point.values
              return acc
            }, {})

            if (requestId !== _loadRequestId) return

            const sortedDatasetYears = [...dataset.years].sort((a, b) => a - b)
            const defaultPlotRange: [number, number] = [
              sortedDatasetYears[0] ?? supportedYear,
              sortedDatasetYears[sortedDatasetYears.length - 1] ?? supportedYear,
            ]

            // A raw-value fallback: while plotSeriesAuto holds, the Plots tab
            // re-derives the default from the displayed values (usePlotSeriesSelection).
            const defaultPlotSeries = defaultPlotSeriesFor(seriesData)

            const latest = get()
            // Same dataset (a metric change, a poll): the reader's plot choices stay.
            const keepPlotChoices = latest.currentDataset === datasetId && latest.plotSeriesSelection.length > 0
            // The selection and pins follow the level; whatever moved or was cleared is said once.
            const fitted = fitRegionsToLevel(
              { selectedDistrict: latest.selectedDistrict, selectedProvince: latest.selectedProvince },
              latest.comparisonRegions,
              resolvedLevel,
            )
            const { notice, ...regions } = fitted
            const basePlotSeries = (keepPlotChoices ? latest.plotSeriesSelection : defaultPlotSeries)
              .filter((name) => name in seriesData)
            const plotSeriesSelection = [regions.selectedProvince ?? regions.selectedDistrict, ...regions.comparisonRegions]
              .reduce((acc, name) => withRegionInPlot(acc, findSeriesKey(seriesData, name)), basePlotSeries)

            // The reader moved the year while this load ran (a background poll): keep their year, drawn from the fresh series.
            const movedYear = isSameSeries && latest.currentYear !== supportedYear ? buildMapDataAtYear(seriesData, latest.currentYear, resolvedLevel) : []
            const yearMoved = movedYear.length > 0

            // A national dataset chosen on the Map tab opens on Plots (Table when it has one year):
            // there is nothing regional to map. A URL keeps the tab it names.
            const nationalOffMap = resolvedLevel === 'national' && latest.currentDataset !== datasetId && !options.fromUrl && latest.currentTab === 'map'
              ? { currentTab: (dataset.hasTime ? 'plots' : 'table') as AppTab }
              : {}

            set({
              ...resetForNewDataset,
              currentDataset: datasetId,
              currentYear: yearMoved ? latest.currentYear : supportedYear,
              selectedMetric,
              currentDatasetSource: dataset.source,
              currentDatasetSecondarySource: dataset.secondarySource ?? null,
              availableMetrics,
              data: yearMoved ? movedYear : data,
              loading: false,
              pendingLoad: null,
              mapFrame: null,
              tableData: yearMoved ? latest.tableData : tableData,
              seriesData,
              plotYearRange: keepPlotChoices && latest.plotYearRange ? latest.plotYearRange : defaultPlotRange,
              plotSeriesSelection,
              plotSeriesAuto: keepPlotChoices ? latest.plotSeriesAuto : true,
              // A chosen lens belongs to the dataset it was chosen for (a link's lens is
              // hydrated before the first load, so the same dataset keeps it).
              plotLens: currentState.currentDataset === datasetId ? latest.plotLens : null,
              currentDatasetLevel: resolvedLevel,
              ...regions,
              ...(notice ? { regionNotice: notice } : {}),
              ...nationalOffMap,
            })
          } catch (err) {
            if (requestId !== _loadRequestId) return
            // The last good view stays on screen either way; only the error is surfaced (pendingLoad names what failed, for Retry).
            set({
              error: err instanceof Error ? err.message : 'Failed to load dataset',
              loading: false,
            })
          }
          }

          const promise = run().finally(() => {
            if (_inFlightLoads.get(dedupKey) === promise) {
              _inFlightLoads.delete(dedupKey)
            }
          })
          _inFlightLoads.set(dedupKey, promise)
          return promise
        },

        setSelectedMetric: (metric) => {
          const { currentDataset, currentYear } = get()
          // The metric (and the "Show as" reset) lands with its values, so the title never names a metric whose numbers are not on screen yet.
          if (currentDataset) void get().loadDataset(currentDataset, currentYear, metric)
          else set({ selectedMetric: metric })
        },

        setShowChoropleth: (show) => set({ showChoropleth: show }),
        setShowCentroids: (show) => set({ showCentroids: show }),
        setMapAdminLevel: (level) => set({ mapAdminLevel: level }),
        setShowRivers: (show) => set({ showRivers: show }),
        // Plants are read against the grid carrying their power, so plants on turns the grid on; the grid switch stays independent.
        setShowPlants: (show) => set((state) => {
          if (show) return state.showGrid ? { showPlants: true } : { showPlants: true, showGrid: true, gridFollowsPlants: true }
          return state.gridFollowsPlants ? { showPlants: false, showGrid: false, gridFollowsPlants: false } : { showPlants: false }
        }),
        setShowGrid: (show) => set({ showGrid: show, gridFollowsPlants: false }),
        setShowBasins: (show) => set({ showBasins: show }),
        setShowCebLive: (show) => set(show ? { showCebLive: true } : { showCebLive: false, cebFloating: false }),
        setCebFloating: (floating) => set({ cebFloating: floating }),
        setPlantCategories: (ids) => set({ plantCategories: ids }),
        setShowRiverLabels: (show) => set({ showRiverLabels: show }),
        setShowBasinLabels: (show) => set({ showBasinLabels: show }),
        toggleReferencePart: (part) => set((st) => ({
          referenceParts: st.referenceParts.includes(part) ? st.referenceParts.filter((p) => p !== part) : [...st.referenceParts, part],
        })),
        setLayersPanelOpen: (open) => set({ layersPanelOpen: open }),
        setDatasetFilters: (patch) => set((state) => ({ datasetFilters: { ...state.datasetFilters, ...patch } })),
        clearDatasetFilters: () => set({ datasetFilters: NO_FILTERS }),
        setInspectorCompare: (on) => set({ inspectorCompare: on }),
        setCurrentTab: (tab) => {
          set({ currentTab: tab })
          const { currentDataset, currentYear, selectedMetric, datasetManifest, loading } = get()
          // Plots need the series; only a time series has one, and only when it is not already on its way.
          const hasTime = datasetManifest.find((d) => d.id === currentDataset)?.hasTime
          if (tab === 'plots' && currentDataset && hasTime && !loading && Object.keys(get().seriesData).length === 0) {
            void get().loadDataset(currentDataset, currentYear, selectedMetric ?? undefined, { silent: true })
          }
        },
        setPlotYearRange: (range) => set({ plotYearRange: range }),
        setPlotSeriesSelection: (names) => set({ plotSeriesSelection: names, plotSeriesAuto: false }),
        setPlotLens: (lens) => set({ plotLens: lens }),
        setChangeBase: (base) => set({ changeBase: base }),
        setSourceView: (view) => set({ sourceView: view }),
        setThemeMode: (mode) => set({ themeMode: mode }),
        setValueMode: (mode) => set({ valueMode: mode }),
        setGradientPresetId: (id) => set({ gradientPresetId: id }),
        toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),

        applyMapYearFromSeries: (year: number) => {
          const dataset = get().datasetManifest.find((d) => d.id === get().currentDataset)
          const seriesData = get().seriesData
          const level = get().currentDatasetLevel

          if (!dataset?.hasTime || Object.keys(seriesData).length === 0 || !level || level === 'national') {
            return false
          }

          const data = buildMapDataAtYear(seriesData, year, level)
          if (data.length === 0) return false

          // Classes are fixed over all years (useDisplayedValues), so a year move only swaps values.
          set({ currentYear: year, data, mapFrame: null })
          return true
        },

        applyMapInterpolatedFrame: (y0, y1, t) => {
          const dataset = get().datasetManifest.find((d) => d.id === get().currentDataset)
          const seriesData = get().seriesData
          const level = get().currentDatasetLevel

          if (!dataset?.hasTime || Object.keys(seriesData).length === 0 || !level || level === 'national') {
            return
          }

          // Every figure on screen is a published one: between two data years the map shows the nearer year,
          // never a value in between labelled with a year it does not belong to. Only the scrubber moves evenly.
          const snapped = t < 0.5 ? 0 : 1
          const shown = get().mapFrame
          if (shown && shown.y0 === y0 && shown.y1 === y1 && shown.t === snapped) return
          const data = buildMapDataInterpolated(seriesData, y0, y1, snapped, level)
          if (data.length === 0) return

          set({ data, mapFrame: { y0, y1, t: snapped } })
        },
      }),
      {
        name: 'sri-lanka-visualizer',
        version: 12,
        migrate: (persistedState: unknown, version: number) => {
          const state = persistedState as Record<string, unknown>
          if (version === 0) {
            // Migrate timeseries → plots
            if (state.currentTab === 'timeseries') {
              state.currentTab = 'plots'
            }
          }
          if (version < 2) {
            state.plotYearRange = null
            state.plotSeriesSelection = []
          }
          if (version < 3) {
            // Field removed: plotYScaleMode never shipped
            delete state.plotYScaleMode
          }
          if (version < 7) {
            // visualizationMode removed (heatmap never wired)
            delete state.visualizationMode
          }
          if (version < 8) {
            if (state.themeMode == null || state.themeMode === 'system') {
              state.themeMode = 'dark'
            }
          }
          if (version < 9) {
            // Global number preferences retired: precision resolves per dataset.
            delete state.numberUseGrouping
            delete state.numberMaxSigFigs
          }
          if (version < 10) {
            // Auto / Linear / Quantile retired: classes are chosen per dataset (classify.ts).
            delete state.colorScaleMode
            delete state.colorScale
          }
          if (version < 11) {
            // Accent pickers retired; ramps renamed. A stored theme choice is kept.
            delete state.accentPresetId
            delete state.accentTone
            if (!isGradientPresetId(state.gradientPresetId)) state.gradientPresetId = DEFAULT_GRADIENT_ID
          }
          if (version < 12) {
            // Catalog filters and layer preferences start from their defaults.
            state.datasetFilters = NO_FILTERS
            state.plantCategories = PLANT_CATEGORIES.map((c) => c.id)
          }
          return state as unknown as AppState
        },
        partialize: (state) => ({
          sidebarOpen: state.sidebarOpen,
          currentTab: state.currentTab,
          currentYear: state.currentYear,
          selectedMetric: state.selectedMetric,
          themeMode: state.themeMode,
          currentDataset: state.currentDataset,
          gradientPresetId: state.gradientPresetId,
          datasetFilters: state.datasetFilters,
          plantCategories: state.plantCategories,
          showRiverLabels: state.showRiverLabels,
          showBasinLabels: state.showBasinLabels,
          referenceParts: state.referenceParts,
        }),
      },
    ),
    { name: 'SriLankaStore' },
  ),
)

// The data layer reports precision it reads from loaded tables; the store keeps it.
onSourceDecimalsLearned((datasetId, decimals) => {
  useAppStore.setState((state) => {
    const measureOverrides = widenSourceDecimals(state.measureOverrides, datasetId, decimals)
    return measureOverrides === state.measureOverrides ? state : { measureOverrides }
  })
})
