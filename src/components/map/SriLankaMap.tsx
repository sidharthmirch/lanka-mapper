import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CircleMarker, GeoJSON, MapContainer, Pane, ZoomControl, useMap } from 'react-leaflet'
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon } from 'geojson'
import L from 'leaflet'
import type { Layer, LeafletMouseEvent, PathOptions, StyleFunction } from 'leaflet'
import type { MutableRefObject } from 'react'
import { booleanPointInPolygon, centerOfMass } from '@turf/turf'
import type { MapAdminLevel, MeasureSpec } from '@/types'
import { applyGeoJsonStyle } from '@/lib/geoJsonStyleSync'
import { formatRank, formatShare, formatValue } from '@/lib/formatDataValue'
import { MAP_SELECTION, themeTokens } from '@/lib/themeTokens'
import { byDistrictOfProvince, DISTRICT_TO_PROVINCE } from '@/lib/regionNames'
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
import { LIFT_LABEL_DELAY_MS, LIFT_LABEL_MIN_PX, LIFT_SOFTEN_MIN_PX, MAP_PANES } from '@/lib/mapPanes'
import FilterCenterFocusIcon from '@mui/icons-material/FilterCenterFocus'

interface SriLankaMapProps {
  datasetLevel: 'district' | 'province' | 'national' | null
  /** Boundary granularity to paint at — province / district / city (LG areas). */
  renderLevel: MapAdminLevel
  selectedDistrict: string | null
  selectedProvince: string | null
  onRegionSelect: (region: string) => void
  showChoropleth: boolean
  showCentroids: boolean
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
  /** Displayed rows by lowercased region name at the dataset's level (raw value + denominator kept). */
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
  /** Playback interpolates the rows per frame; tooltips round values so digits don't flicker (roundWhileActive, as in legend and rankings). */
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
 * and everything drawn on the island (lines 430, labels 434, plants 436, circles 437). Copies of the lines are clipped to it
 * there (`LIFT_CLIP_ID`), so they rise with it. The base polygons are never restyled or reordered.
 */
const LIFT_PANE = MAP_PANES.lift.name
/** Marks drawn on a region that take the pointer: plants and circles. */
const OWN_MARKS = `.leaflet-${MAP_PANES.plants.name}-pane, .leaflet-${MAP_PANES.symbols.name}-pane`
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
/** Must stay wider than any fitted view: Leaflet locks the centre when the view exceeds maxBounds, which cancels the framing offset. */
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
 * No-data fill (R7.1): neutral diagonal hatch. The canvas renderer passes `fillColor` to
 * `ctx.fillStyle`, so a CanvasPattern works where an SVG <pattern> would not. Flat neutral if no 2D context.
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

/** Area-weighted centroid (turf.centerOfMass), as [lat, lng]. A vertex average would skew toward dense coastline. */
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


/** Props for the container-level `mouseleave` reset: a feature mouseout can miss coastal regions. */
interface MapEdgeResetProps {
  geoJsonRef: MutableRefObject<L.GeoJSON | null>
  lastHoveredRef: MutableRefObject<L.Layer | null>
  onClearTooltip: () => void
}

/** Leaflet measures its container once, so a shell resize leaves a blank strip until `invalidateSize()`. ResizeObserver plus timed invalidates cover the sidebar animation. */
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

/** Overlays the island is fitted around. On-demand panels (map layers, generation mix, plant legend) are left out so opening one never moves the camera. */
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

/** The one framing route. It frames the island on mount and on Reset, and follows overlay and layout changes only until the reader pans or zooms; after that the view is theirs. */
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
    // Mode follows the window (the overlays' breakpoints); the map is narrow at tablet sizes with the inspector open.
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
    // Counted so a test can prove that nothing reframed a view the reader moved.
    container.dataset.mapFits = String(Number(container.dataset.mapFits ?? 0) + 1)
    fittingRef.current = true
    map.fitBounds(SRI_LANKA_FIT_BOUNDS, {
      animate: false,
      paddingTopLeft: [insets.left, insets.top],
      paddingBottomRight: [insets.right, insets.bottom],
    })
    fittingRef.current = false
  }, [map, placement, rankingsVisible, railVisible, selectionVisible])

  // Once the reader pans or zooms, the view is theirs: only Reset frames the island again.
  const movedByReaderRef = useRef(false)
  const fittingRef = useRef(false)
  useEffect(() => {
    const onMove = () => {
      if (!fittingRef.current) movedByReaderRef.current = true
    }
    map.on('zoomstart dragstart', onMove)
    return () => {
      map.off('zoomstart dragstart', onMove)
    }
  }, [map])
  const fitUnlessMoved = useCallback(() => {
    if (!movedByReaderRef.current) fit()
  }, [fit])

  // Reset (and mount) always frames the island.
  const fitRef = useRef(fit)
  fitRef.current = fit
  useEffect(() => {
    movedByReaderRef.current = false
    const frame = requestAnimationFrame(() => fitRef.current())
    const settle = window.setTimeout(() => {
      if (!movedByReaderRef.current) fitRef.current()
    }, 360)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(settle)
    }
  }, [resetEpoch])

  // A layout change (an overlay appearing, the rail collapsing) reframes only an untouched view.
  useEffect(() => {
    const frame = requestAnimationFrame(fitUnlessMoved)
    const settle = window.setTimeout(fitUnlessMoved, 360)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(settle)
    }
  }, [fitUnlessMoved])

  useEffect(() => {
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fitUnlessMoved)
    })
    observer.observe(map.getContainer())
    // Refit when an overlay resizes or mounts later (the legend arrives with the data).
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
      frame = requestAnimationFrame(fitUnlessMoved)
    })
    if (canvas) mutations.observe(canvas, { childList: true, subtree: true })
    return () => {
      cancelAnimationFrame(frame)
      mutations.disconnect()
      observer.disconnect()
    }
  }, [fitUnlessMoved, map])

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

/** Double-click zooms in, except with Shift held: Shift+click pins regions, and two quick pins must not zoom. */
function PlainDoubleClickZoom() {
  const map = useMap()
  useEffect(() => {
    const zoomIn = (e: LeafletMouseEvent) => {
      if (!e.originalEvent.shiftKey) map.setZoomAround(e.containerPoint, map.getZoom() + (map.options.zoomDelta ?? 1))
    }
    map.on('dblclick', zoomIn)
    return () => {
      map.off('dblclick', zoomIn)
    }
  }, [map])
  return null
}

/** A pinned outline's weight and opacity: the newest pin is the strongest, earlier ones step down. */
function pinEmphasis(index: number, count: number): { weight: number; opacity: number } {
  const t = count <= 1 ? 1 : index / (count - 1)
  // Weight carries most of the step; opacity stays high enough that the oldest pin still reads as an outline.
  return { weight: 1.75 + 1.5 * t, opacity: 0.72 + 0.28 * t }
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
  datasetLevel,
  renderLevel,
  selectedDistrict,
  selectedProvince,
  onRegionSelect,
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

  /** Tooltip lines (R9.1, at most four): value with unit and year; for a rate the raw total and denominator; then rank, hidden during playback. */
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
    const ranked = owner && model && !mapPlaybackActive ? model.byName.get(owner.toLowerCase()) : undefined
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
  // One slot per boundary level. react-leaflet does not re-read `data` after mount, so the active
  // slot must already hold the right geometry when the keyed layer remounts.
  const [provinceGeojson, setProvinceGeojson] = useState<FeatureCollection<Geometry, RegionProperties> | null>(null)
  const [districtGeojson, setDistrictGeojson] = useState<FeatureCollection<Geometry, RegionProperties> | null>(null)
  const [cityGeojson, setCityGeojson] = useState<FeatureCollection<Geometry, RegionProperties> | null>(null)
  const [cityGeojsonLoading, setCityGeojsonLoading] = useState(false)
  // Failed boundary file; the Retry button bumps the counter to refetch.
  const [boundaryError, setBoundaryError] = useState<MapAdminLevel | null>(null)
  const [boundaryRetry, setBoundaryRetry] = useState(0)
  const [hoverTooltip, setHoverTooltip] = useState<HoverTooltipState | null>(null)
  const [mapInstance, setMapInstance] = useState<L.Map | null>(null)
  const [viewportResetEpoch, setViewportResetEpoch] = useState(0)

  const geoJsonRef = useRef<L.GeoJSON | null>(null)
  const lastHoveredRef = useRef<L.Layer | null>(null)
  const [mapHover, setMapHover] = useState<{ feature: RegionFeature; region: string | null } | null>(null)
  // A clicked region stays lifted until a click lands elsewhere, so the pointer can move to the plants and names on it.
  const [heldRegion, setHeldRegion] = useState<string | null>(null)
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

  /** The GeoJSON layer does not remount per playback frame (see `geoJsonKey`), so `onEachFeature` closes over stale values: hover handlers read rows and scale through refs. */
  const hoverInkRef = useRef(hoverInk)
  hoverInkRef.current = hoverInk
  const describeHoverRef = useRef(describeHover)
  const rowForPropsRef = useRef<(props: RegionProperties | undefined) => DisplayedRow | undefined>(() => undefined)

  const isProvinceData = datasetLevel === 'province'

  // Each boundary file loads on first need and is kept. Provinces: painting provinces or province-level circles.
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

  // Districts: painting districts, district-level circles, or outlining a selection at city level.
  const needDistrictShapes = renderLevel === 'district' || (showCircles && !isProvinceData) || (renderLevel === 'city' && (Boolean(selectedDistrict) || Boolean(selectedProvince) || comparisonRegions.length > 0))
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

  // Cities are the largest file: city view only.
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

  // The selection outline is its own layer (dark stroke under plate yellow) so it reads on every class colour without touching the fill (R9.5). At city level it outlines the district.
  const selectedOutline = useMemo(() => {
    const name = (renderLevel === 'province' ? selectedProvince : selectedDistrict)?.toLowerCase()
    const source = renderLevel === 'province' ? provinceGeojson : districtGeojson
    if (!source) return null
    // A province selected while its data is shaded by district: outline each of its districts.
    const province = renderLevel !== 'province' && isProvinceData ? selectedProvince?.toLowerCase() : undefined
    if (!name && !province) return null
    const features = source.features.filter((f) => {
      const own = f.properties?.name ?? ''
      return own.toLowerCase() === name || (province !== undefined && (DISTRICT_TO_PROVINCE[own] ?? '').toLowerCase() === province)
    })
    if (features.length === 0) return null
    return { key: `${renderLevel}-${name ?? province}`, geojson: { type: 'FeatureCollection' as const, features } }
  }, [renderLevel, selectedProvince, selectedDistrict, provinceGeojson, districtGeojson, isProvinceData])

  /** Pinned regions as outlines, oldest first so the newest draws on top. A region that is also selected keeps the selection outline only. */
  const pinnedOutlines = useMemo(() => {
    const source = renderLevel === 'province' ? provinceGeojson : districtGeojson
    if (!source) return []
    const selected = (renderLevel === 'province' ? selectedProvince : selectedDistrict)?.toLowerCase()
    return comparisonRegions.flatMap((region, index) => {
      const name = region.toLowerCase()
      if (name === selected) return []
      const features = source.features.filter((f) => {
        const own = (f.properties?.name ?? '').toLowerCase()
        return own === name || (isProvinceData && renderLevel !== 'province' && (DISTRICT_TO_PROVINCE[f.properties?.name ?? ''] ?? '').toLowerCase() === name)
      })
      if (features.length === 0) return []
      return [{ name, index, geojson: { type: 'FeatureCollection' as const, features } }]
    })
  }, [comparisonRegions, renderLevel, provinceGeojson, districtGeojson, selectedProvince, selectedDistrict, isProvinceData])

  /** Rows by the painted feature's key. Province data on district (or city) polygons gives each district its province's row. */
  const featureRows = useMemo(
    () => (isProvinceData && renderLevel !== 'province' ? byDistrictOfProvince(rowsByName) : rowsByName),
    [rowsByName, isProvinceData, renderLevel],
  )

  /** The displayed row behind a feature (a city inherits its parent district's). Undefined = no data. */
  const rowForProps = (props: RegionProperties | undefined): DisplayedRow | undefined => (
    featureRows.get(((renderLevel === 'city' ? props?.district : props?.name) ?? '').toLowerCase())
  )

  // Keep refs current for handlers attached once per layer mount.
  useEffect(() => {
    describeHoverRef.current = describeHover
    rowForPropsRef.current = rowForProps
  })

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

  /** One circle per region, area-proportional to the raw total, scaled to the max over all years (R8.1, R8.3). Zero and no-data draw nothing; largest first (R8.4). */
  const symbolPoints = useMemo<SymbolPointDatum[]>(() => {
    if (!showCircles) return []
    const points: SymbolPointDatum[] = []
    for (const { name, centroid } of centroids) {
      const row = rowsByName.get(name.toLowerCase())
      if (!row) continue
      const value = isSymbols ? row.value : row.rawValue
      const radius = symbolRadius(value, rawMax, rMax)
      if (radius > 0) points.push({ regionName: name, value, radius, centroid })
    }
    return points.sort((a, b) => b.radius - a.radius)
  }, [showCircles, centroids, rowsByName, isSymbols, rawMax, rMax])

  const polygonStyle = useMemo(() => {
    // Leaflet's canvas renderer cannot read CSS vars, so styles come from the token table.
    const noData = isDarkMode ? NO_DATA_STYLE.dark : NO_DATA_STYLE.light
    const noDataStroke = noData.stroke
    const hatched = noDataFill(isDarkMode)
    const neutral = isDarkMode ? NEUTRAL_BASE.dark : NEUTRAL_BASE.light
    const sepStroke = themeTokens(isDarkMode).boundary
    const hasLayer = featureRows.size > 0
    const regionKeyFor = (props: RegionProperties): string => (
      (renderLevel === 'city' ? props.district ?? '' : props.name ?? '').toLowerCase()
    )
    // Hairline for the many small city polygons.
    const baseWeight = renderLevel === 'city' ? 0.6 : 1
    return (feature: RegionFeature | undefined): PathOptions => {
      if (!feature) {
        return { fillColor: noData.fill, fillOpacity: 0.5, color: noDataStroke, weight: baseWeight }
      }
      const props = feature.properties ?? {}
      const value = featureRows.get(regionKeyFor(props))?.value
      // Selection and pins are drawn by their own layers above the choropleth, never as a fill change (R9.5).

      if (!showChoropleth) {
        return {
          fillColor: 'transparent',
          fillOpacity: 0,
          color: noDataStroke,
          weight: baseWeight,
          opacity: 0.7,
        }
      }

      // Symbols sit on a neutral base with visible boundaries (R1.2).
      if (isSymbols) {
        return {
          fillColor: neutral.fill,
          fillOpacity: 0.85,
          color: neutral.stroke,
          weight: baseWeight,
          dashArray: undefined,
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
        }
      }

      return {
        fillColor: fill,
        fillOpacity: 0.88,
        color: sepStroke,
        weight: baseWeight,
        dashArray: undefined,
      }
    }
  }, [classification, classColors, isSymbols, featureRows, renderLevel, isDarkMode, showChoropleth])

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
    /** Lets mouseout clear only its own tooltip. */
    const featureKey = `${labels.province ?? ''}|${labels.district ?? ''}|${labels.city ?? ''}`

    const selectRegion = () => {
      const name = renderLevel === 'province' ? labels.province : labels.district
      if (name) onRegionSelect(name)
    }

    layer.on({
      click: (e: LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e)
        selectRegion()
        const held = (isProvinceData ? labels.province : labels.district)?.toLowerCase() ?? null
        if (!e.originalEvent.shiftKey) setHeldRegion(held)
      },
      mouseover: (event: LeafletMouseEvent) => {
        const target = event.target as L.Path

        lastHoveredRef.current = target
        // Share the hover so rankings, table and plot echo it (D66).
        const hoverName = isProvinceData ? labels.province : labels.district
        setMapHover({ feature, region: hoverName })
        if (hoverName) hoverEnter(hoverName, 'map')

        if (!centroidHoverRef.current) {
          const row = rowForPropsRef.current(props)
          const { x, y } = clampPoint(event)
          // The province for provincial data.
          const owner = isProvinceData ? (row?.region ?? labels.province) : labels.district
          // A local area has no value of its own: the tooltip leads with the region whose value it shows, then names the area.
          const subtitle = renderLevel === 'city'
            ? (labels.city ? `${labels.city} area` : null)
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
        const { x, y } = clampPoint(event)
        queueTooltipMove({ kind: 'region', featureKey, x, y })
      },
      mouseout: (event: LeafletMouseEvent) => {
        const target = event.target as L.Path
        const hoverName = isProvinceData ? labels.province : labels.district
        // Onto a plant or circle drawn on this region: still this region. `OWN_MARKS` clears it if the pointer then leaves the region.
        const onto = (event.originalEvent as MouseEvent).relatedTarget as Element | null
        if (!onto?.closest?.(OWN_MARKS)) {
          setMapHover((current) => (current?.feature === feature ? null : current))
          if (hoverName) hoverLeave(hoverName, 'map')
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

  /** Remount only when the layer shape changes (level, choropleth or tooltips on/off, theme). Per-frame playback values go through `setStyle()` below, not a rebuild every ~80ms. */
  // The handlers bound per mount read the dataset level, so a province/district switch at the same shading remounts too.
  const geoJsonKey = `${renderLevel}-${isProvinceData ? 'p' : 'd'}-${showChoropleth}-${isDarkMode ? 'dark' : 'light'}`

  // The canvas fires mouseover only when the hovered region changes, so a tooltip resting on one region
  // through playback or a year step is refreshed here with that year's value.
  useEffect(() => {
    if (!mapHover) return
    setHoverTooltip((prev) => {
      if (!prev || prev.centroid) return prev
      const row = rowForPropsRef.current(mapHover.feature.properties ?? undefined)
      const owner = isProvinceData ? (row?.region ?? prev.provinceName) : prev.districtName
      return { ...prev, ...describeHoverRef.current(owner, row) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh on data or year, not on every hover
  }, [rowsByName, year])

  useEffect(() => {
    const layer = geoJsonRef.current
    if (!layer) return
    const styleFn = polygonStyle as unknown as StyleFunction
    applyGeoJsonStyle(layer, styleFn)
  }, [polygonStyle])

  // Lifted: the region under the cursor or hovered in another view (D64). Provincial data lifts every district of the province.
  const hoveredElsewhere = useHoveredElsewhere('map')
  const liftFeatures = useMemo<RegionFeature[]>(() => {
    const features = (activeChoroplethGeojson?.features ?? []) as RegionFeature[]
    const provinceOf = (f: RegionFeature) => (f.properties?.name ? DISTRICT_TO_PROVINCE[f.properties.name] : undefined)
    const named = (region: string) => features.filter((f) => {
      const props = f.properties ?? {}
      const keys = [props.name, props.district, isProvinceData ? provinceOf(f) : undefined]
      return keys.some((k) => k && k.toLowerCase() === region)
    })
    const held = heldRegion ? named(heldRegion) : []
    let hovered: RegionFeature[] = []
    if (mapHover) {
      hovered = isProvinceData && renderLevel !== 'province' && mapHover.region
        ? features.filter((f) => provinceOf(f)?.toLowerCase() === mapHover.region!.toLowerCase())
        : [mapHover.feature]
    } else if (hoveredElsewhere) {
      hovered = named(hoveredElsewhere)
    }
    if (held.length === 0) return hovered
    return [...held, ...hovered.filter((f) => !held.includes(f))]
  }, [mapHover, heldRegion, hoveredElsewhere, activeChoroplethGeojson, isProvinceData, renderLevel])

  // A region hovered or focused in another view (a Top Regions row, by mouse or keyboard) shows its value
  // on the map as well as lifting there: the keyboard's way to read a region on the map.
  const [viewTick, setViewTick] = useState(0)
  useEffect(() => {
    if (!mapInstance || !hoveredElsewhere) return undefined
    const bump = () => setViewTick((n) => n + 1)
    mapInstance.on('moveend zoomend', bump)
    return () => {
      mapInstance.off('moveend zoomend', bump)
    }
  }, [mapInstance, hoveredElsewhere])
  const echoPoint = useMemo(() => {
    if (!hoveredElsewhere || mapHover || !mapInstance || !activeChoroplethGeojson) return null
    const features = (activeChoroplethGeojson.features as RegionFeature[]).filter((f) => {
      const p = f.properties ?? {}
      const keys = renderLevel === 'city'
        ? [p.district, p.province]
        : [p.name, isProvinceData ? DISTRICT_TO_PROVINCE[p.name ?? ''] : undefined]
      return keys.some((k) => k && k.toLowerCase() === hoveredElsewhere)
    })
    if (features.length === 0) return null
    const point = mapInstance.latLngToContainerPoint(L.geoJSON(features as Feature[]).getBounds().getCenter())
    const size = mapInstance.getSize()
    return {
      x: Math.max(0, Math.min(point.x, size.x - TOOLTIP_MAX_W)),
      y: Math.max(0, Math.min(point.y, size.y - TOOLTIP_MAX_H)),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- viewTick re-reads the point after the reader pans or zooms
  }, [hoveredElsewhere, mapHover, mapInstance, activeChoroplethGeojson, renderLevel, isProvinceData, viewTick])
  const echoTooltip: HoverTooltipState | null = (() => {
    if (!echoPoint || !hoveredElsewhere || hoverTooltip) return null
    const row = rowsByName.get(hoveredElsewhere)
    const name = row?.region ?? model?.byName.get(hoveredElsewhere)?.name ?? null
    if (!name) return null
    const province = isProvinceData ? name : DISTRICT_TO_PROVINCE[name] ?? null
    return {
      centroid: false,
      provinceName: province,
      districtName: isProvinceData ? null : name,
      cityName: null,
      subtitle: isProvinceData ? 'Province' : province,
      ...describeHover(name, row),
      ...echoPoint,
    }
  })()
  const shownTooltip = hoverTooltip ?? echoTooltip

  // A click on the sea or anywhere off the regions lets the held region down.
  useEffect(() => {
    if (!mapInstance) return undefined
    // A click on a plant or circle is a click on something drawn on the region, not off it.
    const release = (e: LeafletMouseEvent) => {
      if (!(e.originalEvent.target as Element | null)?.closest?.(OWN_MARKS)) setHeldRegion(null)
    }
    // Escape lets it down from the keyboard.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHeldRegion(null)
    }
    const container = mapInstance.getContainer()
    mapInstance.on('click', release)
    container.addEventListener('keydown', onKey)
    return () => {
      mapInstance.off('click', release)
      container.removeEventListener('keydown', onKey)
    }
  }, [mapInstance])

  // Leaving a plant or circle for somewhere that is not the hovered region ends that hover (the canvas fires nothing over the sea).
  const mapHoverRef = useRef(mapHover)
  mapHoverRef.current = mapHover
  useEffect(() => {
    const container = mapInstance?.getContainer()
    if (!mapInstance || !container) return undefined
    const onOut = (e: MouseEvent) => {
      const current = mapHoverRef.current
      if (!current || !(e.target as Element | null)?.closest?.(OWN_MARKS)) return
      if ((e.relatedTarget as Element | null)?.closest?.(OWN_MARKS)) return
      const { lat, lng } = mapInstance.mouseEventToLatLng(e)
      const shape = current.feature
      if ((shape.geometry.type === 'Polygon' || shape.geometry.type === 'MultiPolygon') && booleanPointInPolygon([lng, lat], shape as Feature<Polygon | MultiPolygon>)) return
      setMapHover(null)
      if (current.region) hoverLeave(current.region, 'map')
    }
    container.addEventListener('mouseout', onOut)
    return () => container.removeEventListener('mouseout', onOut)
  }, [mapInstance])

  const selectedNames = useMemo(
    () => new Set((selectedOutline?.geojson.features ?? []).map((f) => (f.properties?.name ?? '').toLowerCase())),
    [selectedOutline],
  )
  const liftedNames = useMemo(() => new Set(liftFeatures.flatMap((f) => {
    const name = f.properties?.name ?? ''
    return [name.toLowerCase(), (DISTRICT_TO_PROVINCE[name] ?? '').toLowerCase()]
  })), [liftFeatures])
  const liftsSelection = liftFeatures.some((f) => selectedNames.has((f.properties?.name ?? '').toLowerCase()))
  const liftRenderer = useMemo(() => L.svg({ pane: LIFT_PANE }), [])
  const bedRenderer = useMemo(() => L.svg({ pane: MAP_PANES.bed.name }), [])
  const bedLayerOptions = { renderer: bedRenderer } as object
  // Circles draw in SVG, not canvas: only the circles take the pointer, so the regions below keep their hover.
  const symbolRenderer = useMemo(() => L.svg({ pane: MAP_PANES.symbols.name }), [])
  const symbolLayerOptions = { renderer: symbolRenderer } as object
  // Leaflet reads `renderer` when it creates each path, so it must be a layer option.
  const liftLayerOptions = { renderer: liftRenderer } as object
  // A light edge in both themes; the selection keeps its yellow-over-dark outline (DESIGN.md: yellow = selected).
  const liftEdge = isDarkMode ? themeTokens(true).ink : themeTokens(false).boundary
  const pinIndex = (name: string) => comparisonRegions.findIndex((r) => r.toLowerCase() === name)
  // The footprint under a lifted region is sea: every class colour is tested clear of it, so a sliver never reads as a class.
  const bedStyle = (): PathOptions => {
    const tokens = themeTokens(isDarkMode)
    return {
      fillColor: tokens.sea,
      fillOpacity: 1,
      color: tokens.boundary,
      weight: 1,
      opacity: 1,
      lineJoin: 'round',
    }
  }
  const liftStyle = (feature: RegionFeature): PathOptions => {
    const base = polygonStyle(feature)
    const name = (feature.properties?.name ?? '').toLowerCase()
    const selected = selectedNames.has(name)
    const pin = pinIndex(name)
    // The exact class colour, opaque: the lifted sheet shows the published stop, never a mix (D24).
    const fill = typeof base.fillColor === 'string' && base.fillColor !== 'transparent' && (base.fillOpacity ?? 0) > 0 ? base.fillColor : null
    return {
      fill: fill !== null,
      fillColor: fill ?? undefined,
      fillOpacity: 1,
      color: selected ? MAP_SELECTION.companion : pin >= 0 ? themeTokens(isDarkMode).surface : liftEdge,
      weight: selected ? MAP_SELECTION.companionWeight : pin >= 0 ? pinEmphasis(pin, comparisonRegions.length).weight + 2.5 : 1.5,
      opacity: 1,
      lineJoin: 'round',
    }
  }
  // Outlines drawn above the clipped lines: the selection's yellow, or a pinned region's dashed ink.
  const liftOutline = (feature: RegionFeature): PathOptions | null => {
    const name = (feature.properties?.name ?? '').toLowerCase()
    if (selectedNames.has(name)) return { color: MAP_SELECTION.outline, weight: MAP_SELECTION.outlineWeight, fill: false, opacity: 1, lineJoin: 'round' }
    // A lifted pin keeps its resting look: ink dashes over the surface-coloured edge.
    const pin = pinIndex(name)
    if (pin >= 0) return { color: themeTokens(isDarkMode).ink, weight: pinEmphasis(pin, comparisonRegions.length).weight, dashArray: '6 4', fill: false, opacity: 1 }
    return null
  }

  // Lifted fills feed the clip path; they go to the back so the clipped lines draw over them.
  const [liftFills, setLiftFills] = useState<ReadonlySet<L.GeoJSON>>(() => new Set())
  const [liftVersion, setLiftVersion] = useState(0)
  useLiftClip(liftRenderer, liftFills, liftVersion)
  const onLiftFillAdd = useCallback((e: L.LeafletEvent) => {
    const group = e.target as L.GeoJSON
    group.eachLayer((l) => (l as L.Path).bringToBack())
    // react-leaflet drops handlers before it removes a layer, so `remove` never arrives: prune here.
    setLiftFills((current) => new Set(Array.from(current).filter((g) => mapInstance?.hasLayer(g))).add(group))
    setLiftVersion((v) => v + 1)
  }, [mapInstance])
  const onLiftOutlineAdd = useCallback((e: L.LeafletEvent) => {
    (e.target as L.GeoJSON).eachLayer((l) => (l as L.Path).bringToFront())
  }, [])

  // The lifted region's smaller screen dimension: small regions get no redrawn names and no dwell soften.
  const [liftBoxPx, setLiftBoxPx] = useState(0)
  useEffect(() => {
    const pane = mapInstance?.getPane(LIFT_PANE)
    if (!mapInstance || !pane) return undefined
    if (liftFeatures.length === 0) {
      delete pane.dataset.lifted
      setLiftFills((current) => (current.size === 0 ? current : new Set()))
      setLiftBoxPx(0)
      return undefined
    }
    const measure = () => {
      const bounds = L.geoJSON(liftFeatures as Feature[]).getBounds()
      const a = mapInstance.latLngToLayerPoint(bounds.getNorthWest())
      const b = mapInstance.latLngToLayerPoint(bounds.getSouthEast())
      setLiftBoxPx(Math.min(Math.abs(b.x - a.x), Math.abs(b.y - a.y)))
    }
    measure()
    pane.dataset.lifted = ''
    mapInstance.on('zoomend viewreset', measure)
    return () => {
      mapInstance.off('zoomend viewreset', measure)
    }
  }, [mapInstance, liftFeatures])

  // Regions whose circle rides with the lift: the lifted districts, or their province for provincial data.
  const liftedOwners = useMemo(() => new Set(liftFeatures.flatMap((f) => {
    const name = f.properties?.name ?? ''
    return isProvinceData && renderLevel !== 'province' ? [name, DISTRICT_TO_PROVINCE[name] ?? ''] : [name]
  }).map((n) => n.toLowerCase())), [liftFeatures, isProvinceData, renderLevel])

  // Labels redraw on the lifted region after it holds still briefly.
  const liftKey = liftFeatures.map((f) => `${f.properties?.name ?? ''}|${f.properties?.district ?? ''}`).join(',')
  const [liftSettled, setLiftSettled] = useState(false)
  const lift = useMemo(() => ({ renderer: liftRenderer, features: liftFeatures, settled: liftSettled && liftBoxPx >= LIFT_LABEL_MIN_PX }), [liftRenderer, liftFeatures, liftSettled, liftBoxPx])
  useEffect(() => {
    setLiftSettled(false)
    if (!liftKey) return undefined
    const timer = window.setTimeout(() => setLiftSettled(true), LIFT_LABEL_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [liftKey])

  // After a dwell the rest of the map softens, but only when enough context layers are drawn to crowd the lifted region.
  const softenOnDwell = [showRivers, showBasins, showPlants, showGrid].filter(Boolean).length >= 3
  const [dwell, setDwell] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setDwell(Boolean(mapHover)), mapHover ? DWELL_MS : DWELL_RELEASE_MS)
    return () => window.clearTimeout(timer)
  }, [mapHover])
  useEffect(() => {
    mapInstance?.getContainer().classList.toggle('map-dwell', softenOnDwell && liftBoxPx >= LIFT_SOFTEN_MIN_PX && dwell && Boolean(mapHover))
  }, [mapInstance, dwell, mapHover, softenOnDwell, liftBoxPx])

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
        // Low floor keeps the whole coastline visible in short or portrait panels.
        minZoom={6}
        maxZoom={14}
        maxBounds={SRI_LANKA_BOUNDS}
        // Soft edge: no hard snap-back over coastal water.
        maxBoundsViscosity={0.2}
        zoomControl={false}
        attributionControl={false}
        worldCopyJump={false}
        /* Shift is the pin modifier, so Leaflet's Shift+drag box zoom and Shift+double-click zoom are off. */
        boxZoom={false}
        doubleClickZoom={false}
        zoomAnimation={false}
        fadeAnimation={false}
        markerZoomAnimation={false}
        /* Canvas: one canvas for the choropleth instead of ~25 SVG paths, so pan and zoom don't repaint every polygon. */
        preferCanvas
        /* Half-step zoom and a slower wheel, so a notch is not a full level. */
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

        {/* Pinned regions: a dashed ink outline over a light companion, so it reads on any class colour. The newest pin is strongest. */}
        {pinnedOutlines.filter((p) => !liftedNames.has(p.name)).map((p) => {
          const { weight, opacity } = pinEmphasis(p.index, comparisonRegions.length)
          const tokens = themeTokens(isDarkMode)
          return (
            <Fragment key={`pin-${renderLevel}-${p.name}-${p.index}-${comparisonRegions.length}-${geoJsonKey}`}>
              <GeoJSON data={p.geojson} interactive={false} style={() => ({ color: tokens.surface, weight: weight + 2.5, fill: false, opacity, lineJoin: 'round' })} />
              <GeoJSON data={p.geojson} interactive={false} style={() => ({ color: tokens.ink, weight, dashArray: '6 4', fill: false, opacity, lineJoin: 'round' })} />
            </Fragment>
          )
        })}

        <Pane name={MAP_PANES.bed.name} style={{ zIndex: MAP_PANES.bed.zIndex, pointerEvents: 'none' }}>
          {liftFeatures.map((feature, i) => (
            <GeoJSON
              key={`bed-${geoJsonKey}-${feature.properties?.name ?? i}-${feature.properties?.district ?? ''}-${isDarkMode}`}
              data={feature}
              interactive={false}
              style={bedStyle}
              {...bedLayerOptions}
            />
          ))}
        </Pane>

        <Pane name={LIFT_PANE} style={{ zIndex: MAP_PANES.lift.zIndex, pointerEvents: 'none' }}>
          {liftFeatures.map((feature, i) => {
            const name = feature.properties?.name ?? String(i)
            const outline = liftOutline(feature)
            const key = `lift-${geoJsonKey}-${name}-${feature.properties?.district ?? ''}`
            return (
              <Fragment key={key}>
                <GeoJSON data={feature} interactive={false} style={() => liftStyle(feature)} eventHandlers={{ add: onLiftFillAdd }} {...liftLayerOptions} />
                {outline && <GeoJSON data={feature} interactive={false} style={() => outline} eventHandlers={{ add: onLiftOutlineAdd }} {...liftLayerOptions} />}
              </Fragment>
            )
          })}
        </Pane>

        <PlainDoubleClickZoom />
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
          lift={lift}
        />

        {/* The lifted region's circle rides up with it; the original stays below. */}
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
          const row = rowsByName.get(regionName.toLowerCase())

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
                click: (e: LeafletMouseEvent) => {
                  onRegionSelect(regionName)
                  if (!e.originalEvent.shiftKey) setHeldRegion(regionName.toLowerCase())
                },
                mouseover: (e: LeafletMouseEvent) => {
                  centroidHoverRef.current = regionName
                  hoverEnter(regionName, 'map')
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
            Loading local area boundaries…
          </span>
        </div>
      )}

      {boundaryError === renderLevel && !activeChoroplethGeojson && (
        <div className="pointer-events-none absolute inset-0 z-[var(--layer-map-overlay)] flex items-center justify-center p-4">
          <div role="alert" className="pointer-events-auto max-w-xs rounded border border-rule bg-surface px-4 py-3 text-s text-ink-2 shadow-float">
            <p className="font-semibold text-ink">Couldn&apos;t load the {renderLevel === 'city' ? 'local area' : renderLevel} boundaries, so the map has nothing to shade.</p>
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

      {shownTooltip && (() => {
        const hoverTooltip = shownTooltip
        return (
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
                : (isProvinceData ? hoverTooltip.provinceName : hoverTooltip.districtName) ?? hoverTooltip.provinceName ?? hoverTooltip.cityName}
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
        )
      })()}
    </div>
  )
}
