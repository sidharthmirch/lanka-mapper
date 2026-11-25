'use client'

import { useEffect } from 'react'
import { useAppStore, type UrlAnalysisState } from '@/store'
import type { AppTab } from '@/types'
import { parseValueMode, type ValueMode } from '@/lib/displayedValues'

const TABS: readonly AppTab[] = ['map', 'plots', 'table', 'sources']

/** Parse `?dataset=&metric=&year=&region=&tab=&norm=`. Unknown or malformed values are dropped. */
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
  const tab = params.get('tab') as AppTab | null
  if (tab && TABS.includes(tab)) state.tab = tab
  const norm = parseValueMode(params.get('norm'))
  if (norm && norm !== 'auto') state.norm = norm
  return state
}

interface SyncedSlice {
  dataset: string | null
  metric: string | null
  defaultMetric: string | null
  year: number
  region: string | null
  tab: AppTab
  norm: ValueMode
}

export function buildUrlSearch(slice: SyncedSlice): string {
  const params = new URLSearchParams()
  if (slice.dataset) {
    params.set('dataset', slice.dataset)
    if (slice.metric && slice.metric !== slice.defaultMetric) params.set('metric', slice.metric)
    params.set('year', String(slice.year))
    if (slice.norm !== 'auto') params.set('norm', slice.norm)
  }
  if (slice.region) params.set('region', slice.region)
  if (slice.tab !== 'map') params.set('tab', slice.tab)
  const text = params.toString()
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
    tab: state.currentTab,
    norm: state.valueMode,
  }
}

/** Apply a URL (back/forward) to the store without writing history. */
function applyUrlState(url: UrlAnalysisState) {
  const store = useAppStore.getState()
  if (url.tab && url.tab !== store.currentTab) store.setCurrentTab(url.tab)
  const datasetChanged = url.dataset && url.dataset !== store.currentDataset
  const metricChanged = url.metric !== undefined && url.metric !== store.selectedMetric
  if (url.dataset && (datasetChanged || metricChanged)) {
    void store.loadDataset(url.dataset, url.year ?? store.currentYear, url.metric).then(() => {
      useAppStore.getState().setValueMode(url.norm ?? 'auto')
      useAppStore.getState().selectRegion(url.region || null)
    })
    return
  }
  if ((url.norm ?? 'auto') !== store.valueMode) store.setValueMode(url.norm ?? 'auto')
  if (url.year !== undefined && url.year !== store.currentYear) store.setYear(url.year)
  const region = store.selectedProvince ?? store.selectedDistrict
  if ((url.region || null) !== region) store.selectRegion(url.region || null)
}

/**
 * Keep the address bar in step with the shared analysis state so any view is
 * deep-linkable. Dataset, metric, region and tab changes push history entries
 * (Back undoes them); year moves replace the current entry so scrubbing does
 * not flood history. Static export: the URL is read and written client-side.
 */
export function useUrlSync(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined

    const write = (state: ReturnType<typeof useAppStore.getState>, prev: ReturnType<typeof useAppStore.getState>) => {
      if (!state.currentDataset || state.datasetManifest.length === 0) return
      const next = buildUrlSearch(sliceOf(state))
      if (next === window.location.search) return
      const a = sliceOf(state)
      const b = sliceOf(prev)
      const navigational = a.dataset !== b.dataset || a.metric !== b.metric || a.region !== b.region || a.tab !== b.tab || a.norm !== b.norm
      const url = `${window.location.pathname}${next}${window.location.hash}`
      if (navigational) window.history.pushState(null, '', url)
      else window.history.replaceState(null, '', url)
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
    const onPopState = () => applyUrlState(readUrlState(window.location.search))
    window.addEventListener('popstate', onPopState)
    return () => {
      unsubscribe()
      window.removeEventListener('popstate', onPopState)
    }
  }, [enabled])
}
