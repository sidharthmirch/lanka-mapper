'use client'

import { create } from 'zustand'
import { persist, devtools } from 'zustand/middleware'
import type { AppTab, ColorScale, DatasetSource, LatLngTuple, MapAdminLevel, MapData, TabularData, ThemeMode, DatasetManifestEntry } from '@/types'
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
import { type AccentTone, DEFAULT_ACCENT_ID, DEFAULT_GRADIENT_ID, getGradientColors } from '@/lib/uiThemePresets'
import { buildMapDataInterpolated, PROVINCE_TO_DISTRICTS } from '@/lib/mapInterpolation'
import { orderSeriesByMagnitude } from '@/lib/seriesOrder'
import { canonicalProvinceName, provinceOfDistrict } from '@/lib/regionNames'
import type { ColorScaleMode } from '@/lib/colorClasses'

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
  currentTab: AppTab
  colorScale: ColorScale
  showTooltips: boolean
  themeMode: ThemeMode
  /** UI accent (MUI primary + `--primary`). */
  accentPresetId: string
  /** Bold preset colors vs soft grey-tint (`soft`) for primary UI. */
  accentTone: AccentTone
  /** Choropleth / region shading color ramp. */
  gradientPresetId: string
  /** How values map to the ramp: auto picks quantiles for skewed data. */
  colorScaleMode: ColorScaleMode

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
  setCurrentTab: (tab: AppTab) => void
  setPlotYearRange: (range: [number, number]) => void
  setPlotSeriesSelection: (names: string[]) => void
  setThemeMode: (mode: ThemeMode) => void
  setAccentPresetId: (id: string) => void
  setAccentTone: (tone: AccentTone) => void
  setGradientPresetId: (id: string) => void
  setColorScaleMode: (mode: ColorScaleMode) => void
  toggleSidebar: () => void
  setColorScale: (scale: ColorScale) => void
  toggleTooltips: () => void
  resetSelection: () => void
  /** Updates map data + year from preloaded time series (no network). False when the series cannot serve that year. */
  applyMapYearFromSeries: (year: number) => boolean
  /** Linearly interpolates values between two data years for smooth playback. */
  applyMapInterpolatedFrame: (y0: number, y1: number, t: number) => void
}

const DEFAULT_COLOR_SCALE: ColorScale = {
  min: 0,
  max: 100,
  colors: getGradientColors(DEFAULT_GRADIENT_ID),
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

/**
 * Stack-safe min/max scan. `Math.min(...arr)` / `Math.max(...arr)` use the
 * call stack for arguments and can blow up beyond ~tens of thousands of
 * entries — fine for Sri Lanka districts, but cheap insurance for future
 * national-level series.
 */
function minMax(values: number[]): { min: number; max: number } | null {
  if (values.length === 0) return null
  let min = values[0]
  let max = values[0]
  for (let i = 1; i < values.length; i++) {
    const v = values[i]
    if (v < min) min = v
    if (v > max) max = v
  }
  return { min, max }
}

function deriveColorScaleFromValues(values: number[], gradientPresetId: string): ColorScale {
  const bounds = minMax(values.filter((v) => Number.isFinite(v)))
  return {
    min: bounds?.min ?? DEFAULT_COLOR_SCALE.min,
    max: bounds?.max ?? DEFAULT_COLOR_SCALE.max,
    colors: getGradientColors(gradientPresetId),
  }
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
        currentTab: 'map',
        colorScale: DEFAULT_COLOR_SCALE,
        showTooltips: true,
        // Dark-first: the terminal boots into the warm-dark register. A returning
        // user who explicitly chose light keeps it (see migrate v8).
        themeMode: 'dark',
        accentPresetId: DEFAULT_ACCENT_ID,
        accentTone: 'main',
        gradientPresetId: DEFAULT_GRADIENT_ID,
        colorScaleMode: 'auto',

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
          if (get().currentDataset !== datasetId) {
            set({ mapAdminLevel: null })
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
              colorScale: {
                ...DEFAULT_COLOR_SCALE,
                colors: getGradientColors(get().gradientPresetId),
              },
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

            const values = data.map((entry) => entry.value).filter((v) => Number.isFinite(v))
            const bounds = minMax(values)
            const colorScale: ColorScale = {
              min: bounds?.min ?? DEFAULT_COLOR_SCALE.min,
              max: bounds?.max ?? DEFAULT_COLOR_SCALE.max,
              colors: getGradientColors(get().gradientPresetId),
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

            // Default to the largest series so the plot opens on the most significant lines.
            const orderedSeriesKeys = orderSeriesByMagnitude(seriesData, Object.keys(seriesData))
            const defaultPlotSeries = orderedSeriesKeys.slice(0, Math.min(4, orderedSeriesKeys.length))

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
              colorScale,
              tableData,
              seriesData,
              plotYearRange: keepPlotChoices && latest.plotYearRange ? latest.plotYearRange : defaultPlotRange,
              plotSeriesSelection,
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
                colorScale: {
                  ...DEFAULT_COLOR_SCALE,
                  colors: getGradientColors(get().gradientPresetId),
                },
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
          const { currentDataset, currentYear } = get()
          set({ selectedMetric: metric })

          if (currentDataset) {
            void get().loadDataset(currentDataset, currentYear, metric)
          }
        },

        setShowChoropleth: (show) => set({ showChoropleth: show }),
        setShowCentroids: (show) => set({ showCentroids: show }),
        setMapAdminLevel: (level) => set({ mapAdminLevel: level }),
        setShowRivers: (show) => set({ showRivers: show }),
        setShowPlants: (show) => set({ showPlants: show }),
        setShowGrid: (show) => set({ showGrid: show }),
        setShowBasins: (show) => set({ showBasins: show }),
        setShowCebLive: (show) => set({ showCebLive: show }),
        setCurrentTab: (tab) => {
          set({ currentTab: tab })
          const { currentDataset, currentYear, selectedMetric } = get()
          if (tab === 'plots' && currentDataset && Object.keys(get().seriesData).length === 0) {
            void get().loadDataset(currentDataset, currentYear, selectedMetric ?? undefined)
          }
        },
        setPlotYearRange: (range) => set({ plotYearRange: range }),
        setPlotSeriesSelection: (names) => set({ plotSeriesSelection: names }),
        setThemeMode: (mode) => set({ themeMode: mode }),
        setAccentPresetId: (id) => set({ accentPresetId: id }),
        setAccentTone: (tone) => set({ accentTone: tone }),
        setColorScaleMode: (mode) => set({ colorScaleMode: mode }),
        setGradientPresetId: (id) => set((state) => ({
          gradientPresetId: id,
          colorScale: {
            ...state.colorScale,
            colors: getGradientColors(id),
          },
        })),
        toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
        setColorScale: (scale) => set({ colorScale: scale }),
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

          const colorScale = deriveColorScaleFromValues(data.map((e) => e.value), get().gradientPresetId)
          set({ currentYear: year, data, colorScale })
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

          // Derive the color scale from the endpoint years (y0 and y1) rather than the
          // current interpolated values, so the min/max domain stays stable across
          // every frame in the segment and the legend doesn't jitter.
          const endpointData = [
            ...buildMapDataInterpolated(seriesData, y0, y1, 0, level),
            ...buildMapDataInterpolated(seriesData, y0, y1, 1, level),
          ]
          const colorScale = deriveColorScaleFromValues(
            endpointData.map((e) => e.value),
            get().gradientPresetId,
          )
          set({ data, colorScale })
        },
      }),
      {
        name: 'sri-lanka-visualizer',
        version: 9,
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
          if (version < 4) {
            state.accentPresetId = state.accentPresetId ?? DEFAULT_ACCENT_ID
            state.gradientPresetId = state.gradientPresetId ?? DEFAULT_GRADIENT_ID
          }
          if (version < 6) {
            state.accentTone = (state.accentTone as AccentTone | undefined) ?? 'main'
          }
          if (version < 7) {
            // visualizationMode removed (heatmap never wired)
            delete state.visualizationMode
          }
          if (version < 8) {
            // Terminal redesign defaults to the warm-dark register. Promote
            // `system` (the old default) to explicit dark; honor a prior
            // explicit light/dark choice.
            if (state.themeMode == null || state.themeMode === 'system') {
              state.themeMode = 'dark'
            }
          }
          if (version < 9) {
            // Global number preferences retired: precision resolves per dataset.
            delete state.numberUseGrouping
            delete state.numberMaxSigFigs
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
          accentPresetId: state.accentPresetId,
          accentTone: state.accentTone,
          gradientPresetId: state.gradientPresetId,
          colorScaleMode: state.colorScaleMode,
        }),
      },
    ),
    { name: 'SriLankaStore' },
  ),
)

export const useMapState = () => useAppStore((state) => ({
  center: state.mapCenter,
  zoom: state.zoom,
  selectedDistrict: state.selectedDistrict,
  selectedProvince: state.selectedProvince,
}))

export const useDataState = () => useAppStore((state) => ({
  dataset: state.currentDataset,
  year: state.currentYear,
  data: state.data,
  selectedMetric: state.selectedMetric,
  currentDatasetLevel: state.currentDatasetLevel,
  currentDatasetSource: state.currentDatasetSource,
  currentDatasetSecondarySource: state.currentDatasetSecondarySource,
  currentDatasetUnit: state.currentDatasetUnit,
  availableMetrics: state.availableMetrics,
  tableData: state.tableData,
  seriesData: state.seriesData,
  plotYearRange: state.plotYearRange,
  plotSeriesSelection: state.plotSeriesSelection,
  loading: state.loading,
  error: state.error,
  datasetManifest: state.datasetManifest,
  catalogLoading: state.catalogLoading,
  lastCatalogSync: state.lastCatalogSync,
  catalogCounts: state.catalogCounts,
}))

export const useUIState = () => useAppStore((state) => ({
  sidebarOpen: state.sidebarOpen,
  showChoropleth: state.showChoropleth,
  showCentroids: state.showCentroids,
  mapAdminLevel: state.mapAdminLevel,
  currentTab: state.currentTab,
  colorScale: state.colorScale,
  showTooltips: state.showTooltips,
  themeMode: state.themeMode,
  accentPresetId: state.accentPresetId,
  accentTone: state.accentTone,
  gradientPresetId: state.gradientPresetId,
}))
