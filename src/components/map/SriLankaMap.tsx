import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CircleMarker, GeoJSON, MapContainer, ZoomControl, useMap } from 'react-leaflet'
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon } from 'geojson'
import L from 'leaflet'
import type { Layer, LeafletMouseEvent, PathOptions, StyleFunction } from 'leaflet'
import type { MutableRefObject } from 'react'
import { centerOfMass } from '@turf/turf'
import type { ColorScale, MapAdminLevel, MapData, MeasureSpec } from '@/types'
import { applyGeoJsonStyle } from '@/lib/geoJsonStyleSync'
import { formatRank, formatShare, formatValue } from '@/lib/formatDataValue'
import { DEFAULT_ACCENT_ID, getAccentPreset } from '@/lib/uiThemePresets'
import { PROVINCE_TO_DISTRICTS } from '@/lib/mapInterpolation'
import { DISTRICT_TO_PROVINCE } from '@/lib/regionNames'
import type { RegionModel } from '@/lib/regionModel'
import { classColor, classOf } from '@/lib/colorClasses'
import {
  calculateMapSafeInsets,
  type MapSafeViewport,
  type MapViewportPlacement,
} from '@/lib/mapViewport'
import MapDataLayers from './MapDataLayers'
import FilterCenterFocusIcon from '@mui/icons-material/FilterCenterFocus'

interface SriLankaMapProps {
  data: MapData[]
  datasetLevel: 'district' | 'province' | 'national' | null
  /** Boundary granularity to paint at — province / district / city (LG areas). */
  renderLevel: MapAdminLevel
  selectedDistrict: string | null
  selectedProvince: string | null
  onDistrictSelect: (district: string) => void
  onProvinceSelect: (province: string) => void
  colorScale: ColorScale
  showTooltips: boolean
  showChoropleth: boolean
  showCentroids: boolean
  /** Optional data overlays. */
  showRivers: boolean
  showPlants: boolean
  showGrid: boolean
  showBasins: boolean
  /** Warm dark theme variant for the basemap tiles and polygon strokes. */
  isDarkMode: boolean
  /** What the values measure; tooltips format through it. */
  measure: MeasureSpec
  /** Ranks, shares and the domain for the year on the map. */
  model: RegionModel | null
  /** Year on the map, for "no data for 1971" copy. */
  year: number
  /** Regions pinned for comparison: dashed accent outline. */
  comparisonRegions: string[]
  /** Quantile class lower bounds; null shades linearly between min and max. */
  colorBreaks: number[] | null
  /** Shell layout (sidebar) — toggling must trigger Leaflet size invalidation. */
  sidebarOpen: boolean
  /** Theme accent (Leaflet stroke/fill cannot use CSS variables reliably). */
  accentColor?: string
  /**
   * Map playback is driving `data` via per-frame interpolation. When true,
   * hover tooltips round the numeric value before formatting so the readout
   * counts in whole-integer steps instead of flickering fractional digits —
   * matches the roundWhileActive policy in legend + rankings.
   */
  mapPlaybackActive?: boolean
  /** User-selected canvas placement; fit is applied only for layout events or Reset. */
  viewportPlacement: MapViewportPlacement
  rankingsVisible: boolean
  railVisible: boolean
  selectionVisible: boolean
}

/** Generic boundary feature; the property set depends on the level. */
interface RegionProperties {
  name?: string
  /** City (LG) features carry their parent district + province for inheritance. */
  district?: string
  province?: string
}

type RegionFeature = Feature<Geometry, RegionProperties>

type PendingTooltipMove =
  | { kind: 'region'; featureKey: string; x: number; y: number }
  | { kind: 'centroid'; districtName: string; x: number; y: number }

const SRI_LANKA_CENTER: [number, number] = [7.8731, 80.7718]
const DEFAULT_ZOOM = 8
/**
 * A generous water margin keeps the map island-focused without a hard edge.
 * It must be wider than any fitted view: when the view is wider than these
 * bounds Leaflet locks the centre, which cancelled the framing offset and
 * slid the island back under the rankings panel.
 */
const SRI_LANKA_BOUNDS: L.LatLngBoundsExpression = [[0.5, 71.5], [15.5, 90]]
const SRI_LANKA_FIT_BOUNDS: L.LatLngBoundsExpression = [[5.88, 79.52], [9.98, 82.02]]
const PUBLIC_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

function getColorForValue(value: number, scale: ColorScale, breaks: number[] | null = null): string {
  const { min, max, colors } = scale
  if (breaks && breaks.length > 0) return classColor(classOf(value, breaks), breaks.length + 1, colors)
  if (max === min) return colors[0]

  // Clamp to [0, 1] so values outside the current scale (e.g. a stale scale
  // after a metric switch, or values below `min`) can't produce a negative
  // or out-of-range index into `colors`.
  const raw = (value - min) / (max - min)
  const normalized = Math.max(0, Math.min(1, raw))
  const index = Math.min(Math.floor(normalized * colors.length), colors.length - 1)
  return colors[index]
}

function getNormalizedValue(value: number, scale: ColorScale): number {
  const { min, max } = scale
  if (max === min) {
    return value > 0 ? 1 : 0
  }

  return Math.max(0, Math.min(1, (value - min) / (max - min)))
}

/** Hover shading uses theme accent; Leaflet needs hex + fillOpacity (not CSS vars). */
function accentHoverStyle(accentColor: string, showChoropleth: boolean): Pick<PathOptions, 'fillColor' | 'fillOpacity'> {
  if (showChoropleth) {
    return { fillColor: accentColor, fillOpacity: 0.48 }
  }
  return { fillColor: accentColor, fillOpacity: 0.2 }
}

function isPolygonGeometry(geometry: Geometry): geometry is Polygon | MultiPolygon {
  return geometry.type === 'Polygon' || geometry.type === 'MultiPolygon'
}

/**
 * Area-weighted centroid via turf.centerOfMass — handles MultiPolygon
 * correctly and is not biased by dense coastline vertices the way a
 * naive vertex-average is. Returns [lat, lng] (Leaflet order).
 */
function getCentroid(feature: Feature<Polygon | MultiPolygon, RegionProperties>): [number, number] {
  const point = centerOfMass(feature)
  const [lng, lat] = point.geometry.coordinates
  return [lat, lng]
}

interface DistrictPointDatum {
  districtName: string
  value: number
  normalized: number
  centroid: [number, number]
}

interface HoverTooltipState {
  /** Marker hover vs polygon. */
  centroid: boolean
  provinceName: string | null
  districtName: string | null
  cityName: string | null
  /** One level down: districts within a hovered province, or cities within a hovered district. */
  breakdown: { label: string; items: string[] } | null
  formattedValue: string | null
  /** "3rd of 25 districts · 11.4% of total" for the region the value belongs to. */
  context: string | null
  /** Value inherited from a parent region (cities painted with their district's value). */
  inherited: string | null
  x: number
  y: number
}

/** Reserved width/height for floating tooltip clamp vs map container. */
const TOOLTIP_MAX_W = 334
const TOOLTIP_MAX_H = 216
const TOOLTIP_CURSOR_OFFSET = { x: 14, y: 12 }


/**
 * Handles the edge-province hover reset problem: when the mouse leaves the map container
 * entirely (e.g. over a coastal/edge district), the feature-level mouseout may never fire.
 * This component listens on the DOM container's `mouseleave` event and resets all styles.
 */
interface MapEdgeResetProps {
  geoJsonRef: MutableRefObject<L.GeoJSON | null>
  lastHoveredRef: MutableRefObject<L.Layer | null>
  onClearTooltip: () => void
}

/**
 * Leaflet measures its container once; when the app shell resizes (e.g. sidebar
 * expand/collapse), tiles can leave a blank strip until `invalidateSize()` runs.
 * ResizeObserver catches layout changes; timed invalidates cover Framer Motion springs.
 */
function MapLayoutInvalidate({ layoutEpoch }: { layoutEpoch: string }) {
  const map = useMap()
  const zoomingRef = useRef(false)

  useEffect(() => {
    const refresh = () => {
      if (!zoomingRef.current) map.invalidateSize({ animate: false, pan: false })
    }
    const frame = requestAnimationFrame(refresh)
    const settle = window.setTimeout(refresh, 360)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(settle)
    }
  }, [layoutEpoch, map, zoomingRef])

  useEffect(() => {
    const container = map.getContainer()
    const el = container.parentElement
    if (!el) return
    let frame = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!zoomingRef.current) map.invalidateSize({ animate: false, pan: false })
      })
    })
    ro.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
    }
  }, [map, zoomingRef])

  useEffect(() => {
    const onZoomStart = () => { zoomingRef.current = true }
    const onZoomEnd = () => { zoomingRef.current = false }
    map.on('zoomstart', onZoomStart)
    map.on('zoomend', onZoomEnd)
    return () => {
      map.off('zoomstart', onZoomStart)
      map.off('zoomend', onZoomEnd)
    }
  }, [map])

  return null
}

const OVERLAY_GAP = 12
const MAP_EDGE_PX = 20

/**
 * Measure the overlays as rendered so the fitted island clears them exactly:
 * the rankings panel on the left, the selection readout on the right, the
 * legend above (only on narrow canvases, where it would reach the coast) and
 * the timeline card below.
 */
function topInset(rects: Array<DOMRect | null>, box: DOMRect): { top?: number } {
  const bottoms = rects.filter((r): r is DOMRect => r !== null).map((r) => r.bottom - box.top - MAP_EDGE_PX + 4)
  return bottoms.length ? { top: Math.max(0, ...bottoms) } : {}
}

function measureOverlays(container: HTMLElement): MapSafeViewport['measured'] {
  const canvas = container.closest<HTMLElement>('#main-content')
  if (!canvas) return undefined
  const box = container.getBoundingClientRect()
  const rectOf = (role: string) => {
    const el = canvas.querySelector<HTMLElement>(`[data-map-overlay-role="${role}"]`)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0 ? r : null
  }
  const rankings = rectOf('rankings')
  const selection = rectOf('selection')
  const legend = rectOf('legend')
  const timeline = rectOf('timeline')
  return {
    ...(rankings ? { rankings: Math.max(0, rankings.right - box.left - MAP_EDGE_PX + OVERLAY_GAP) } : {}),
    right: selection ? Math.max(0, box.right - selection.left - MAP_EDGE_PX + OVERLAY_GAP) : 0,
    // Above the island: the legend on narrow canvases, and on handsets the
    // rankings card (there it sits over the north, not beside the island).
    // The phone selection readout docks inside the timeline band below.
    // "Handset" follows the window, as the overlays' own breakpoints do; the
    // map itself is narrower than 768px on a tablet with the inspector open.
    ...topInset([legend && box.width < 900 ? legend : null, rankings && window.innerWidth < 768 ? rankings : null], box),
    ...(timeline ? { timeline: Math.max(0, box.bottom - timeline.top - MAP_EDGE_PX + OVERLAY_GAP) } : {}),
  }
}

/**
 * The one framing route for mount, reset and structural layout changes. It is
 * deliberately independent from data/year/playback changes so analyst pan and
 * zoom remain authoritative during normal analysis.
 */
function SriLankaViewport({
  placement,
  rankingsVisible,
  railVisible,
  selectionVisible,
  resetEpoch,
}: {
  placement: MapViewportPlacement
  rankingsVisible: boolean
  railVisible: boolean
  selectionVisible: boolean
  resetEpoch: number
}) {
  const map = useMap()

  const fit = useCallback(() => {
    const size = map.getSize()
    // Layout mode follows the window (the overlays' breakpoints), not the
    // map's own width, which is narrow at tablet sizes with the inspector open.
    const windowWidth = typeof window === 'undefined' ? size.x : window.innerWidth
    const viewport: MapSafeViewport = {
      width: size.x,
      height: size.y,
      mode: windowWidth < 768 ? 'mobile' : windowWidth < 1100 ? 'tablet' : 'desktop',
      rankingsVisible,
      legendVisible: size.x >= 480,
      selectionVisible,
      timelineVisible: true,
      railVisible,
      measured: measureOverlays(map.getContainer()),
    }
    const insets = calculateMapSafeInsets(placement, viewport)
    const canvasFraction = (size.x + insets.left - insets.right) / (size.x * 2)
    const container = map.getContainer()
    container.dataset.mapFramePlacement = placement
    container.dataset.mapFrameX = canvasFraction.toFixed(4)
    container.dataset.mapInsets = `${insets.top} ${insets.right} ${insets.bottom} ${insets.left}`
    map.fitBounds(SRI_LANKA_FIT_BOUNDS, {
      animate: false,
      paddingTopLeft: [insets.left, insets.top],
      paddingBottomRight: [insets.right, insets.bottom],
    })
  }, [map, placement, rankingsVisible, railVisible, selectionVisible])

  useEffect(() => {
    const frame = requestAnimationFrame(fit)
    const settle = window.setTimeout(fit, 360)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(settle)
    }
  // Structural changes and explicit reset only; never bind to data/playback.
  }, [fit, resetEpoch])

  useEffect(() => {
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    observer.observe(map.getContainer())
    // Refit when an overlay changes size (rankings collapse, timeline wraps).
    const canvas = map.getContainer().closest('#main-content')
    canvas?.querySelectorAll('[data-map-overlay-role="rankings"], [data-map-overlay-role="timeline"], [data-map-overlay-role="selection"]')
      .forEach((el) => observer.observe(el))
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [fit, map])

  return null
}

function MapEdgeReset({ geoJsonRef, lastHoveredRef, onClearTooltip }: MapEdgeResetProps) {
  const map = useMap()

  useEffect(() => {
    const container = map.getContainer()

    const handleMouseLeave = () => {
      if (lastHoveredRef.current && geoJsonRef.current) {
        try {
          geoJsonRef.current.resetStyle(lastHoveredRef.current as L.Path)
        } catch {
          // layer may have been removed; safe to ignore
        }
        // eslint-disable-next-line no-param-reassign
        lastHoveredRef.current = null
      }
      onClearTooltip()
    }

    container.addEventListener('mouseleave', handleMouseLeave)
    return () => container.removeEventListener('mouseleave', handleMouseLeave)
  }, [map, geoJsonRef, lastHoveredRef, onClearTooltip])

  return null
}

export default function SriLankaMap({
  data,
  datasetLevel,
  renderLevel,
  selectedDistrict,
  selectedProvince,
  onDistrictSelect,
  onProvinceSelect,
  colorScale,
  showTooltips,
  showChoropleth,
  showCentroids,
  showRivers,
  showPlants,
  showGrid,
  showBasins,
  isDarkMode,
  measure,
  model,
  year,
  comparisonRegions,
  colorBreaks,
  sidebarOpen,
  accentColor: accentColorProp,
  mapPlaybackActive = false,
  viewportPlacement,
  rankingsVisible,
  railVisible,
  selectionVisible,
}: SriLankaMapProps) {
  const accentColor = accentColorProp ?? getAccentPreset(DEFAULT_ACCENT_ID).main
  /**
   * Region-shading ramp is authored dim→luminous for the dark desk. In the
   * light register it's reversed (high = dark) so high values stay high-contrast
   * on cream. Normalization (min/max) is unaffected — only the color lookup flips.
   */
  const rampScale = useMemo(
    () => (isDarkMode ? colorScale : { ...colorScale, colors: [...colorScale.colors].reverse() }),
    [colorScale, isDarkMode],
  )
  /**
   * Tooltip formatter — matches the integer-during-play / exact-on-settle policy
   * used by MapColorLegend and RankingsChart. Reference is stable inside the
   * event handler closure via the prop read on each render; handlers are rebuilt
   * per render so the latest `mapPlaybackActive` is always in scope.
   */
  const formatTooltipValue = (value: number | undefined): string | null => {
    if (value === undefined || !Number.isFinite(value)) return null
    return formatValue(value, measure, 'tooltip', { domain: model?.domain })
  }
  /** Rank and share of the region a value belongs to (the province for provincial data). */
  const describeRegion = (regionName: string | null): string | null => {
    if (!regionName || !model || mapPlaybackActive) return null
    const row = model.byName.get(regionName.toLowerCase())
    if (!row) return null
    const noun = model.level === 'province' ? 'provinces' : 'districts'
    const share = row.share !== null ? ` · ${formatShare(row.share)} of total` : ''
    return `${formatRank(row.rank, model.count)} ${noun}${share}`
  }
  // One persistent slot per boundary level. Loading into separate states (rather
  // than overwriting a single one on every level switch) is what keeps the layer
  // from briefly painting one level's geometry under another level's value lookup
  // — react-leaflet does not re-read the `data` prop after mount, so the active
  // slot must already hold the right geometry when the keyed layer remounts.
  const [provinceGeojson, setProvinceGeojson] = useState<FeatureCollection<Geometry, RegionProperties> | null>(null)
  const [districtGeojson, setDistrictGeojson] = useState<FeatureCollection<Geometry, RegionProperties> | null>(null)
  const [cityGeojson, setCityGeojson] = useState<FeatureCollection<Geometry, RegionProperties> | null>(null)
  const [cityGeojsonLoading, setCityGeojsonLoading] = useState(false)
  const [cityBreakdownRequested, setCityBreakdownRequested] = useState(false)
  const [hoverTooltip, setHoverTooltip] = useState<HoverTooltipState | null>(null)
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null)
  const [viewportResetEpoch, setViewportResetEpoch] = useState(0)

  const geoJsonRef = useRef<L.GeoJSON | null>(null)
  const lastHoveredRef = useRef<L.Layer | null>(null)
  /** When set, centroid marker owns the tooltip; polygon hover must not overwrite it. */
  const centroidHoverRef = useRef<string | null>(null)
  const citiesByDistrictRef = useRef<Map<string, string[]>>(new Map())
  const pendingTooltipMoveRef = useRef<PendingTooltipMove | null>(null)
  const tooltipMoveFrameRef = useRef<number | null>(null)

  const flushTooltipMove = () => {
    tooltipMoveFrameRef.current = null
    const pending = pendingTooltipMoveRef.current
    pendingTooltipMoveRef.current = null
    if (!pending) return

    setHoverTooltip((previous) => {
      if (!previous) return previous
      const matches = pending.kind === 'region'
        ? !previous.centroid
          && `${previous.provinceName ?? ''}|${previous.districtName ?? ''}|${previous.cityName ?? ''}` === pending.featureKey
        : previous.centroid && previous.districtName === pending.districtName
      if (!matches || (previous.x === pending.x && previous.y === pending.y)) return previous
      return { ...previous, x: pending.x, y: pending.y }
    })
  }

  const queueTooltipMove = (next: PendingTooltipMove) => {
    pendingTooltipMoveRef.current = next
    if (tooltipMoveFrameRef.current === null) {
      tooltipMoveFrameRef.current = requestAnimationFrame(flushTooltipMove)
    }
  }

  useEffect(() => () => {
    if (tooltipMoveFrameRef.current !== null) cancelAnimationFrame(tooltipMoveFrameRef.current)
  }, [])

  /**
   * The choropleth GeoJSON layer is intentionally NOT remounted on every
   * playback frame (key only changes on shape-affecting state — see
   * `geoJsonKey` below). That means `onEachFeature` captures its closure
   * exactly once per mount, so hover handlers must read fresh data /
   * color scale / accent through refs rather than captured variables.
   */
  const districtDataMapRef = useRef(new Map<string, number>())
  const provinceDataMapRef = useRef(new Map<string, number>())
  const accentColorRef = useRef(accentColor)
  const showTooltipsRef = useRef(showTooltips)
  const showChoroplethRef = useRef(showChoropleth)
  const formatTooltipValueRef = useRef<(value: number | undefined) => string | null>(() => null)
  const describeRegionRef = useRef<(regionName: string | null) => string | null>(() => null)

  const isProvinceData = datasetLevel === 'province'

  useEffect(() => {
    if (!showTooltips) {
      centroidHoverRef.current = null
      setHoverTooltip(null)
    }
  }, [showTooltips])

  // Each boundary geojson loads the first time it's needed and is then kept.
  // Province outlines: only when painting provinces.
  useEffect(() => {
    if (renderLevel !== 'province' || provinceGeojson) return
    let cancelled = false
    void fetch(`${PUBLIC_BASE_PATH}/data/sri-lanka-provinces.geojson`)
      .then((res) => res.json() as Promise<FeatureCollection<Geometry, RegionProperties>>)
      .then((collection) => { if (!cancelled) setProvinceGeojson(collection) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [renderLevel, provinceGeojson])

  // District outlines: when painting districts or for the centroid markers.
  useEffect(() => {
    if (!(renderLevel === 'district' || showCentroids) || districtGeojson) return
    let cancelled = false
    void fetch(`${PUBLIC_BASE_PATH}/data/sri-lanka-districts.geojson`)
      .then((res) => res.json() as Promise<FeatureCollection<Geometry, RegionProperties>>)
      .then((collection) => { if (!cancelled) setDistrictGeojson(collection) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [renderLevel, showCentroids, districtGeojson])

  // City outlines are the largest boundary layer. Defer their transfer until
  // city view is entered, or until a district hover requests its city breakdown.
  useEffect(() => {
    if (!(renderLevel === 'city' || cityBreakdownRequested) || cityGeojson) return
    let cancelled = false
    setCityGeojsonLoading(true)
    void fetch(`${PUBLIC_BASE_PATH}/data/sri-lanka-cities.geojson`)
      .then((res) => res.json() as Promise<FeatureCollection<Geometry, RegionProperties>>)
      .then((collection) => { if (!cancelled) setCityGeojson(collection) })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setCityGeojsonLoading(false) })
    return () => { cancelled = true }
  }, [renderLevel, cityBreakdownRequested, cityGeojson])

  const activeChoroplethGeojson = renderLevel === 'province'
    ? provinceGeojson
    : renderLevel === 'district'
      ? districtGeojson
      : cityGeojson
  /** District outlines back the centroid markers; cities back the breakdown. */
  const districtFeatureSource = districtGeojson
  const cityFeatureSource = cityGeojson

  const districtDataMap = useMemo(() => {
    const map = new Map<string, number>()
    data.forEach((row) => {
      map.set(row.name.toLowerCase(), row.value)
    })
    return map
  }, [data])

  const provinceDataMap = useMemo(() => {
    const map = new Map<string, number>()
    if (!isProvinceData) return map
    for (const row of data) {
      const provinceLabel =
        typeof row.originalName === 'string' && row.originalName
          ? row.originalName
          : DISTRICT_TO_PROVINCE[row.name]
      if (provinceLabel) {
        map.set(provinceLabel.toLowerCase(), row.value)
      }
    }
    return map
  }, [data, isProvinceData])

  /** district (lowercased) → constituent city names, for the district-hover breakdown. */
  const citiesByDistrict = useMemo(() => {
    const map = new Map<string, string[]>()
    if (!cityFeatureSource) return map
    for (const feature of cityFeatureSource.features) {
      const district = feature.properties?.district
      const name = feature.properties?.name
      if (!district || !name) continue
      const key = district.toLowerCase()
      const list = map.get(key)
      if (list) list.push(name)
      else map.set(key, [name])
    }
    map.forEach((list) => list.sort((a, b) => a.localeCompare(b)))
    return map
  }, [cityFeatureSource])

  useEffect(() => {
    citiesByDistrictRef.current = citiesByDistrict
  }, [citiesByDistrict])

  // Keep refs in sync so GeoJSON event handlers (attached once per layer
  // mount via onEachFeature) always read current values without needing
  // the entire GeoJSON layer to remount.
  useEffect(() => {
    districtDataMapRef.current = districtDataMap
  }, [districtDataMap])
  useEffect(() => {
    provinceDataMapRef.current = provinceDataMap
  }, [provinceDataMap])
  useEffect(() => {
    accentColorRef.current = accentColor
  }, [accentColor])
  useEffect(() => {
    showTooltipsRef.current = showTooltips
  }, [showTooltips])
  useEffect(() => {
    showChoroplethRef.current = showChoropleth
  }, [showChoropleth])
  useEffect(() => {
    formatTooltipValueRef.current = formatTooltipValue
    describeRegionRef.current = describeRegion
  })

  /** A feature's value: province lookup, or parent-district lookup for cities. Undefined = no data. */
  const valueForProps = (props: RegionProperties | undefined): number | undefined => {
    if (renderLevel === 'province') {
      return provinceDataMapRef.current.get((props?.name ?? '').toLowerCase())
    }
    if (renderLevel === 'city') {
      return districtDataMapRef.current.get((props?.district ?? '').toLowerCase())
    }
    return districtDataMapRef.current.get((props?.name ?? '').toLowerCase())
  }

  const districtPoints = useMemo<DistrictPointDatum[]>(() => {
    if (!districtFeatureSource || !showCentroids) {
      return []
    }

    return districtFeatureSource.features.flatMap((feature) => {
      const { geometry } = feature

      if (!isPolygonGeometry(geometry)) {
        return []
      }

      const polygonFeature: Feature<Polygon | MultiPolygon, RegionProperties> = {
        ...feature,
        geometry,
      }

      const districtName = feature.properties?.name ?? ''
      const value = districtDataMap.get(districtName.toLowerCase())

      if (value === undefined) {
        return []
      }

      return [{
        districtName,
        value,
        normalized: getNormalizedValue(value, colorScale),
        centroid: getCentroid(polygonFeature),
      }]
    })
  }, [colorScale, districtDataMap, districtFeatureSource, showCentroids])

  const polygonStyle = useMemo(() => {
    // Mirrors --no-data / --no-data-stroke; Leaflet's canvas cannot read CSS vars.
    const noDataFill = isDarkMode ? '#1b211d' : '#ece5d8'
    const noDataStroke = isDarkMode ? '#4a534a' : '#b9ae98'
    const sepStroke = isDarkMode ? '#0f1311' : '#fdfbf6'
    const compared = new Set(comparisonRegions.map((r) => r.toLowerCase()))
    const hasLayer = districtDataMap.size > 0
    const valueFor = (props: RegionProperties): number | undefined => {
      if (renderLevel === 'province') return provinceDataMap.get((props.name ?? '').toLowerCase())
      if (renderLevel === 'city') return districtDataMap.get((props.district ?? '').toLowerCase())
      return districtDataMap.get((props.name ?? '').toLowerCase())
    }
    const regionKeyFor = (props: RegionProperties): string => (
      (renderLevel === 'city' ? props.district ?? '' : props.name ?? '').toLowerCase()
    )
    const isSelectedFor = (props: RegionProperties): boolean => {
      if (renderLevel === 'province') return selectedProvince?.toLowerCase() === (props.name ?? '').toLowerCase()
      if (renderLevel === 'city') return Boolean(selectedDistrict) && selectedDistrict?.toLowerCase() === (props.district ?? '').toLowerCase()
      return selectedDistrict?.toLowerCase() === (props.name ?? '').toLowerCase()
    }
    // Cities are small and numerous — a hairline keeps them legible without choking the fill.
    const baseWeight = renderLevel === 'city' ? 0.6 : 1
    return (feature: RegionFeature | undefined): PathOptions => {
      if (!feature) {
        return { fillColor: noDataFill, fillOpacity: 0.5, color: noDataStroke, weight: baseWeight }
      }
      const props = feature.properties ?? {}
      const value = valueFor(props)
      const isSelected = isSelectedFor(props)
      const isCompared = !isSelected && compared.has(regionKeyFor(props))
      // Selection reads by stroke weight as well as colour; comparison is dashed.
      const emphasis: PathOptions = isSelected
        ? { color: accentColor, weight: 3, dashArray: undefined, opacity: 1 }
        : isCompared
          ? { color: accentColor, weight: 2, dashArray: '5 4', opacity: 0.95 }
          : {}

      if (!showChoropleth) {
        return {
          fillColor: 'transparent',
          fillOpacity: 0,
          color: noDataStroke,
          weight: baseWeight,
          opacity: 0.7,
          ...emphasis,
        }
      }

      if (value === undefined) {
        return {
          fillColor: noDataFill,
          fillOpacity: 0.9,
          color: noDataStroke,
          weight: baseWeight,
          // Dashed only when a layer is loaded and this region is missing from it.
          dashArray: hasLayer ? '3 3' : undefined,
          ...emphasis,
        }
      }

      return {
        fillColor: getColorForValue(value, rampScale, colorBreaks),
        fillOpacity: isSelected ? 0.94 : 0.84,
        color: sepStroke,
        weight: baseWeight,
        dashArray: undefined,
        ...emphasis,
      }
    }
  }, [accentColor, rampScale, districtDataMap, provinceDataMap, renderLevel, isDarkMode, selectedDistrict, selectedProvince, showChoropleth, comparisonRegions, colorBreaks])

  const clearTooltip = () => {
    centroidHoverRef.current = null
    setHoverTooltip(null)
  }

  /** Province / district / city labels for a feature at the active level. */
  const labelsForProps = (props: RegionProperties): { province: string | null; district: string | null; city: string | null } => {
    if (renderLevel === 'province') {
      return { province: props.name ?? null, district: null, city: null }
    }
    if (renderLevel === 'city') {
      return { province: props.province ?? null, district: props.district ?? null, city: props.name ?? null }
    }
    const district = props.name ?? null
    return { province: district ? DISTRICT_TO_PROVINCE[district] ?? null : null, district, city: null }
  }

  const clampPoint = (event: LeafletMouseEvent): { x: number; y: number } => {
    const mapSize = event.target._map?.getSize()
    return {
      x: mapSize ? Math.min(event.containerPoint.x, Math.max(0, mapSize.x - TOOLTIP_MAX_W)) : event.containerPoint.x,
      y: mapSize ? Math.min(event.containerPoint.y, Math.max(0, mapSize.y - TOOLTIP_MAX_H)) : event.containerPoint.y,
    }
  }

  const onEachRegionFeature = (feature: RegionFeature, layer: Layer) => {
    const props = feature.properties ?? {}
    const labels = labelsForProps(props)
    /** Stable identity for this feature, so mouseout only clears its own tooltip. */
    const featureKey = `${labels.province ?? ''}|${labels.district ?? ''}|${labels.city ?? ''}`

    const selectRegion = () => {
      if (renderLevel === 'province') {
        if (labels.province) onProvinceSelect(labels.province)
      } else if (labels.district) {
        onDistrictSelect(labels.district)
      }
    }

    layer.on({
      click: (e: LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e)
        selectRegion()
      },
      mouseover: (event: LeafletMouseEvent) => {
        const target = event.target as L.Path

        if (lastHoveredRef.current && lastHoveredRef.current !== target && geoJsonRef.current) {
          try {
            geoJsonRef.current.resetStyle(lastHoveredRef.current as L.Path)
          } catch {
            // safe to ignore if layer was removed
          }
        }
        lastHoveredRef.current = target

        const currentAccent = accentColorRef.current
        target.setStyle({
          weight: 2.5,
          color: currentAccent,
          ...accentHoverStyle(currentAccent, showChoroplethRef.current),
        })
        target.bringToFront()

        if (showTooltipsRef.current && !centroidHoverRef.current) {
          const value = valueForProps(props)
          const { x, y } = clampPoint(event)
          // One level down: a province lists its districts; a district lists its cities.
          let breakdown: { label: string; items: string[] } | null = null
          if (renderLevel === 'province' && labels.province) {
            const districts = PROVINCE_TO_DISTRICTS[labels.province] ?? []
            if (districts.length) breakdown = { label: 'Districts', items: districts }
          } else if (renderLevel === 'district' && labels.district) {
            if (!cityGeojson) setCityBreakdownRequested(true)
            const cities = citiesByDistrictRef.current.get(labels.district.toLowerCase()) ?? []
            if (cities.length) breakdown = { label: 'Cities', items: cities }
          }
          const owner = renderLevel === 'province' ? labels.province : labels.district
          setHoverTooltip({
            centroid: false,
            provinceName: labels.province,
            districtName: labels.district,
            cityName: labels.city,
            breakdown,
            formattedValue: formatTooltipValueRef.current(value),
            context: describeRegionRef.current(owner),
            inherited: renderLevel === 'city' && value !== undefined ? `${labels.district ?? 'District'} value` : null,
            x,
            y,
          })
        }
      },
      mousemove: (event: LeafletMouseEvent) => {
        if (!showTooltipsRef.current) return
        const { x, y } = clampPoint(event)
        queueTooltipMove({ kind: 'region', featureKey, x, y })
      },
      mouseout: (event: LeafletMouseEvent) => {
        const target = event.target as L.Path
        if (geoJsonRef.current) {
          geoJsonRef.current.resetStyle(target)
        }
        if (lastHoveredRef.current === target) {
          lastHoveredRef.current = null
        }
        setHoverTooltip((prev) => {
          if (!prev || prev.centroid) return prev
          const prevKey = `${prev.provinceName ?? ''}|${prev.districtName ?? ''}|${prev.cityName ?? ''}`
          return prevKey === featureKey ? null : prev
        })
      },
    })
  }

  /**
   * Only remount the GeoJSON layer when the layer *shape* changes (paint level,
   * choropleth/tooltips on/off, base theme). Per-frame value updates during
   * playback flow through `setStyle()` in the effect below, avoiding a full
   * teardown + recreate (with all event handlers) every ~80ms.
   */
  const geoJsonKey = `${renderLevel}-${showTooltips}-${showChoropleth}-${isDarkMode ? 'dark' : 'light'}`

  useEffect(() => {
    const layer = geoJsonRef.current
    if (!layer) return
    const styleFn = polygonStyle as unknown as StyleFunction
    applyGeoJsonStyle(layer, styleFn)
  }, [polygonStyle, data, colorScale, accentColor, selectedDistrict, selectedProvince, comparisonRegions])

  return (
    <div className="relative h-full w-full">
      <MapContainer
        center={SRI_LANKA_CENTER}
        zoom={DEFAULT_ZOOM}
        // A lower floor lets the full coastline remain visible in short or
        // portrait panels; maxBounds still prevents navigation beyond Sri Lanka.
        minZoom={6}
        maxZoom={14}
        maxBounds={SRI_LANKA_BOUNDS}
        // A soft edge avoids the abrupt snap-back when exploring coastal water.
        maxBoundsViscosity={0.2}
        zoomControl={false}
        attributionControl={false}
        worldCopyJump={false}
        zoomAnimation={false}
        fadeAnimation={false}
        markerZoomAnimation={false}
        /* Canvas renderer: the whole choropleth paints to one canvas instead of
           ~25 SVG <path>s, so pan/zoom no longer repaints every polygon (the
           source of the jerky feel). Hover setStyle still works on canvas. */
        preferCanvas
        /* Half-step zoom + a less twitchy wheel make zooming feel continuous
           rather than snapping a full level per notch. */
        zoomSnap={0.25}
        zoomDelta={0.5}
        wheelPxPerZoomLevel={140}
        wheelDebounceTime={30}
        ref={setMapInstance}
        style={{ height: '100%', width: '100%' }}
        className="sri-lanka-map rounded-lg"
      >
        <ZoomControl position="bottomright" />
        <MapLayoutInvalidate layoutEpoch={`${sidebarOpen}-${rankingsVisible}-${railVisible}`} />
        <SriLankaViewport
          placement={viewportPlacement}
          rankingsVisible={rankingsVisible}
          railVisible={railVisible}
          selectionVisible={selectionVisible}
          resetEpoch={viewportResetEpoch}
        />

        {activeChoroplethGeojson && (
          <GeoJSON
            key={geoJsonKey}
            data={activeChoroplethGeojson}
            style={polygonStyle as (f: Feature<Geometry, Record<string, unknown>> | undefined) => PathOptions}
            onEachFeature={onEachRegionFeature as (f: Feature<Geometry, Record<string, unknown>>, l: Layer) => void}
            ref={(ref) => { geoJsonRef.current = ref }}
          />
        )}

        <MapEdgeReset
          geoJsonRef={geoJsonRef}
          lastHoveredRef={lastHoveredRef}
          onClearTooltip={clearTooltip}
        />

        <MapDataLayers
          showRivers={showRivers}
          showPlants={showPlants}
          showGrid={showGrid}
          showBasins={showBasins}
          isDark={isDarkMode}
        />

        {showCentroids && districtPoints.map(({ centroid, districtName, normalized, value }) => {
          const provinceName = DISTRICT_TO_PROVINCE[districtName] ?? 'Unknown Province'
          const isSelected = isProvinceData
            ? selectedProvince?.toLowerCase() === provinceName.toLowerCase()
            : selectedDistrict?.toLowerCase() === districtName.toLowerCase()

          return (
            <CircleMarker
              key={`point-${districtName}`}
              center={centroid}
              /** Above overlayPane GeoJSON so province `bringToFront()` does not block centroid hit-testing. */
              pane="markerPane"
              radius={Math.max(6, Math.min(32, (normalized * 26) + 6))}
              pathOptions={{
                color: isSelected ? accentColor : '#fdfbf6',
                weight: isSelected ? 3 : 1.5,
                fillColor: getColorForValue(value, rampScale, colorBreaks),
                fillOpacity: 0.85,
              }}
              eventHandlers={{
                click: () => {
                  if (isProvinceData) {
                    onProvinceSelect(provinceName)
                  } else {
                    onDistrictSelect(districtName)
                  }
                },
                mouseover: (e: LeafletMouseEvent) => {
                  centroidHoverRef.current = districtName
                  if (!showTooltips) {
                    return
                  }
                  const valueAtPoint = districtDataMap.get(districtName.toLowerCase())
                  const mapSize = e.target._map?.getSize()
                  const nextX = mapSize ? Math.min(e.containerPoint.x, Math.max(0, mapSize.x - TOOLTIP_MAX_W)) : e.containerPoint.x
                  const nextY = mapSize ? Math.min(e.containerPoint.y, Math.max(0, mapSize.y - TOOLTIP_MAX_H)) : e.containerPoint.y
                  setHoverTooltip({
                    centroid: true,
                    provinceName,
                    districtName,
                    cityName: null,
                    breakdown: null,
                    formattedValue: formatTooltipValue(valueAtPoint),
                    context: describeRegion(isProvinceData ? provinceName : districtName),
                    inherited: null,
                    x: nextX,
                    y: nextY,
                  })
                },
                mousemove: (e: LeafletMouseEvent) => {
                  if (!showTooltips) {
                    return
                  }
                  const mapSize = e.target._map?.getSize()
                  const x = mapSize ? Math.min(e.containerPoint.x, Math.max(0, mapSize.x - TOOLTIP_MAX_W)) : e.containerPoint.x
                  const y = mapSize ? Math.min(e.containerPoint.y, Math.max(0, mapSize.y - TOOLTIP_MAX_H)) : e.containerPoint.y
                  queueTooltipMove({ kind: 'centroid', districtName, x, y })
                },
                mouseout: () => {
                  centroidHoverRef.current = null
                  setHoverTooltip((prev) => (prev?.districtName === districtName && prev.centroid ? null : prev))
                },
              }}
            />
          )
        })}
      </MapContainer>

      {renderLevel === 'city' && cityGeojsonLoading && !cityGeojson && (
        <div
          role="status"
          className="pointer-events-none absolute inset-0 z-[var(--layer-map-overlay)] flex items-center justify-center bg-canvas/30 backdrop-blur-[1px]"
        >
          <span className="rounded-md border border-[var(--border)] bg-surface/95 px-3 py-2 text-[11px] font-semibold text-[var(--ink-2)] shadow-[var(--shadow-md)]">
            Loading city boundaries…
          </span>
        </div>
      )}

      {mapInstance && (
        <button
          type="button"
          onClick={() => setViewportResetEpoch((epoch) => epoch + 1)}
          aria-label="Reset map framing"
          title="Reset map framing"
          data-map-overlay-role="recenter"
          className="absolute bottom-[calc(var(--map-timeline-clearance)+0.75rem)] right-[calc(var(--map-rail-clearance)+0.75rem)] z-[var(--layer-map-control)] flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border-2)] bg-[var(--surface)] text-[var(--ink-2)] shadow-[var(--shadow-md)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
        >
          <FilterCenterFocusIcon sx={{ fontSize: 18 }} />
        </button>
      )}

      {showTooltips && hoverTooltip && (
        <div
          data-testid="map-tooltip"
          role="tooltip"
          className="pointer-events-none absolute z-[var(--layer-map-tooltip)] max-w-[min(320px,calc(100vw-32px))] overflow-hidden rounded-lg border border-[var(--border-2)] bg-[var(--surface)] px-3 py-2 text-[var(--ink)] shadow-[var(--shadow-md)]"
          style={{ left: hoverTooltip.x + TOOLTIP_CURSOR_OFFSET.x, top: hoverTooltip.y + TOOLTIP_CURSOR_OFFSET.y }}
        >
          <div className="text-[14px] font-semibold leading-tight">
            {hoverTooltip.cityName ?? (isProvinceData || renderLevel === 'province' ? hoverTooltip.provinceName : hoverTooltip.districtName) ?? hoverTooltip.provinceName}
          </div>
          <div className="mt-0.5 text-[11.5px] text-[var(--ink-3)]">
            {hoverTooltip.cityName
              ? [hoverTooltip.districtName, hoverTooltip.provinceName].filter(Boolean).join(' · ')
              : renderLevel === 'province' || isProvinceData
                ? (hoverTooltip.centroid && hoverTooltip.districtName ? `${hoverTooltip.districtName} district` : 'Province')
                : hoverTooltip.provinceName ?? 'District'}
          </div>
          {hoverTooltip.formattedValue ? (
            <>
              <div className="num mt-1.5 text-[15px] font-bold text-[var(--accent)]">{hoverTooltip.formattedValue}</div>
              {(hoverTooltip.inherited || hoverTooltip.context) && (
                <div className="mt-0.5 text-[11.5px] text-[var(--ink-2)]">
                  {[hoverTooltip.inherited, hoverTooltip.context].filter(Boolean).join(' · ')}
                </div>
              )}
            </>
          ) : (
            <div className="mt-1.5 text-[12px] text-[var(--ink-3)]">No data for {year}</div>
          )}
          {hoverTooltip.breakdown && hoverTooltip.breakdown.items.length > 0 && (
            <div className="mt-1.5 border-t border-[var(--border)] pt-1.5 text-[11.5px] leading-snug text-[var(--ink-2)]">
              <span className="font-semibold text-[var(--ink-3)]">{hoverTooltip.breakdown.label} ({hoverTooltip.breakdown.items.length}): </span>
              <span className="line-clamp-2">{hoverTooltip.breakdown.items.slice(0, 14).join(', ')}{hoverTooltip.breakdown.items.length > 14 ? '…' : ''}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
