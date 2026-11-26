'use client'

import { create } from 'zustand'
import type { PlotLensId } from '@/lib/plotLens'
import { persist, devtools } from 'zustand/middleware'
import type { AppTab, DatasetSource, LatLngTuple, MapAdminLevel, MapData, TabularData, ThemeMode, DatasetManifestEntry } from '@/types'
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
} from '@/services/dataService'
import { DEFAULT_GRADIENT_ID, isGradientPresetId } from '@/lib/uiThemePresets'
import { buildMapDataInterpolated, PROVINCE_TO_DISTRICTS } from '@/lib/mapInterpolation'
import { defaultPlotSeries as defaultPlotSeriesFor } from '@/lib/seriesOrder'
import { canonicalProvinceName, provinceOfDistrict } from '@/lib/regionNames'
import type { ValueMode } from '@/lib/displayedValues'
import type { SourceView } from '@/lib/sourceInventory'
import { NO_FILTERS, type DatasetFilters } from '@/lib/datasetFilters'
import { ALL_REFERENCE_PARTS, PLANT_CATEGORIES, type ReferencePart } from '@/lib/mapLayerPalette'

interface LoadDatasetOptions {
  forceRefresh?: boolean
  /**
   * Background revalidations (catalog polls) should not blank the visible
   * map/table/series while the new payload is in flight; only clear state
   * when the identity of the dataset actually changes.
   */
  silent?: boolean
}

/** Deep-linkable analysis state (`?dataset=&metric=&year=&region=&tab=`). */
export interface UrlAnalysisState {
  dataset?: string
  metric?: string
  year?: number
  region?: string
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
  mapCenter: LatLngTuple
  zoom: number
  /**
   * The shared selection. One of district/province is set, matching the
   * active dataset's level; every view (map, plots, table, inspector) reads
   * it and `selectRegion` is the one way views write it.
   */
  selectedDistrict: string | null
  selectedProvince: string | null
  /** Extra regions pinned for comparison in Plots and on the map. */
  comparisonRegions: string[]

  datasetManifest: DatasetManifestEntry[]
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
  currentDatasetUnit: string | null
  availableMetrics: string[]
  tableData: TabularData | null
  seriesData: Record<string, Record<number, number>>
  /** Inclusive year range for the Plots tab (map tab uses currentYear). */
  plotYearRange: [number, number] | null
  plotSeriesSelection: string[]
  /**
   * True until the reader picks series. The Plots tab then opens on the
   * default taken from the displayed values (rates when a rate is shown),
   * through usePlotSeriesSelection, rather than on this raw-value list.
   */
  plotSeriesAuto: boolean
  /** Chart form on the Plots tab; null = the lens the data defaults to (src/lib/plotLens.ts). */
  plotLens: PlotLensId | null
  /** Year change is measured from in every view; null = each region's previous observation. */
  changeBase: number | null
  /** Sources tab: the source whose detail is open; null = the source list. URL-only, not persisted. */
  sourceView: SourceView | null
  loading: boolean
  error: string | null

  sidebarOpen: boolean
  showChoropleth: boolean
  showCentroids: boolean
  /**
   * Choropleth boundary granularity. `null` follows the dataset's native level;
   * an explicit value overrides it (e.g. drilling a province dataset down to
   * cities). Reset to `null` whenever the active dataset changes.
   */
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
  showTooltips: boolean
  themeMode: ThemeMode
  /** Choropleth / region shading color ramp. */
  gradientPresetId: string
  /**
   * What the map shows for the active dataset: 'auto' follows the map
   * decision, 'total' draws proportional symbols, an option id picks that
   * rate. Reset to 'auto' when the dataset or metric changes; in the URL as `norm`.
   */
  valueMode: ValueMode
  /** Interpolated playback frame; null when the map shows a data year. */
  mapFrame: MapFrame | null

  setMapCenter: (center: LatLngTuple) => void
  setZoom: (zoom: number) => void
  selectDistrict: (district: string | null) => void
  selectProvince: (province: string | null) => void
  /** Select a region by name from any view; routes to district/province by dataset level. */
  selectRegion: (name: string | null) => void
  toggleComparisonRegion: (name: string) => void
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
  toggleTooltips: () => void
  resetSelection: () => void
  /** Updates map data + year from preloaded time series (no network). False when the series cannot serve that year. */
  applyMapYearFromSeries: (year: number) => boolean
  /** Linearly interpolates values between two data years for smooth playback. */
  applyMapInterpolatedFrame: (y0: number, y1: number, t: number) => void
}

const SRI_LANKA_CENTER: LatLngTuple = [7.8731, 80.7718]

let _loadRequestId = 0

/**
 * De-dupe in-flight loadDataset calls with identical (datasetId, year,
 * metric, forceRefresh) tuples. Tab/metric/interval-poll wiring can all
 * fire into the same underlying fetch within a single render burst; the
 * `_loadRequestId` guard only prevents stale *writes*, not duplicate
 * network round-trips.
 */
const _inFlightLoads = new Map<string, Promise<void>>()

function buildLoadDedupKey(datasetId: string, year: number, metric: string | undefined, forceRefresh: boolean): string {
  return `${datasetId}::${year}::${metric ?? ''}::${forceRefresh ? '1' : '0'}`
}


function pickDefaultDataset(manifest: DatasetManifestEntry[]): DatasetManifestEntry | null {
  if (manifest.length === 0) return null

  const mapFriendly = manifest.find((dataset) => dataset.level !== 'national')
  return mapFriendly ?? manifest[0]
}

function buildMapDataFromSeries(
  seriesData: Record<string, Record<number, number>>,
  year: number,
  level: 'district' | 'province' | 'national' | null,
): MapData[] {
  if (!level || level === 'national') {
    return []
  }

  // A year the source did not report is "no data" and is omitted; a real 0
  // is a value and stays on the map (matches playback interpolation).
  if (level === 'district') {
    const rows: MapData[] = []
    for (const [name, values] of Object.entries(seriesData)) {
      const value = values[year]
      if (isObserved(value)) rows.push({ name, district: name, value })
    }
    return rows
  }

  const expanded: MapData[] = []
  for (const [provinceName, values] of Object.entries(seriesData)) {
    const v = values[year]
    if (!isObserved(v)) continue
    const districts = PROVINCE_TO_DISTRICTS[provinceName] ?? []
    for (const d of districts) {
      expanded.push({
        name: d,
        district: d,
        value: v,
        originalName: provinceName,
      })
    }
  }
  return expanded
}

function isObserved(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** Series key matching a region name, case-insensitively (series keys keep source casing). */
function findSeriesKey(seriesData: Record<string, Record<number, number>>, name: string | null): string | null {
  if (!name) return null
  const lowered = name.toLowerCase()
  return Object.keys(seriesData).find((key) => key.toLowerCase() === lowered) ?? null
}

/** Keep the selection at the dataset's level: a district maps up to its province on provincial data. */
function normalizeSelection(
  selectedDistrict: string | null,
  selectedProvince: string | null,
  level: 'district' | 'province' | 'national' | null,
): { selectedDistrict: string | null; selectedProvince: string | null } {
  if (level === 'province') {
    const province = selectedProvince ?? (selectedDistrict ? provinceOfDistrict(selectedDistrict) : null)
    return { selectedDistrict: null, selectedProvince: province }
  }
  if (level === 'district') {
    return { selectedDistrict, selectedProvince: null }
  }
  return { selectedDistrict, selectedProvince }
}

function withRegionInPlot(selection: string[], seriesKey: string | null): string[] {
  if (!seriesKey || selection.includes(seriesKey)) return selection
  return [...selection, seriesKey]
}

export const useAppStore = create<AppState>()(
  devtools(
    persist(
      (set, get) => ({
        mapCenter: SRI_LANKA_CENTER,
        zoom: 8,
        selectedDistrict: null,
        selectedProvince: null,
        comparisonRegions: [],

        datasetManifest: [],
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
        currentDatasetUnit: null,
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
        error: null,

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
        showTooltips: true,
        themeMode: 'light',
        gradientPresetId: DEFAULT_GRADIENT_ID,
        valueMode: 'auto',
        mapFrame: null,

        setMapCenter: (center) => set({ mapCenter: center }),
        setZoom: (zoom) => set({ zoom }),
        selectDistrict: (district) => get().selectRegion(district),
        selectProvince: (province) => get().selectRegion(province),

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

        clearComparisonRegions: () => set({ comparisonRegions: [] }),

        setYear: (year) => {
          const state = get()
          const dataset = state.datasetManifest.find((d) => d.id === state.currentDataset)
          if (!dataset) return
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

          const supportedYear = dataset.years.includes(year)
            ? year
            : dataset.years[dataset.years.length - 1]

          const availableMetrics = getMetricsForYear(datasetId, supportedYear)
          const requestedMetric = metric ?? get().selectedMetric ?? getDefaultMetricForYear(datasetId, supportedYear)
          const selectedMetric = availableMetrics.includes(requestedMetric)
            ? requestedMetric
            : getDefaultMetricForYear(datasetId, supportedYear)

          // Switching to a different dataset returns the choropleth to that
          // dataset's native granularity; metric/year changes keep the drill level.
          // A new dataset also starts from its recommended "Show as".
          if (get().currentDataset !== datasetId) {
            set({ mapAdminLevel: null, valueMode: 'auto' })
          }

          const forceRefresh = Boolean(options.forceRefresh)
          const dedupKey = buildLoadDedupKey(datasetId, supportedYear, selectedMetric, forceRefresh)
          const existing = _inFlightLoads.get(dedupKey)
          if (existing) {
            return existing
          }

          // Silent refresh: same dataset identity + data already on screen →
          // keep the old payload rendered while the new one is in flight so
          // we don't flash a loading spinner on background revalidation.
          const currentState = get()
          // Same dataset + metric: a year move or a background poll. Keep the
          // map, plot choices and selection rather than resetting them.
          const isSameSeries = currentState.currentDataset === datasetId
            && currentState.selectedMetric === selectedMetric
          const keepExistingRender = Boolean(options.silent)
            && isSameSeries
            && currentState.data !== null

          const requestId = ++_loadRequestId

          if (keepExistingRender) {
            set({
              error: null,
              currentDataset: datasetId,
              currentYear: supportedYear,
              selectedMetric,
              currentDatasetLevel: dataset.level,
              currentDatasetSource: dataset.source,
              currentDatasetSecondarySource: dataset.secondarySource ?? null,
              currentDatasetUnit: dataset.metricUnits?.[selectedMetric] ?? dataset.unit,
              availableMetrics,
            })
          } else {
            set({
              loading: true,
              error: null,
              data: null,
              tableData: null,
              seriesData: {},
              mapFrame: null,
              currentDataset: datasetId,
              currentYear: supportedYear,
              selectedMetric,
              currentDatasetLevel: dataset.level,
              currentDatasetSource: dataset.source,
              currentDatasetSecondarySource: dataset.secondarySource ?? null,
              currentDatasetUnit: dataset.metricUnits?.[selectedMetric] ?? dataset.unit,
              availableMetrics,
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
                originalName: district.originalName,
                originalValue: district.originalValue,
              }))
            }

            if (data.length === 0 && (levelHint === 'province' || levelHint === 'national')) {
              const provinceData = await fetchProvinceData(supportedYear, dataset.path, selectedMetric, options)
              if (provinceData.length > 0) {
                resolvedLevel = 'province'
                const expanded: MapData[] = []

                for (const province of provinceData) {
                  const districts = PROVINCE_TO_DISTRICTS[province.name] || []
                  for (const district of districts) {
                    expanded.push({
                      name: district,
                      district,
                      value: province.value,
                      originalName: province.originalName,
                      originalValue: province.originalValue,
                    })
                  }
                }

                data = expanded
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
            // Series keys must match the map's region names so playback, the
            // plot highlight and the profile's "previous observation" join up
            // (local tables label some rows by police division or misspell them).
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
            const keepPlotChoices = isSameSeries && latest.plotSeriesSelection.length > 0
            const selection = normalizeSelection(latest.selectedDistrict, latest.selectedProvince, resolvedLevel)
            const basePlotSeries = (keepPlotChoices ? latest.plotSeriesSelection : defaultPlotSeries)
              .filter((name) => name in seriesData)
            const plotSeriesSelection = [selection.selectedProvince ?? selection.selectedDistrict, ...latest.comparisonRegions]
              .reduce((acc, name) => withRegionInPlot(acc, findSeriesKey(seriesData, name)), basePlotSeries)

            set({
              data,
              loading: false,
              mapFrame: null,
              tableData,
              seriesData,
              plotYearRange: keepPlotChoices && latest.plotYearRange ? latest.plotYearRange : defaultPlotRange,
              plotSeriesSelection,
              plotSeriesAuto: keepPlotChoices ? latest.plotSeriesAuto : true,
              // A chosen lens belongs to the dataset it was chosen for (a link's lens is
              // hydrated before the first load, so the same dataset keeps it).
              plotLens: currentState.currentDataset === datasetId ? latest.plotLens : null,
              currentDatasetLevel: resolvedLevel,
              ...selection,
            })
          } catch (err) {
            if (requestId !== _loadRequestId) return
            // On silent refresh, keep the last-known-good payload visible so
            // a transient upstream failure doesn't wipe the screen; only the
            // error string is surfaced.
            if (keepExistingRender) {
              set({
                error: err instanceof Error ? err.message : 'Failed to load dataset',
                loading: false,
              })
            } else {
              set({
                error: err instanceof Error ? err.message : 'Failed to load dataset',
                loading: false,
                data: null,
              })
            }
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
          const { currentDataset, currentYear, selectedMetric } = get()
          set(metric === selectedMetric ? { selectedMetric: metric } : { selectedMetric: metric, valueMode: 'auto' })

          if (currentDataset) {
            void get().loadDataset(currentDataset, currentYear, metric)
          }
        },

        setShowChoropleth: (show) => set({ showChoropleth: show }),
        setShowCentroids: (show) => set({ showCentroids: show }),
        setMapAdminLevel: (level) => set({ mapAdminLevel: level }),
        setShowRivers: (show) => set({ showRivers: show }),
        // Plants are read against the grid that carries their power, so turning
        // plants on brings the grid with them; the grid switch stays independent.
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
          const { currentDataset, currentYear, selectedMetric } = get()
          if (tab === 'plots' && currentDataset && Object.keys(get().seriesData).length === 0) {
            void get().loadDataset(currentDataset, currentYear, selectedMetric ?? undefined)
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
        toggleTooltips: () => set((state) => ({ showTooltips: !state.showTooltips })),
        resetSelection: () => set({ selectedDistrict: null, selectedProvince: null, comparisonRegions: [] }),

        applyMapYearFromSeries: (year: number) => {
          const dataset = get().datasetManifest.find((d) => d.id === get().currentDataset)
          const seriesData = get().seriesData
          const level = get().currentDatasetLevel

          if (!dataset?.hasTime || Object.keys(seriesData).length === 0 || !level || level === 'national') {
            return false
          }

          const data = buildMapDataFromSeries(seriesData, year, level)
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

          const data = buildMapDataInterpolated(seriesData, y0, y1, t, level)
          if (data.length === 0) return

          // The frame lets the displayed model interpolate rates between data
          // years; breaks stay fixed and colours snap by class (R5.5).
          set({ data, mapFrame: { y0, y1, t } })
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
          showTooltips: state.showTooltips,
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
