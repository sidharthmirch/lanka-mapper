'use client'

import { useEffect } from 'react'
import { fitRegionsToLevel, useAppStore, type UrlAnalysisState } from '@/store'
import type { AppTab } from '@/types'
import { parseValueMode, type ValueMode } from '@/lib/displayedValues'
import { parsePlotLens, type PlotLensId } from '@/lib/plotLens'
import { parseSourceView, type SourceView } from '@/lib/sourceInventory'
import { canonicalProvinceName } from '@/lib/regionNames'

const TABS: readonly AppTab[] = ['map', 'plots', 'table', 'sources']

/** Parse `?dataset=&metric=&year=&region=&pins=&tab=&norm=&lens=`. Unknown or malformed values are dropped. */
export function readUrlState(search: string): UrlAnalysisState {
  const params = new URLSearchParams(search)
  const state: UrlAnalysisState = {}
  const dataset = params.get('dataset')?.trim()
  if (dataset) state.dataset = dataset
  const metric = params.get('metric')?.trim()
  if (metric) state.metric = metric
  const year = Number(params.get('year'))
  if (params.has('year') && Number.isInteger(year) && year > 1000 && year < 3000) state.year = year
  if (params.has('region')) state.region = params.get('region')?.trim() ?? ''
  const pins = (params.get('pins') ?? '').split(',').map((p) => p.trim()).filter(Boolean)
  if (pins.length > 0) state.pins = pins
  const tab = params.get('tab') as AppTab | null
  if (tab && TABS.includes(tab)) state.tab = tab
  const norm = parseValueMode(params.get('norm'))
  if (norm && norm !== 'auto') state.norm = norm
  const lens = parsePlotLens(params.get('lens'))
  if (lens) state.lens = lens
  const base = Number(params.get('base'))
  if (params.has('base') && Number.isInteger(base) && base > 1000 && base < 3000) state.base = base
  // Sources tab: `source` (and `section`) open one source's detail; absent = the list.
  if (state.tab === 'sources') state.source = parseSourceView(params.get('source'), params.get('section'))
  return state
}

interface SyncedSlice {
  dataset: string | null
  metric: string | null
  defaultMetric: string | null
  year: number
  region: string | null
  /** Regions pinned for comparison, written `pins=Kegalle,Kandy`; omitted when none. */
  pins?: readonly string[]
  tab: AppTab
  norm: ValueMode
  /** Written only on the Plots tab, and only when chosen (null = automatic). */
  lens?: PlotLensId | null
  /** Written only on the Sources tab. */
  source?: SourceView | null
  /** Year change is measured from; null (omitted) = previous observation. */
  base?: number | null
}

export function buildUrlSearch(slice: SyncedSlice): string {
  const params = new URLSearchParams()
  if (slice.dataset) {
    params.set('dataset', slice.dataset)
    if (slice.metric && slice.metric !== slice.defaultMetric) params.set('metric', slice.metric)
    params.set('year', String(slice.year))
    if (slice.norm !== 'auto') params.set('norm', slice.norm)
    if (slice.base) params.set('base', String(slice.base))
  }
  if (slice.region) params.set('region', slice.region)
  if (slice.pins && slice.pins.length > 0) params.set('pins', slice.pins.join(','))
  if (slice.tab !== 'map') params.set('tab', slice.tab)
  if (slice.tab === 'plots' && slice.dataset && slice.lens) params.set('lens', slice.lens)
  if (slice.tab === 'sources' && slice.source) {
    params.set('source', slice.source.id)
    if (slice.source.section) params.set('section', slice.source.section)
  }
  // Commas separate pins; left unescaped so a shared link stays readable (region names never contain one).
  const text = params.toString().replace(/%2C/gi, ',')
  return text ? `?${text}` : ''
}

function sliceOf(state: ReturnType<typeof useAppStore.getState>): SyncedSlice {
  const dataset = state.datasetManifest.find((d) => d.id === state.currentDataset)
  return {
    dataset: state.currentDataset,
    metric: state.selectedMetric,
    defaultMetric: dataset?.defaultMetric ?? null,
    year: state.currentYear,
    region: state.selectedProvince ?? state.selectedDistrict,
    pins: state.comparisonRegions,
    tab: state.currentTab,
    norm: state.valueMode,
    lens: state.plotLens,
    source: state.sourceView,
    base: state.changeBase,
  }
}

const sourceKey = (v: SourceView | null | undefined) => (v ? `${v.id}#${v.section ?? ''}` : '')

/** True while a Back/Forward URL is being applied: the store's intermediate updates must not write history. */
let applyingUrl = 0
/** A history entry was pushed while a dataset was still loading. */
let pushedWhilePending = false

/** Apply a URL (back/forward) to the store. The URL leaves out the map tab and a dataset's default metric, so their absence means exactly those. */
async function applyUrlState(url: UrlAnalysisState): Promise<void> {
  const store = useAppStore.getState()
  const tab = url.dataset ? url.tab ?? 'map' : url.tab
  if (tab && tab !== store.currentTab) store.setCurrentTab(tab)
  const datasetChanged = url.dataset && url.dataset !== store.currentDataset
  const metric = url.metric ?? store.datasetManifest.find((d) => d.id === url.dataset)?.defaultMetric ?? undefined
  const metricChanged = metric !== undefined && metric !== store.selectedMetric
  if (url.dataset && (datasetChanged || metricChanged)) {
    // The entry's regions were written at its dataset's level: seed them as written, so the load fits nothing and says nothing.
    useAppStore.setState({
      selectedProvince: url.region ? canonicalProvinceName(url.region) : null,
      selectedDistrict: url.region && !canonicalProvinceName(url.region) ? url.region : null,
    })
    store.setComparisonRegions(url.pins ?? [])
    await store.loadDataset(url.dataset, url.year ?? store.currentYear, metric, { fromUrl: true })
    useAppStore.getState().setValueMode(url.norm ?? 'auto')
    useAppStore.getState().setPlotLens(url.lens ?? null)
    useAppStore.getState().setChangeBase(url.base ?? null)
    useAppStore.getState().selectRegion(url.region || null)
    return
  }
  // Same dataset: the entry's regions are fitted to its level, so a hand-edited link cannot select what the dataset does not have.
  const province = url.region ? canonicalProvinceName(url.region) : null
  const fitted = fitRegionsToLevel(
    { selectedProvince: province, selectedDistrict: url.region && !province ? url.region : null },
    url.pins ?? [],
    store.currentDatasetLevel,
  )
  const fittedRegion = fitted.selectedProvince ?? fitted.selectedDistrict
  const pinsKey = (pins: readonly string[] | undefined) => (pins ?? []).join(',').toLowerCase()
  if (pinsKey(fitted.comparisonRegions) !== pinsKey(store.comparisonRegions)) store.setComparisonRegions(fitted.comparisonRegions)
  if (fitted.notice) useAppStore.setState({ regionNotice: fitted.notice })
  if ((url.lens ?? null) !== store.plotLens) store.setPlotLens(url.lens ?? null)
  if ((url.base ?? null) !== store.changeBase) store.setChangeBase(url.base ?? null)
  if (url.tab === 'sources' && sourceKey(url.source) !== sourceKey(store.sourceView)) store.setSourceView(url.source ?? null)
  if ((url.norm ?? 'auto') !== store.valueMode) store.setValueMode(url.norm ?? 'auto')
  if (url.year !== undefined && url.year !== store.currentYear) store.setYear(url.year)
  const region = store.selectedProvince ?? store.selectedDistrict
  if (fittedRegion !== region) store.selectRegion(fittedRegion)
}

/** Keep the address bar in step with the shared state so any view is deep-linkable. Dataset, metric, region and tab changes push history (Back undoes them); year moves replace the entry so scrubbing does not flood it. Static export: client-side only. */
export function useUrlSync(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined

    const write = (state: ReturnType<typeof useAppStore.getState>, prev: ReturnType<typeof useAppStore.getState>) => {
      if (applyingUrl > 0) return
      if (!state.currentDataset || state.datasetManifest.length === 0) return
      const next = buildUrlSearch(sliceOf(state))
      if (next === window.location.search) return
      const a = sliceOf(state)
      const b = sliceOf(prev)
      const navigational = a.dataset !== b.dataset || a.metric !== b.metric || a.region !== b.region || a.tab !== b.tab || a.norm !== b.norm || a.lens !== b.lens || a.base !== b.base
        || sourceKey(a.source) !== sourceKey(b.source) || (a.pins ?? []).join(',') !== (b.pins ?? []).join(',')
      const url = `${window.location.pathname}${next}${window.location.hash}`
      // A dataset lands when its fetch completes. If the reader already moved (a tab switch) while it
      // was on its way, that entry takes the dataset: one step, so Back skips the half-way state.
      const landed = prev.pendingLoad !== null && state.pendingLoad === null
      if (landed && pushedWhilePending) {
        pushedWhilePending = false
        window.history.replaceState(null, '', url)
        return
      }
      if (navigational) {
        window.history.pushState(null, '', url)
        if (state.pendingLoad) pushedWhilePending = true
      } else window.history.replaceState(null, '', url)
      if (!state.pendingLoad) pushedWhilePending = false
    }

    // Normalize whatever the app settled on (e.g. a persisted dataset) into the URL.
    const initial = useAppStore.getState()
    if (initial.currentDataset) {
      const search = buildUrlSearch(sliceOf(initial))
      if (search !== window.location.search) {
        window.history.replaceState(null, '', `${window.location.pathname}${search}${window.location.hash}`)
      }
    }

    const unsubscribe = useAppStore.subscribe(write)
    // Back/Forward: apply the entry, then settle the address once if the app normalised anything (an unsupported year, say).
    const onPopState = () => {
      applyingUrl += 1
      void applyUrlState(readUrlState(window.location.search)).catch(() => undefined).then(() => {
        applyingUrl -= 1
        if (applyingUrl > 0) return
        const state = useAppStore.getState()
        if (!state.currentDataset) return
        const search = buildUrlSearch(sliceOf(state))
        if (search !== window.location.search) window.history.replaceState(null, '', `${window.location.pathname}${search}${window.location.hash}`)
      })
    }
    window.addEventListener('popstate', onPopState)
    return () => {
      unsubscribe()
      window.removeEventListener('popstate', onPopState)
    }
  }, [enabled])
}
