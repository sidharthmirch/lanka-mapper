/** Geographic coordinate pair used by map state and bounds. */
export type LatLngTuple = [lat: number, lng: number]

/** Leaflet-style map bounds represented by south-west and north-east corners. */
export type MapBounds = [southWest: LatLngTuple, northEast: LatLngTuple]

/**
 * Minimal geometry model for district boundaries used in Sri Lanka map layers.
 */
export interface DistrictGeometry {
  type: 'Polygon' | 'MultiPolygon'
  coordinates: LatLngTuple[][] | LatLngTuple[][][]
}

/**
 * GeoJSON feature for a Sri Lanka district boundary with district-specific properties.
 */
export interface DistrictFeature {
  type: 'Feature'
  geometry: DistrictGeometry
  properties: {
    electoralDistrict: string
    electoralDistrictCode: string
    [key: string]: unknown
  }
}

/** ldflk + nuuuwan are the live upstream catalogs; local = static datasets we curate (data.gov.lk / CBSL / DCS). */
export type DatasetSource = 'ldflk' | 'nuuuwan' | 'local'

/**
 * A transparent, presentation-only adjustment made to upstream metadata, or
 * (`value`) a reviewed data-quality finding from src/data/data-quality.json:
 * `from` says where, `to` what the app does, `reason` the evidence.
 */
export interface DatasetPresentationChange {
  field: 'title' | 'unit' | 'metric' | 'value'
  from: string
  to: string
  reason: string
}

/**
 * What kind of quantity a dataset measures. Drives formatting precision,
 * whether regional totals are meaningful, and how sub-annual series roll up
 * to a year (flows sum, stocks/rates/indices take end-of-period or mean).
 */
export type MeasureKind =
  | 'count' // persons, vehicles, rooms, incidents — additive
  | 'currency' // Rs., US$ amounts — additive
  | 'quantity' // physical amounts: tonnes, MW, GWh, km — additive
  | 'percent' // shares and rates expressed in % — not additive
  | 'rate' // per-capita, per-1,000, ratios — not additive
  | 'index' // index points, base-year indices — not additive

/**
 * Canonical, resolved description of a measure. Produced by the data layer
 * (dataService + local manifest build); consumed by every view's formatter so
 * the map, legend, rankings, inspector, plots and table resolve the same
 * number the same way. All fields describe the values exactly as stored.
 */
export interface MeasureSpec {
  kind: MeasureKind
  /** Canonical display unit, magnitude stripped: 'persons', '%', 'tonnes', 'MW', 'index'. '' when unitless. */
  unit: string
  /** Currency symbol when kind === 'currency': 'Rs' | 'US$'. */
  currency?: 'Rs' | 'US$'
  /** Multiplier from a stored value to base units (stored 5.8 with scale 1e9 = 5.8 billion). */
  scale: 1 | 1e3 | 1e6 | 1e9
  /** Max fraction digits the upstream source actually publishes (inferred from the data). */
  sourceDecimals?: number
  /** Whether summing across regions is meaningful. */
  additive: boolean
  /** How a sub-annual series collapses to one value per year. */
  annualRollup?: 'sum' | 'mean' | 'last'
}

export interface DatasetManifestEntry {
  id: string
  /** Short, readable display label (prettified from the upstream name). */
  name: string
  /** Raw upstream name, preserved for recovery/search when `name` is prettified. */
  originalName?: string
  /** Parent category for grouping (e.g. "Agriculture", "Provincial Council Revenue"). */
  category?: string
  description: string
  source: DatasetSource
  secondarySource?: string
  /** Dataset-wide default unit (used for the default metric and any metric absent from `metricUnits`). */
  unit: string
  /** Per-metric unit overrides for mixed-unit datasets (e.g. a Rate in % alongside a Participants count). */
  metricUnits?: Record<string, string>
  /** Resolved measure for the default metric. Views prefer this over `unit` when present. */
  measure?: MeasureSpec
  /** Per-metric resolved measures for mixed-unit datasets. */
  metricMeasures?: Record<string, MeasureSpec>
  /** Data freshness: ISO date of the latest observation, and when we last pulled it. */
  latestObservation?: string
  fetchedAt?: string
  level: 'district' | 'province' | 'national'
  path: string
  yearPaths?: Record<number, string>
  years: number[]
  metrics: string[]
  defaultMetric: string
  yearMetrics?: Record<number, string[]>
  yearDefaultMetric?: Record<number, string>
  tags?: string[]
  hasGeo: boolean
  hasTime: boolean
  citation?: string
  citationUrl?: string
  /** Sub-series / entity labels (e.g. nuuuwan sub_category) for catalog search */
  searchHints?: string[]
  /** Display corrections applied without altering the upstream source data. */
  presentationChanges?: DatasetPresentationChange[]
}

export interface TabularData {
  columns: string[]
  rows: unknown[][]
}

export interface MapData {
  name: string
  district: string
  value: number
  originalName?: string
  originalValue?: unknown
}

export interface DistrictData extends MapData {
  province?: string
  originalDistrict?: string
}

export interface ProvinceData {
  name: string
  district?: string
  province: string
  value: number
  originalName?: string
  originalProvince?: string
  originalValue?: unknown
}

/**
 * Written by the scheduled pipelines to `public/data/pipeline-status.json`;
 * read by the UI to show honest freshness instead of claiming "live".
 */
export interface PipelineJobStatus {
  id: string // 'ceb-generation' | 'catalog-nuuuwan' | 'catalog-ldflk' | ...
  label: string
  source: string
  cadence: 'hourly' | 'daily' | 'weekly' | 'manual'
  status: 'ok' | 'stale' | 'failed'
  /** Last run that produced valid data (ISO). */
  lastSuccessAt: string | null
  /** Last run attempted, successful or not (ISO). */
  lastAttemptAt: string | null
  /** Timestamp the upstream data itself refers to (ISO), e.g. CEB reading time. */
  dataAsOf: string | null
  /** Short human-readable reason when status !== 'ok'. */
  message?: string
}

export interface PipelineStatus {
  generatedAt: string
  jobs: PipelineJobStatus[]
}

export type AppTab = 'map' | 'plots' | 'table' | 'sources'
export type ThemeMode = 'light' | 'dark' | 'system'

/**
 * Boundary granularity the choropleth paints at, independent of the dataset's
 * native level. `city` = Local Government areas (Municipal/Urban Councils and
 * Pradeshiya Sabhas). Finer-than-data levels inherit the parent region's value.
 */
export type MapAdminLevel = 'province' | 'district' | 'city'

export interface ColorScale {
  min: number
  max: number
  colors: string[]
}
