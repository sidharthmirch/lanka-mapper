import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CircleMarker, GeoJSON, MapContainer, Pane, ZoomControl, useMap } from 'react-leaflet'
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon } from 'geojson'
import L from 'leaflet'
import type { Layer, LeafletMouseEvent, PathOptions, StyleFunction } from 'leaflet'
import type { MutableRefObject } from 'react'
import { centerOfMass } from '@turf/turf'
import type { MapAdminLevel, MapData, MeasureSpec } from '@/types'
import { applyGeoJsonStyle } from '@/lib/geoJsonStyleSync'
import { formatRank, formatShare, formatValue } from '@/lib/formatDataValue'
import { MAP_SELECTION, themeTokens } from '@/lib/themeTokens'
import { DISTRICT_TO_PROVINCE } from '@/lib/regionNames'
import type { RegionModel } from '@/lib/regionModel'
import { classIndexFor, symbolRadius, type Classification } from '@/lib/classify'
import { NEUTRAL_BASE, NO_DATA_STYLE, SYMBOL_STYLE } from '@/lib/mapPalette'
import { denominatorText, noDataText, type DisplayedRow } from '@/lib/displayedValues'
import type { ValueQuality } from '@/lib/qualityRegister'
import SuspectMark from '@/components/ui/SuspectMark'
import { hoverEnter, hoverLeave, useHoveredElsewhere } from '@/store/hover'
import { useAppStore } from '@/store'
import { changeColor, changeScaleMax, changeToneOf } from '@/lib/changeTone'
import type { DisplayMode, NormalizationOption } from '@/lib/normalize'
import {
  calculateMapSafeInsets,
  type MapSafeViewport,
  type MapViewportPlacement,
  type OverlayRect,
} from '@/lib/mapViewport'
import MapDataLayers from './MapDataLayers'
import { LIFT_LABEL_DELAY_MS, MAP_PANES } from '@/lib/mapPanes'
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
  /** What the displayed values measure; tooltips format through it. */
  measure: MeasureSpec
  /** The published values' measure (raw totals in tooltips and total circles). */
  rawMeasure: MeasureSpec
  /** Ranks, shares and the domain of the displayed values for the year on the map. */
  model: RegionModel | null
  /** Year on the map, for "No data for 1971" copy (the playback year while playing). */
  year: number
  /** How the map draws the dataset (useDisplayedValues). */
  display: DisplayMode
  /** The rate on screen, when normalised. */
  option: NormalizationOption | null
  /** Displayed rows by lowercased map-row name (raw value + denominator kept). */
  rowsByName: Map<string, DisplayedRow>
  /** Lowercased regions whose raw value has no denominator this year. */
  missingDenominator: Set<string>
  /** Flag / withhold from the data-quality register for a region in the year on screen. */
  qualityAt?: (region: string) => ValueQuality | null
  /** Fixed breaks over all years; null for symbols. */
  classification: Classification | null
  /** One colour per class, lowest first. */
  classColors: string[]
  /** Largest raw value over all years (symbol scale). */
  rawMax: number
  /** Largest symbol radius at the current zoom (px). */
  rMax: number
  /** Reports the map zoom so the symbol legend can draw at the true size. */
  onZoomChange?: (zoom: number) => void
  /** Regions pinned for comparison: dashed ink outline. */
  comparisonRegions: string[]
  /** Shell layout (sidebar) — toggling must trigger Leaflet size invalidation. */
  sidebarOpen: boolean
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
  /** Id of the text equivalent of the map's current state (D89). */
  describedBy?: string
}

/** Generic boundary feature; the property set depends on the level. */
interface RegionProperties {
  name?: string
  /** City (LG) features carry their parent district + province for inheritance. */
  district?: string
  province?: string
}

type RegionFeature = Feature<Geometry, RegionProperties>

/**
 * The hovered region is redrawn, lifted, in its own SVG pane above the choropleth canvas (400)
 * and the reference lines (430), below the labels (450). Copies of the lines are clipped to it
 * there (`LIFT_CLIP_ID`), so they rise with it. The base polygons are never restyled or reordered.
 */
const LIFT_PANE = MAP_PANES.lift.name
const LIFT_CLIP_ID = 'region-lift-clip'
/** Hover this long before the rest of the map softens; short moves between regions keep it. */
const DWELL_MS = 450
const DWELL_RELEASE_MS = 200

/** Mirror the lifted outlines into the clip path the line copies use, following every redraw. */
function useLiftClip(renderer: L.SVG, layers: ReadonlySet<L.GeoJSON>, version: number) {
  useEffect(() => {
    const svg = (renderer as unknown as { _container?: SVGSVGElement })._container
    if (!svg) return undefined
    let defs = svg.querySelector('defs')
    if (!defs) {
      defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs')
      svg.prepend(defs)
    }
    let clip = defs.querySelector<SVGClipPathElement>(`#${LIFT_CLIP_ID}`)
    if (!clip) {
      clip = document.createElementNS('http://www.w3.org/2000/svg', 'clipPath')
      clip.id = LIFT_CLIP_ID
      defs.append(clip)
    }
    clip.replaceChildren()
    const observers: MutationObserver[] = []
    layers.forEach((group) => {
      group.eachLayer((l: L.Layer) => {
        const source = (l as unknown as { _path?: SVGPathElement })._path
        if (!source) return
        const copy = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        const sync = () => copy.setAttribute('d', source.getAttribute('d') ?? '')
        sync()
        clip!.append(copy)
        const observer = new MutationObserver(sync)
        observer.observe(source, { attributes: true, attributeFilter: ['d'] })
        observers.push(observer)
      })
    })
    return () => {
      observers.forEach((o) => o.disconnect())
      clip?.replaceChildren()
    }
  }, [renderer, layers, version])
}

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
const SRI_LANKA_FIT_BOUNDS: L.LatLngTuple[] = [[5.88, 79.52], [9.98, 82.02]]
const PUBLIC_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

/** Class colour of a value; classes snap (no tween between classes, R5.5). */
function classColorFor(value: number, classification: Classification | null, colors: string[]): string | null {
  if (!classification || colors.length === 0) return null
  const index = classIndexFor(value, classification)
  return index === null ? null : colors[Math.min(colors.length - 1, index)]
}

const hatchCache = new Map<string, CanvasPattern | string>()

/**
 * No-data fill (R7.1): a neutral diagonal hatch, never a palette colour. The
 * map paints on Leaflet's canvas renderer, which passes `fillColor` straight
 * to `ctx.fillStyle`, so a CanvasPattern works where an SVG <pattern> would
 * not. Falls back to the flat neutral if a 2D context is unavailable.
 */
function noDataFill(dark: boolean): string {
  const s = dark ? NO_DATA_STYLE.dark : NO_DATA_STYLE.light
  const key = dark ? 'dark' : 'light'
  let fill = hatchCache.get(key)
  if (fill === undefined) {
    fill = s.fill
    try {
      const tile = document.createElement('canvas')
      tile.width = 7
      tile.height = 7
      const ctx = tile.getContext('2d')
      if (ctx) {
        ctx.fillStyle = s.fill
        ctx.fillRect(0, 0, 7, 7)
        ctx.strokeStyle = s.hatch
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.moveTo(-1, 8)
        ctx.lineTo(8, -1)
        ctx.moveTo(-1, 1)
        ctx.lineTo(1, -1)
        ctx.moveTo(6, 8)
        ctx.lineTo(8, 6)
        ctx.stroke()
        fill = ctx.createPattern(tile, 'repeat') ?? s.fill
      }
    } catch {
      fill = s.fill
    }
    hatchCache.set(key, fill)
  }
  // Leaflet's typings say string; the canvas renderer accepts any fillStyle.
  return fill as unknown as string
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

interface SymbolPointDatum {
  /** The region the circle stands for (province for provincial data). */
  regionName: string
  value: number
  radius: number
  centroid: [number, number]
}

interface HoverTooltipState {
  /** Marker hover vs polygon. */
  centroid: boolean
  provinceName: string | null
  districtName: string | null
  cityName: string | null
  /** Muted text beside the name: parent region, "Kandy value" for an inheriting city. */
  subtitle: string | null
  /** The displayed value with its unit and year. */
  value: string | null
  /** Normalised: the raw total and the denominator. */
  detail: string | null
  /** "3rd of 25 districts" (hidden during playback). */
  context: string | null
  /** Change since the chosen base year, when the reader picked one; tone is the change colour. */
  change?: { text: string; tone: string } | null
  /** Shown instead of a value: "No data for 1971", "No population estimate for 1971", or why a value is withheld. */
  empty: string | null
  /** Why the value on screen is marked suspect (data-quality register). */
  suspect: string | null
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

/**
 * Overlays the island is fitted around. Panels the reader opens on demand (map
 * layers, the generation mix, the plant legend) are left out: opening one must
 * not move the camera under the reader (it floats and can be dragged aside).
 */
const FRAMING_OVERLAYS = ['rankings', 'legend', 'selection', 'timeline'] as const
const FRAMING_SELECTOR = FRAMING_OVERLAYS.map((role) => `[data-map-overlay-role="${role}"]`).join(', ')

/** Every framing overlay as rendered, in map-container pixels. */
function measureOverlays(container: HTMLElement): OverlayRect[] | undefined {
  const canvas = container.closest<HTMLElement>('#main-content')
  if (!canvas) return undefined
  const box = container.getBoundingClientRect()
  return Array.from(canvas.querySelectorAll<HTMLElement>(FRAMING_SELECTOR))
    // A nested overlay (the phone readout inside the timeline band) is covered by its parent.
    .filter((el) => !el.parentElement?.closest(FRAMING_SELECTOR))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ left: r.left - box.left, top: r.top - box.top, right: r.right - box.left, bottom: r.bottom - box.top }))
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
    const fitBounds = L.latLngBounds(SRI_LANKA_FIT_BOUNDS)
    const sw = map.project(fitBounds.getSouthWest(), 8)
    const ne = map.project(fitBounds.getNorthEast(), 8)
    const viewport: MapSafeViewport = {
      width: size.x,
      height: size.y,
      mode: windowWidth < 768 ? 'mobile' : windowWidth < 1100 ? 'tablet' : 'desktop',
      rankingsVisible,
      legendVisible: size.x >= 480,
      selectionVisible,
      timelineVisible: true,
      railVisible,
      obstacles: measureOverlays(map.getContainer()),
      aspect: (sw.y - ne.y) / (ne.x - sw.x),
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
    // Refit when an overlay changes size (rankings collapse, legend rows, timeline wraps) and when
    // one mounts later (the legend arrives with the data), so the frame always matches what is drawn.
    const canvas = map.getContainer().closest('#main-content')
    let observed = new Set<Element>()
    /** True when an overlay mounted or unmounted since the last look. */
    const watchOverlays = (): boolean => {
      const current = new Set<Element>(canvas ? Array.from(canvas.querySelectorAll(FRAMING_SELECTOR)) : [])
      let changed = current.size !== observed.size
      current.forEach((el) => {
        if (observed.has(el)) return
        changed = true
        observer.observe(el)
      })
      observed.forEach((el) => {
        if (!current.has(el)) observer.unobserve(el)
      })
      observed = current
      return changed
    }
    watchOverlays()
    // Leaflet and the hover tooltip mutate this subtree constantly; only a change in the overlay set refits.
    const mutations = new MutationObserver(() => {
      if (!watchOverlays()) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    if (canvas) mutations.observe(canvas, { childList: true, subtree: true })
    return () => {
      cancelAnimationFrame(frame)
      mutations.disconnect()
      observer.disconnect()
    }
  }, [fit, map])

  return null
}

/** Reports the zoom (initial fit and every zoom end) so symbol sizes and their legend agree. */
function MapZoomReporter({ onZoomChange }: { onZoomChange?: (zoom: number) => void }) {
  const map = useMap()
  useEffect(() => {
    if (!onZoomChange) return undefined
    const report = () => onZoomChange(map.getZoom())
    report()
    map.on('zoomend', report)
    return () => {
      map.off('zoomend', report)
    }
  }, [map, onZoomChange])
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
  showTooltips,
  showChoropleth,
  showCentroids,
  showRivers,
  showPlants,
  showGrid,
  showBasins,
  isDarkMode,
  measure,
  rawMeasure,
  model,
  year,
  display,
  option,
  rowsByName,
  missingDenominator,
  qualityAt,
  classification,
  classColors,
  rawMax,
  rMax,
  onZoomChange,
  comparisonRegions,
  sidebarOpen,
  mapPlaybackActive = false,
  viewportPlacement,
  rankingsVisible,
  railVisible,
  selectionVisible,
  describedBy,
}: SriLankaMapProps) {
  const tokens = themeTokens(isDarkMode)
  /** Hover outline: neutral ink, so the plate yellow keeps meaning "selected" (D31, D33). */
  const hoverInk = tokens.ink
  const isSymbols = display === 'symbols'
  /** Total circles over a rate choropleth (rate = colour, total = size), additive sources only. */
  const showTotalCircles = showCentroids && display === 'normalized-choropleth' && rawMeasure.additive
  const showCircles = isSymbols || showTotalCircles

  /**
   * Tooltip lines (R9.1, at most four): the displayed value with unit and
   * year; for a rate, the raw total and the denominator; then the rank. Rank
   * is hidden during playback, as before.
   */
  const changeBase = useAppStore((s) => s.changeBase)
  const changeToneMax = useMemo(
    () => changeScaleMax((model?.rows ?? []).map((r) => changeToneOf(r.value, r.previous?.value, measure.kind)).filter((v): v is number => v !== null && Number.isFinite(v))),
    [model, measure.kind],
  )
  const describeHover = (
    owner: string | null,
    row: DisplayedRow | undefined,
  ): Pick<HoverTooltipState, 'value' | 'detail' | 'context' | 'change' | 'empty' | 'suspect'> => {
    const quality = owner ? qualityAt?.(owner) ?? null : null
    if (!row || !Number.isFinite(row.value)) {
      const missing = owner && missingDenominator.has(owner.toLowerCase()) && option
        ? option.denominator
        : 'value'
      const empty = quality?.action === 'withhold' ? quality.text : noDataText(year, missing)
      return { value: null, detail: null, context: null, empty, suspect: null }
    }
    const value = `${formatValue(row.value, measure, 'tooltip', { domain: model?.domain })} · ${year}`
    const detail = option && row.denominator
      ? `${formatValue(row.rawValue, rawMeasure, 'tooltip')} · ${denominatorText(row.denominator)}`
      : null
    let context: string | null = null
    // The model names provinces as the source spelled them; fall back to that spelling.
    const ranked = owner && model && !mapPlaybackActive
      ? model.byName.get(owner.toLowerCase()) ?? (row.originalName ? model.byName.get(row.originalName.toLowerCase()) : undefined)
      : undefined
    if (ranked && model) {
      const noun = model.level === 'province' ? 'provinces' : 'districts'
      const share = ranked.share !== null ? ` · ${formatShare(ranked.share)} of total` : ''
      context = `${formatRank(ranked.rank, model.count)} ${noun}${share}`
    }
    // Only a base the reader chose is shown here; the previous observation stays in the profile.
    const since = ranked?.previous && changeBase !== null && ranked.previous.year === changeBase ? ranked.previous : null
    const change = since
      ? {
          text: `${formatValue(ranked!.value - since.value, measure, 'delta', { domain: model?.domain })} since ${since.year}`,
          tone: changeColor(changeToneOf(ranked!.value, since.value, measure.kind) ?? 0, changeToneMax),
        }
      : null
    return { value, detail, context, change, empty: null, suspect: quality?.action === 'flag' ? quality.text : null }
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
  // A boundary file that failed to load, and a counter the Retry button bumps to refetch it.
  const [boundaryError, setBoundaryError] = useState<MapAdminLevel | null>(null)
  const [boundaryRetry, setBoundaryRetry] = useState(0)
  const [hoverTooltip, setHoverTooltip] = useState<HoverTooltipState | null>(null)
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null)
  const [viewportResetEpoch, setViewportResetEpoch] = useState(0)

  const geoJsonRef = useRef<L.GeoJSON | null>(null)
  const lastHoveredRef = useRef<L.Layer | null>(null)
  const [mapHover, setMapHover] = useState<{ feature: RegionFeature; region: string | null } | null>(null)
  /** When set, centroid marker owns the tooltip; polygon hover must not overwrite it. */
  const centroidHoverRef = useRef<string | null>(null)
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
   * exactly once per mount, so hover handlers must read fresh data and
   * colour scale through refs rather than captured variables.
   */
  const districtDataMapRef = useRef(new Map<string, number>())
  const provinceDataMapRef = useRef(new Map<string, number>())
  const hoverInkRef = useRef(hoverInk)
  hoverInkRef.current = hoverInk
  const showTooltipsRef = useRef(showTooltips)
  const describeHoverRef = useRef(describeHover)
  const rowForPropsRef = useRef<(props: RegionProperties | undefined) => DisplayedRow | undefined>(() => undefined)

  const isProvinceData = datasetLevel === 'province'

  useEffect(() => {
    if (!showTooltips) {
      centroidHoverRef.current = null
      setHoverTooltip(null)
    }
  }, [showTooltips])

  // Each boundary geojson loads the first time it's needed and is then kept.
  // Province outlines: when painting provinces, or for province-level circles.
  const needProvinceShapes = renderLevel === 'province' || (showCircles && isProvinceData)
  useEffect(() => {
    if (!needProvinceShapes || provinceGeojson) return
    let cancelled = false
    void fetch(`${PUBLIC_BASE_PATH}/data/sri-lanka-provinces.geojson`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<FeatureCollection<Geometry, RegionProperties>>
      })
      .then((collection) => { if (!cancelled) setProvinceGeojson(collection) })
      .catch(() => { if (!cancelled) setBoundaryError('province') })
    return () => { cancelled = true }
  }, [needProvinceShapes, provinceGeojson, boundaryRetry])

  // District outlines: when painting districts, for district-level circles, or to outline a selection at city level.
  const needDistrictShapes = renderLevel === 'district' || (showCircles && !isProvinceData) || (renderLevel === 'city' && Boolean(selectedDistrict))
  useEffect(() => {
    if (!needDistrictShapes || districtGeojson) return
    let cancelled = false
    void fetch(`${PUBLIC_BASE_PATH}/data/sri-lanka-districts.geojson`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<FeatureCollection<Geometry, RegionProperties>>
      })
      .then((collection) => { if (!cancelled) setDistrictGeojson(collection) })
      .catch(() => { if (!cancelled) setBoundaryError('district') })
    return () => { cancelled = true }
  }, [needDistrictShapes, districtGeojson, boundaryRetry])

  // City outlines are the largest boundary layer: loaded only for city view.
  useEffect(() => {
    if (renderLevel !== 'city' || cityGeojson) return
    let cancelled = false
    setCityGeojsonLoading(true)
    void fetch(`${PUBLIC_BASE_PATH}/data/sri-lanka-cities.geojson`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<FeatureCollection<Geometry, RegionProperties>>
      })
      .then((collection) => { if (!cancelled) setCityGeojson(collection) })
      .catch(() => { if (!cancelled) setBoundaryError('city') })
      .finally(() => { if (!cancelled) setCityGeojsonLoading(false) })
    return () => { cancelled = true }
  }, [renderLevel, cityGeojson, boundaryRetry])

  const activeChoroplethGeojson = renderLevel === 'province'
    ? provinceGeojson
    : renderLevel === 'district'
      ? districtGeojson
      : cityGeojson

  // The selected region's outline is its own layer: a dark companion stroke under the plate-yellow
  // line, so it reads on every class colour without touching the fill (R9.5). At city level the
  // district boundary is outlined, not every city inside it.
  const selectedOutline = useMemo(() => {
    const name = (renderLevel === 'province' ? selectedProvince : selectedDistrict)?.toLowerCase()
    const source = renderLevel === 'province' ? provinceGeojson : districtGeojson
    if (!name || !source) return null
    const features = source.features.filter((f) => (f.properties?.name ?? '').toLowerCase() === name)
    if (features.length === 0) return null
    return { key: `${renderLevel}-${name}`, geojson: { type: 'FeatureCollection' as const, features } }
  }, [renderLevel, selectedProvince, selectedDistrict, provinceGeojson, districtGeojson])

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
      // Canonical province name too (geojson spelling), when the source used another.
      const region = rowsByName.get(row.name.toLowerCase())?.region
      if (region) map.set(region.toLowerCase(), row.value)
    }
    return map
  }, [data, isProvinceData, rowsByName])

  /** Province (lowercased, canonical or source spelling) → one of its displayed rows. */
  const provinceRowMap = useMemo(() => {
    const map = new Map<string, DisplayedRow>()
    if (!isProvinceData) return map
    rowsByName.forEach((row) => {
      if (row.originalName) map.set(row.originalName.toLowerCase(), row)
      map.set(row.region.toLowerCase(), row)
    })
    return map
  }, [rowsByName, isProvinceData])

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
    showTooltipsRef.current = showTooltips
  }, [showTooltips])
  useEffect(() => {
    describeHoverRef.current = describeHover
    rowForPropsRef.current = rowForProps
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

  /** The displayed row behind a feature (the province's row for provincial data, the parent district for cities). */
  const rowForProps = (props: RegionProperties | undefined): DisplayedRow | undefined => {
    if (renderLevel === 'province') return provinceRowMap.get((props?.name ?? '').toLowerCase())
    if (renderLevel === 'city') return rowsByName.get((props?.district ?? '').toLowerCase())
    return rowsByName.get((props?.name ?? '').toLowerCase())
  }

  /** Circle anchors at the dataset's own level: 9 province centroids for provincial data. */
  const symbolSource = isProvinceData ? provinceGeojson : districtGeojson
  const centroids = useMemo(() => {
    const out: Array<{ name: string; centroid: [number, number] }> = []
    if (!symbolSource) return out
    for (const feature of symbolSource.features) {
      if (!isPolygonGeometry(feature.geometry)) continue
      out.push({ name: feature.properties?.name ?? '', centroid: getCentroid({ ...feature, geometry: feature.geometry }) })
    }
    return out
  }, [symbolSource])

  /**
   * One circle per region, area-proportional to the raw total, scaled to the
   * maximum over all years (R8.1, R8.3). Zero and no-data draw nothing.
   * Largest first so small circles sit on top (R8.4).
   */
  const symbolPoints = useMemo<SymbolPointDatum[]>(() => {
    if (!showCircles) return []
    const points: SymbolPointDatum[] = []
    for (const { name, centroid } of centroids) {
      const row = isProvinceData ? provinceRowMap.get(name.toLowerCase()) : rowsByName.get(name.toLowerCase())
      if (!row) continue
      const value = isSymbols ? row.value : row.rawValue
      const radius = symbolRadius(value, rawMax, rMax)
      if (radius > 0) points.push({ regionName: name, value, radius, centroid })
    }
    return points.sort((a, b) => b.radius - a.radius)
  }, [showCircles, centroids, isProvinceData, provinceRowMap, rowsByName, isSymbols, rawMax, rMax])

  const polygonStyle = useMemo(() => {
    // Leaflet's canvas renderer cannot read CSS vars, so styles come from the token table.
    const noData = isDarkMode ? NO_DATA_STYLE.dark : NO_DATA_STYLE.light
    const noDataStroke = noData.stroke
    const hatched = noDataFill(isDarkMode)
    const neutral = isDarkMode ? NEUTRAL_BASE.dark : NEUTRAL_BASE.light
    const sepStroke = themeTokens(isDarkMode).boundary
    const compareInk = themeTokens(isDarkMode).ink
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
        return { fillColor: noData.fill, fillOpacity: 0.5, color: noDataStroke, weight: baseWeight }
      }
      const props = feature.properties ?? {}
      const value = valueFor(props)
      const isSelected = isSelectedFor(props)
      const isCompared = !isSelected && compared.has(regionKeyFor(props))
      // The selected outline is drawn by the selection layer above; comparison is a dashed ink
      // outline. Outline only: a fill change could read as another class (R9.5).
      const emphasis: PathOptions = isCompared
        ? { color: compareInk, weight: 2, dashArray: '5 4', opacity: 0.95 }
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

      // Proportional symbols sit on a neutral base with visible boundaries (R1.2).
      if (isSymbols) {
        return {
          fillColor: neutral.fill,
          fillOpacity: 0.85,
          color: neutral.stroke,
          weight: baseWeight,
          dashArray: undefined,
          ...emphasis,
        }
      }

      const fill = value === undefined ? null : classColorFor(value, classification, classColors)
      if (fill === null) {
        return {
          fillColor: hasLayer ? hatched : noData.fill,
          fillOpacity: 0.95,
          color: noDataStroke,
          weight: baseWeight,
          dashArray: undefined,
          ...emphasis,
        }
      }

      return {
        fillColor: fill,
        fillOpacity: 0.88,
        color: sepStroke,
        weight: baseWeight,
        dashArray: undefined,
        ...emphasis,
      }
    }
  }, [classification, classColors, isSymbols, districtDataMap, provinceDataMap, renderLevel, isDarkMode, selectedDistrict, selectedProvince, showChoropleth, comparisonRegions])

  const clearTooltip = () => {
    centroidHoverRef.current = null
    setHoverTooltip(null)
    setMapHover(null)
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

        lastHoveredRef.current = target
        // Share the hover so rankings, table and plot echo it (D66).
        const hoverName = renderLevel === 'province' || isProvinceData ? labels.province : labels.district
        setMapHover({ feature, region: hoverName })
        if (hoverName) hoverEnter(hoverName, 'map')

        if (showTooltipsRef.current && !centroidHoverRef.current) {
          const value = valueForProps(props)
          const row = rowForPropsRef.current(props)
          const { x, y } = clampPoint(event)
          // The region the value belongs to: the province for provincial data.
          const owner = renderLevel === 'province' || isProvinceData
            ? (row?.region ?? labels.province)
            : labels.district
          const subtitle = renderLevel === 'city'
            ? [labels.district, value !== undefined ? `${labels.district ?? 'District'} value` : null].filter(Boolean).join(' · ')
            : renderLevel === 'province' ? 'Province' : labels.province
          setHoverTooltip({
            centroid: false,
            provinceName: labels.province,
            districtName: labels.district,
            cityName: labels.city,
            subtitle: subtitle || null,
            ...describeHoverRef.current(owner, row),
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
        const hoverName = renderLevel === 'province' || isProvinceData ? labels.province : labels.district
        setMapHover((current) => (current?.feature === feature ? null : current))
        if (hoverName) hoverLeave(hoverName, 'map')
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
  }, [polygonStyle, data, selectedDistrict, selectedProvince, comparisonRegions])

  // The lifted regions: the one under the cursor, or a region hovered in another view
  // (rankings, table, plot; D64). Provincial data lifts every district of the province.
  const hoveredElsewhere = useHoveredElsewhere('map')
  const liftFeatures = useMemo<RegionFeature[]>(() => {
    const features = (activeChoroplethGeojson?.features ?? []) as RegionFeature[]
    const provinceOf = (f: RegionFeature) => (f.properties?.name ? DISTRICT_TO_PROVINCE[f.properties.name] : undefined)
    if (mapHover) {
      if (isProvinceData && renderLevel !== 'province' && mapHover.region) {
        const region = mapHover.region.toLowerCase()
        return features.filter((f) => provinceOf(f)?.toLowerCase() === region)
      }
      return [mapHover.feature]
    }
    if (!hoveredElsewhere) return []
    return features.filter((f) => {
      const props = f.properties ?? {}
      const keys = [props.name, props.district, isProvinceData ? provinceOf(f) : undefined]
      return keys.some((k) => k && k.toLowerCase() === hoveredElsewhere)
    })
  }, [mapHover, hoveredElsewhere, activeChoroplethGeojson, isProvinceData, renderLevel])

  const selectedNames = useMemo(
    () => new Set((selectedOutline?.geojson.features ?? []).map((f) => (f.properties?.name ?? '').toLowerCase())),
    [selectedOutline],
  )
  const liftsSelection = liftFeatures.some((f) => selectedNames.has((f.properties?.name ?? '').toLowerCase()))
  const liftRenderer = useMemo(() => L.svg({ pane: LIFT_PANE }), [])
  // Circles draw in SVG, not canvas: only the circles take the pointer, so the regions below keep their hover.
  const symbolRenderer = useMemo(() => L.svg({ pane: MAP_PANES.symbols.name }), [])
  const symbolLayerOptions = { renderer: symbolRenderer } as object
  // Leaflet reads `renderer` when it creates each path, so it goes in as a layer option.
  const liftLayerOptions = { renderer: liftRenderer } as object
  // A light edge in both themes; the selection keeps its yellow-over-dark outline (DESIGN.md: yellow = selected).
  const liftEdge = isDarkMode ? themeTokens(true).ink : '#ffffff'
  const liftStyle = (feature: RegionFeature): PathOptions => {
    const base = polygonStyle(feature)
    const name = (feature.properties?.name ?? '').toLowerCase()
    const selected = selectedNames.has(name)
    // The exact class colour, opaque: the lifted sheet shows the published stop, never a mix (D24).
    const fill = typeof base.fillColor === 'string' && base.fillColor !== 'transparent' && (base.fillOpacity ?? 0) > 0 ? base.fillColor : null
    return {
      fill: fill !== null,
      fillColor: fill ?? undefined,
      fillOpacity: 1,
      color: selected ? MAP_SELECTION.companion : liftEdge,
      weight: selected ? MAP_SELECTION.companionWeight : 2.5,
      opacity: 1,
      lineJoin: 'round',
    }
  }
  // Outlines drawn above the clipped lines: the selection's yellow, or a pinned region's dashed ink.
  const liftOutline = (feature: RegionFeature): PathOptions | null => {
    const name = (feature.properties?.name ?? '').toLowerCase()
    if (selectedNames.has(name)) return { color: MAP_SELECTION.outline, weight: MAP_SELECTION.outlineWeight, fill: false, opacity: 1, lineJoin: 'round' }
    if (comparisonRegions.some((r) => r.toLowerCase() === name)) return { color: themeTokens(isDarkMode).ink, weight: 2, dashArray: '5 4', fill: false, opacity: 1 }
    return null
  }

  // The lifted fills, for the clip path; fills go to the back so the clipped lines draw over them.
  const [liftFills, setLiftFills] = useState<ReadonlySet<L.GeoJSON>>(() => new Set())
  const [liftVersion, setLiftVersion] = useState(0)
  useLiftClip(liftRenderer, liftFills, liftVersion)
  const onLiftFillAdd = useCallback((e: L.LeafletEvent) => {
    const group = e.target as L.GeoJSON
    group.eachLayer((l) => (l as L.Path).bringToBack())
    setLiftFills((current) => new Set(current).add(group))
    setLiftVersion((v) => v + 1)
  }, [])
  const onLiftFillRemove = useCallback((e: L.LeafletEvent) => {
    const group = e.target as L.GeoJSON
    setLiftFills((current) => {
      const next = new Set(current)
      next.delete(group)
      return next
    })
  }, [])
  const onLiftOutlineAdd = useCallback((e: L.LeafletEvent) => {
    (e.target as L.GeoJSON).eachLayer((l) => (l as L.Path).bringToFront())
  }, [])

  // The whole lift pane rises and tilts about the lifted region's centre.
  useEffect(() => {
    const pane = mapInstance?.getPane(LIFT_PANE)
    if (!mapInstance || !pane) return undefined
    if (liftFeatures.length === 0) {
      delete pane.dataset.lifted
      return undefined
    }
    const place = () => {
      const centre = mapInstance.latLngToLayerPoint(L.geoJSON(liftFeatures as Feature[]).getBounds().getCenter())
      pane.style.transformOrigin = `${centre.x}px ${centre.y}px`
    }
    place()
    pane.dataset.lifted = ''
    mapInstance.on('zoomend viewreset', place)
    return () => {
      mapInstance.off('zoomend viewreset', place)
    }
  }, [mapInstance, liftFeatures])

  // The regions whose circle rides with the lift: the lifted districts, or their province for provincial data.
  const liftedOwners = useMemo(() => new Set(liftFeatures.flatMap((f) => {
    const name = f.properties?.name ?? ''
    return isProvinceData && renderLevel !== 'province' ? [name, DISTRICT_TO_PROVINCE[name] ?? ''] : [name]
  }).map((n) => n.toLowerCase())), [liftFeatures, isProvinceData, renderLevel])

  // Labels are redrawn on the lifted region once it has held still for a moment.
  const liftKey = liftFeatures.map((f) => `${f.properties?.name ?? ''}|${f.properties?.district ?? ''}`).join(',')
  const [liftSettled, setLiftSettled] = useState(false)
  useEffect(() => {
    setLiftSettled(false)
    if (!liftKey) return undefined
    const timer = window.setTimeout(() => setLiftSettled(true), LIFT_LABEL_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [liftKey])

  // After a short dwell on the map the rest of it softens; quick moves between regions keep it.
  const [dwell, setDwell] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setDwell(Boolean(mapHover)), mapHover ? DWELL_MS : DWELL_RELEASE_MS)
    return () => window.clearTimeout(timer)
  }, [mapHover])
  useEffect(() => {
    mapInstance?.getContainer().classList.toggle('map-dwell', dwell && Boolean(mapHover))
  }, [mapInstance, dwell, mapHover])

  useEffect(() => {
    if (!mapInstance) return
    const container = mapInstance.getContainer()
    if (describedBy) container.setAttribute('aria-describedby', describedBy)
    else container.removeAttribute('aria-describedby')
  }, [mapInstance, describedBy])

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
        className="sri-lanka-map"
      >
        <ZoomControl position="bottomright" />
        <MapZoomReporter onZoomChange={onZoomChange} />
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

        {selectedOutline && !liftsSelection && (
          <>
            <GeoJSON key={`sel-under-${selectedOutline.key}-${geoJsonKey}`} data={selectedOutline.geojson} interactive={false} style={() => ({ color: MAP_SELECTION.companion, weight: MAP_SELECTION.companionWeight, fill: false, opacity: 1 })} />
            <GeoJSON key={`sel-over-${selectedOutline.key}-${geoJsonKey}`} data={selectedOutline.geojson} interactive={false} style={() => ({ color: MAP_SELECTION.outline, weight: MAP_SELECTION.outlineWeight, fill: false, opacity: 1 })} />
          </>
        )}

        <Pane name={LIFT_PANE} style={{ zIndex: MAP_PANES.lift.zIndex, pointerEvents: 'none' }}>
          {liftFeatures.map((feature, i) => {
            const name = feature.properties?.name ?? String(i)
            const outline = liftOutline(feature)
            const key = `lift-${geoJsonKey}-${name}-${feature.properties?.district ?? ''}`
            return (
              <Fragment key={key}>
                <GeoJSON data={feature} interactive={false} style={() => liftStyle(feature)} eventHandlers={{ add: onLiftFillAdd, remove: onLiftFillRemove }} {...liftLayerOptions} />
                {outline && <GeoJSON data={feature} interactive={false} style={() => outline} eventHandlers={{ add: onLiftOutlineAdd }} {...liftLayerOptions} />}
              </Fragment>
            )
          })}
        </Pane>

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
          lift={{ renderer: liftRenderer, features: liftFeatures, settled: liftSettled }}
        />

        {/* The lifted region's circle rides up with it; the original stays below, covered. */}
        {showCircles && symbolPoints.filter((p) => liftedOwners.has(p.regionName.toLowerCase())).map(({ centroid, regionName, radius }) => {
          const style = isSymbols ? (isDarkMode ? SYMBOL_STYLE.dark : SYMBOL_STYLE.light) : (isDarkMode ? SYMBOL_STYLE.overlayDark : SYMBOL_STYLE.overlayLight)
          return (
            <CircleMarker
              key={`lift-point-${regionName}`}
              center={centroid}
              radius={radius}
              interactive={false}
              pathOptions={{ color: style.stroke, weight: 1.25, fillColor: style.fill, fillOpacity: style.opacity }}
              {...liftLayerOptions}
            />
          )
        })}

        <Pane name={MAP_PANES.symbols.name} style={{ zIndex: MAP_PANES.symbols.zIndex, pointerEvents: 'none' }}>
        {showCircles && symbolPoints.map(({ centroid, regionName, radius }) => {
          const isSelected = isProvinceData
            ? selectedProvince?.toLowerCase() === regionName.toLowerCase()
            : selectedDistrict?.toLowerCase() === regionName.toLowerCase()
          const style = isSymbols
            ? (isDarkMode ? SYMBOL_STYLE.dark : SYMBOL_STYLE.light)
            : (isDarkMode ? SYMBOL_STYLE.overlayDark : SYMBOL_STYLE.overlayLight)
          const row = isProvinceData ? provinceRowMap.get(regionName.toLowerCase()) : rowsByName.get(regionName.toLowerCase())

          return (
            <CircleMarker
              key={`point-${regionName}-${isSelected ? 'sel' : ''}`}
              center={centroid}
              {...symbolLayerOptions}
              radius={radius}
              pathOptions={{
                color: isSelected ? MAP_SELECTION.outline : hoveredElsewhere === regionName.toLowerCase() ? hoverInk : style.stroke,
                weight: isSelected ? MAP_SELECTION.outlineWeight : hoveredElsewhere === regionName.toLowerCase() ? 2.5 : 1.25,
                fillColor: style.fill,
                fillOpacity: style.opacity,
              }}
              eventHandlers={{
                click: () => {
                  if (isProvinceData) onProvinceSelect(regionName)
                  else onDistrictSelect(regionName)
                },
                mouseover: (e: LeafletMouseEvent) => {
                  centroidHoverRef.current = regionName
                  hoverEnter(regionName, 'map')
                  if (!showTooltips) return
                  const { x, y } = clampPoint(e)
                  setHoverTooltip({
                    centroid: true,
                    provinceName: isProvinceData ? regionName : DISTRICT_TO_PROVINCE[regionName] ?? null,
                    districtName: regionName,
                    cityName: null,
                    subtitle: isProvinceData ? 'Province' : DISTRICT_TO_PROVINCE[regionName] ?? null,
                    ...describeHover(row?.region ?? regionName, row),
                    x,
                    y,
                  })
                },
                mousemove: (e: LeafletMouseEvent) => {
                  if (!showTooltips) return
                  const { x, y } = clampPoint(e)
                  queueTooltipMove({ kind: 'centroid', districtName: regionName, x, y })
                },
                mouseout: () => {
                  centroidHoverRef.current = null
                  hoverLeave(regionName, 'map')
                  setHoverTooltip((prev) => (prev?.districtName === regionName && prev.centroid ? null : prev))
                },
              }}
            />
          )
        })}
        </Pane>
      </MapContainer>

      {renderLevel === 'city' && cityGeojsonLoading && !cityGeojson && (
        <div
          role="status"
          className="pointer-events-none absolute inset-0 z-[var(--layer-map-overlay)] flex items-center justify-center"
        >
          <span className="rounded border border-rule bg-surface px-3 py-2 text-s font-semibold text-ink-2 shadow-float">
            Loading city boundaries…
          </span>
        </div>
      )}

      {boundaryError === renderLevel && !activeChoroplethGeojson && (
        <div className="pointer-events-none absolute inset-0 z-[var(--layer-map-overlay)] flex items-center justify-center p-4">
          <div role="alert" className="pointer-events-auto max-w-xs rounded border border-rule bg-surface px-4 py-3 text-s text-ink-2 shadow-float">
            <p className="font-semibold text-ink">Couldn&apos;t load the {renderLevel} boundaries, so the map has nothing to shade.</p>
            <p className="mt-1">The rankings, table and plots still work.</p>
            <button
              type="button"
              onClick={() => {
                setBoundaryError(null)
                setBoundaryRetry((n) => n + 1)
              }}
              className="mt-2 min-h-[32px] rounded border border-rule-strong bg-surface px-3 font-semibold text-ink hover:border-ink hover:bg-fill active:bg-rule"
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {mapInstance && (
        <button
          type="button"
          onClick={() => setViewportResetEpoch((epoch) => epoch + 1)}
          aria-label="Reset map framing"
          title="Reset map framing"
          data-map-overlay-role="recenter"
          className="absolute bottom-[calc(var(--map-timeline-clearance)+0.75rem)] right-[calc(var(--map-rail-clearance)+0.75rem)] z-[var(--layer-map-control)] flex h-9 w-9 items-center justify-center rounded border border-rule-strong bg-surface text-ink shadow-float hover:border-ink hover:bg-fill active:bg-rule"
        >
          <FilterCenterFocusIcon sx={{ fontSize: 18 }} />
        </button>
      )}

      {showTooltips && hoverTooltip && (
        <div
          data-testid="map-tooltip"
          role="tooltip"
          className="pointer-events-none absolute z-[var(--layer-map-tooltip)] max-w-[min(320px,calc(100vw-32px))] overflow-hidden rounded border border-ink bg-surface px-2.5 py-2 text-ink shadow-float"
          style={{ left: hoverTooltip.x + TOOLTIP_CURSOR_OFFSET.x, top: hoverTooltip.y + TOOLTIP_CURSOR_OFFSET.y }}
        >
          <div className="flex items-baseline gap-1.5 leading-tight">
            <span className="truncate text-m font-semibold">
              {hoverTooltip.centroid
                ? hoverTooltip.districtName
                : hoverTooltip.cityName ?? (isProvinceData || renderLevel === 'province' ? hoverTooltip.provinceName : hoverTooltip.districtName) ?? hoverTooltip.provinceName}
            </span>
            {hoverTooltip.subtitle && <span className="truncate text-s text-ink-3">{hoverTooltip.subtitle}</span>}
          </div>
          {hoverTooltip.value ? (
            <>
              <div className="num mt-1 text-l font-bold text-ink">{hoverTooltip.value}</div>
              {hoverTooltip.detail && <div className="num mt-0.5 text-s text-ink-2">{hoverTooltip.detail}</div>}
              {hoverTooltip.context && <div className="num mt-0.5 text-s text-ink-2">{hoverTooltip.context}</div>}
              {hoverTooltip.change && <div className="num mt-0.5 text-s font-semibold" style={{ color: hoverTooltip.change.tone }}>{hoverTooltip.change.text}</div>}
              {hoverTooltip.suspect && (
                <div data-testid="map-tooltip-suspect" className="mt-1 flex items-start gap-1 text-s text-ink-2">
                  <SuspectMark text={hoverTooltip.suspect} size={12} decorative />
                  <span>{hoverTooltip.suspect}</span>
                </div>
              )}
            </>
          ) : (
            <div className="mt-1 text-s text-ink-2">{hoverTooltip.empty}</div>
          )}
        </div>
      )}
    </div>
  )
}
