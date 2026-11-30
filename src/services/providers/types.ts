import type { DatasetManifestEntry, DistrictData, ProvinceData, TabularData } from '@/types'

export interface FetchOptions {
  forceRefresh?: boolean
}

export type GeoLevel = 'district' | 'province'
export type DatasetLevel = 'district' | 'province' | 'national'

export interface DatasetSeriesPoint {
  name: string
  values: Record<number, number>
}

/**
 * One upstream source. `ref` is the source's own key, parsed out of the dataset
 * path by the registry (`providerFor`): a local id, a nuuuwan group key, or the
 * path itself for LDFLK and the legacy nuuuwan entry.
 */
export interface DatasetProvider {
  fetchTable(year: number, ref: string, options: FetchOptions): Promise<TabularData>
  fetchDistrictRows(year: number, ref: string, valueColumn: string | undefined, options: FetchOptions): Promise<DistrictData[]>
  fetchProvinceRows(year: number, ref: string, valueColumn: string | undefined, options: FetchOptions): Promise<ProvinceData[]>
  /** Every region's series in one read. Without it, dataService assembles the series year by year through the public fetchers. */
  fetchSeries?(ref: string, metric: string | undefined, options: FetchOptions): Promise<DatasetSeriesPoint[]>
  inferLevel(year: number, ref: string, options: FetchOptions): Promise<DatasetLevel>
}

/** A provider that also lists its datasets in the catalog. */
export interface CatalogProvider extends DatasetProvider {
  fetchCatalog(options: FetchOptions): Promise<DatasetManifestEntry[]>
}
