'use client'

import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import { CircleMarker, GeoJSON, Marker, Popup, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import type { Feature, FeatureCollection, Geometry, LineString, MultiLineString, MultiPolygon, Point, Polygon, Position } from 'geojson'
import type { PathOptions } from 'leaflet'
import { useShallow } from 'zustand/react/shallow'
import type { MeasureSpec } from '@/types'
import { useAppStore } from '@/store'
import { formatValue } from '@/lib/formatDataValue'
import { basinPart, gridPart, plantCategory, PLANT_RIM, REFERENCE_LAYER_STYLE, riverPart } from '@/lib/mapLayerPalette'
import { themeTokens } from '@/lib/themeTokens'
import { GEM_WIKI_ATTRIBUTION, gemWikiLink } from '@/lib/gemWiki'
import { CARD_PANE, hiddenArea, MAP_PANES, placeCard, type Box, type CardSide } from '@/lib/mapPanes'
import { booleanPointInPolygon } from '@turf/turf'

const MEGAWATTS: MeasureSpec = { kind: 'quantity', unit: 'MW', scale: 1, additive: true }
/** Largest plant circle (px); circle area is proportional to capacity up to it (R8.1). */
const PLANT_R_MAX = 16
/** Smallest drawn circle, so mini-hydro plants stay visible and clickable. */
const PLANT_R_MIN = 2.5
/** Pane order and the reasons for it: src/lib/mapPanes.ts. */
const LABEL_PANE = MAP_PANES.labels.name
const LINE_PANE = MAP_PANES.lines.name
const PLANT_PANE = MAP_PANES.plants.name
/** At most this many names on a lifted region: up to two basins (largest first), then rivers by longest stretch. */
const LIFT_NAMES = 4
const LIFT_BASIN_NAMES = 2
const NO_SHAPES: ReadonlyArray<Feature<Polygon | MultiPolygon>> = []
/** Class on the line copies in the lift pane; globals.css clips it to the lifted region. */
const LIFT_CLIPPED = 'region-lift-clipped'

const PUBLIC_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

/** `tier` (1 = major named main stem) from the current build; `ord` from the older one. */
type RiverProps = { name?: string | null; tier?: 1 | 2 | 3; lengthKm?: number; basin?: string | null; ord?: number }
type GridProps = { kv?: number | null }
type BasinProps = { name?: string; areaKm2?: number; named?: boolean; rank?: number; labelLon?: number; labelLat?: number }
type PlantProps = {
  name?: string
  segment?: 'hydro' | 'solar' | 'wind' | string
  firm?: string
  capMw?: number | null
  river?: string | null
  /** True for agent-geocoded CEB plants placed at town/locality level (not surveyed). */
  approx?: boolean
  confidence?: string | null
  source?: string | null
}

interface MapDataLayersProps {
  showRivers: boolean
  showPlants: boolean
  showGrid: boolean
  showBasins: boolean
  isDark: boolean
  /**
   * The hovered region's lift: line copies drawn with its renderer, clipped to the region, rise with
   * it; once `settled`, the names of the lines on it and the plants inside it are drawn there too.
   */
  lift?: { renderer: L.Renderer; features: ReadonlyArray<Feature<Geometry>>; settled: boolean }
}

function useGeoLayer<T>(url: string, enabled: boolean): FeatureCollection<Geometry, T> | null {
  const [data, setData] = useState<FeatureCollection<Geometry, T> | null>(null)
  useEffect(() => {
    if (!enabled || data) return
    let cancelled = false
    void fetch(url)
      .then((r) => r.json() as Promise<FeatureCollection<Geometry, T>>)
      .then((d) => {
        if (!cancelled) setData(d)
      })
      .catch(() => {
        if (!cancelled) setData(null)
      })
    return () => {
      cancelled = true
    }
  }, [url, enabled, data])
  return data
}

function riverTier(p: RiverProps | undefined): 1 | 2 | 3 {
  if (p?.tier) return p.tier
  const ord = p?.ord ?? 4
  return ord >= 6 ? 1 : ord >= 5 ? 2 : 3
}

function useZoom(): number {
  const map = useMap()
  const [zoom, setZoom] = useState(() => map.getZoom())
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) })
  return zoom
}

function usePane(name: string, zIndex: number): boolean {
  const map = useMap()
  const [ready, setReady] = useState(Boolean(map.getPane(name)))
  useEffect(() => {
    if (!map.getPane(name)) {
      const pane = map.createPane(name)
      pane.style.zIndex = String(zIndex)
      pane.style.pointerEvents = 'none'
    }
    setReady(true)
  }, [map, name, zIndex])
  return ready
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

function labelIcon(text: string, kind: 'river' | 'basin', angle = 0, extraClass = ''): L.DivIcon {
  return L.divIcon({
    className: `map-label map-label-${kind}${extraClass ? ` ${extraClass}` : ''}`,
    html: `<span style="transform: translate(-50%, -50%) rotate(${angle.toFixed(1)}deg)">${escapeHtml(text)}</span>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  })
}

/** The longest part of a (multi)line, and the point and screen angle at its middle. */
function lineLabelPlacement(geometry: LineString | MultiLineString): { at: [number, number]; angle: number } | null {
  const parts: Position[][] = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
  let best: Position[] | null = null
  let bestLength = 0
  const segLength = (a: Position, b: Position) => Math.hypot((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1])
  for (const part of parts) {
    let len = 0
    for (let i = 1; i < part.length; i += 1) len += segLength(part[i - 1], part[i])
    if (len > bestLength) {
      best = part
      bestLength = len
    }
  }
  if (!best || best.length < 2) return null
  let walked = 0
  for (let i = 1; i < best.length; i += 1) {
    const step = segLength(best[i - 1], best[i])
    if (walked + step >= bestLength / 2) {
      const t = step > 0 ? (bestLength / 2 - walked) / step : 0
      const [x0, y0] = best[i - 1]
      const [x1, y1] = best[i]
      // Read the angle over a wider window than one vertex, so a wiggle does not tip the label.
      const a = best[Math.max(0, i - 4)]
      const b = best[Math.min(best.length - 1, i + 3)]
      let angle = (-Math.atan2(b[1] - a[1], (b[0] - a[0]) * Math.cos((y0 * Math.PI) / 180)) * 180) / Math.PI
      if (angle > 90) angle -= 180
      if (angle < -90) angle += 180
      return { at: [y0 + (y1 - y0) * t, x0 + (x1 - x0) * t], angle }
    }
    walked += step
  }
  return null
}

function polygonFallbackPoint(geometry: Polygon | MultiPolygon): [number, number] {
  const rings = geometry.type === 'Polygon' ? [geometry.coordinates[0]] : geometry.coordinates.map((p) => p[0])
  const ring = rings.reduce((a, b) => (b.length > a.length ? b : a), rings[0])
  const sum = ring.reduce((acc, [x, y]) => [acc[0] + x, acc[1] + y], [0, 0])
  return [sum[1] / ring.length, sum[0] / ring.length]
}

const POPUP_SIDES: CardSide[] = ['top', 'bottom', 'right', 'left']
/** Leaflet's default popup offset; the placement adds to it. */
const POPUP_OFFSET: [number, number] = [0, 7]

const toBox = (r: DOMRect): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })

/** Everything drawn over the map that a popup must not open under: the floating panels and Leaflet's own controls. */
function mapObstacles(map: L.Map): Box[] {
  const container = map.getContainer()
  const canvas = container.closest('#main-content') ?? container.parentElement
  const panels = canvas
    ? Array.from(canvas.querySelectorAll<HTMLElement>('[data-map-overlay-role]')).filter((el) => !el.parentElement?.closest('[data-map-overlay-role]'))
    : []
  return [...panels, ...Array.from(container.querySelectorAll<HTMLElement>('.leaflet-control'))]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map(toBox)
}

/** Open the popup on the side of its point that no panel covers; its pointer moves with it. */
function placePopup(map: L.Map, popup: L.Popup) {
  const el = popup.getElement()
  const latlng = popup.getLatLng()
  const wrapper = el?.querySelector<HTMLElement>('.leaflet-popup-content-wrapper')
  const tip = el?.querySelector<HTMLElement>('.leaflet-popup-tip-container')
  if (!el || !latlng || !wrapper || !tip) return
  // Measure from Leaflet's own placement: centred above the point.
  POPUP_SIDES.forEach((side) => el.classList.remove(`map-popup-${side}`))
  tip.style.left = ''
  tip.style.top = ''
  tip.style.marginLeft = ''
  popup.options.offset = L.point(POPUP_OFFSET)
  popup.update()
  const start = wrapper.getBoundingClientRect()
  const mapBox = map.getContainer().getBoundingClientRect()
  const local = map.latLngToContainerPoint(latlng)
  const point = { x: mapBox.left + local.x, y: mapBox.top + local.y }
  const gap = point.y - start.bottom
  const placed = placeCard({ width: start.width, height: start.height }, point, mapObstacles(map), toBox(mapBox), { gap, tipInset: 18 })
  popup.options.offset = L.point(POPUP_OFFSET[0] + placed.box.left - start.left, POPUP_OFFSET[1] + placed.box.top - start.top)
  el.classList.add(`map-popup-${placed.side}`)
  // The pointer (a 40 × 20 box, turned by globals.css for the other sides) stays on the point.
  if (placed.side === 'top' || placed.side === 'bottom') {
    tip.style.marginLeft = `${-20 - placed.slide}px`
  } else {
    tip.style.top = `${point.y - placed.box.top - 10}px`
    tip.style.left = placed.side === 'right' ? '-30px' : `${start.width - 10}px`
    tip.style.marginLeft = '0px'
  }
  popup.update()
}

/** A tooltip takes the first of top, bottom, right and left where nothing covers it. */
function placeTooltip(map: L.Map, tooltip: L.Tooltip) {
  const el = tooltip.getElement()
  if (!el) return
  const panels = mapObstacles(map)
  const mapBox = toBox(map.getContainer().getBoundingClientRect())
  let best: { side: CardSide; hidden: number } | null = null
  for (const side of POPUP_SIDES) {
    tooltip.options.direction = side
    tooltip.update()
    const hidden = hiddenArea(toBox(el.getBoundingClientRect()), panels, mapBox)
    if (!best || hidden < best.hidden) best = { side, hidden }
    if (hidden === 0) return
  }
  if (best) {
    tooltip.options.direction = best.side
    tooltip.update()
  }
}

/**
 * Popups and tooltips open clear of the floating panels. The camera never pans to make room
 * (opening something must not move the map), so each card picks the side of its point with room.
 */
function KeepCardsClear() {
  const map = useMap()
  // The card pane sits outside the map pane, so it copies the map pane's pan offset after every move.
  useEffect(() => {
    const pane = map.getPane(CARD_PANE) ?? map.createPane(CARD_PANE, map.getContainer())
    pane.style.zIndex = 'var(--layer-map-tooltip)'
    const follow = () => {
      const mapPane = map.getPane('mapPane')
      if (mapPane) L.DomUtil.setPosition(pane, L.DomUtil.getPosition(mapPane))
    }
    follow()
    map.on('move zoom viewreset zoomend resize', follow)
    return () => {
      map.off('move zoom viewreset zoomend resize', follow)
    }
  }, [map])
  useEffect(() => {
    let open: L.Popup | null = null
    // React fills the popup after Leaflet opens it, so it is placed again when its content arrives.
    // (A mutation observer, not a resize observer: those wait for a paint, which a background tab never makes.)
    // Records made by the placement itself are dropped, so a placement never triggers another.
    const filled = new MutationObserver(() => {
      if (open) placePopup(map, open)
      filled.takeRecords()
    })
    const onPopupOpen = (e: L.PopupEvent) => {
      open = e.popup
      const content = e.popup.getElement()?.querySelector('.leaflet-popup-content')
      if (content) filled.observe(content, { childList: true, subtree: true, characterData: true })
      placePopup(map, e.popup)
    }
    const onPopupClose = (e: L.PopupEvent) => {
      if (open !== e.popup) return
      open = null
      filled.disconnect()
    }
    const tooltipFills = new Map<L.Tooltip, MutationObserver>()
    const onTooltipOpen = (e: L.TooltipEvent) => {
      const el = e.tooltip.getElement()
      if (el && !tooltipFills.has(e.tooltip)) {
        const observer = new MutationObserver(() => {
          placeTooltip(map, e.tooltip)
          observer.takeRecords()
        })
        observer.observe(el, { childList: true, subtree: true, characterData: true })
        tooltipFills.set(e.tooltip, observer)
      }
      placeTooltip(map, e.tooltip)
    }
    const onTooltipClose = (e: L.TooltipEvent) => {
      tooltipFills.get(e.tooltip)?.disconnect()
      tooltipFills.delete(e.tooltip)
    }
    // The reader panned or zoomed with a popup open: it finds room again.
    const onMoveEnd = () => {
      if (open) placePopup(map, open)
    }
    map.on('popupopen', onPopupOpen)
    map.on('popupclose', onPopupClose)
    map.on('tooltipopen', onTooltipOpen)
    map.on('tooltipclose', onTooltipClose)
    map.on('moveend', onMoveEnd)
    return () => {
      filled.disconnect()
      tooltipFills.forEach((observer) => observer.disconnect())
      map.off('popupopen', onPopupOpen)
      map.off('popupclose', onPopupClose)
      map.off('tooltipopen', onTooltipOpen)
      map.off('tooltipclose', onTooltipClose)
      map.off('moveend', onMoveEnd)
    }
  }, [map])
  return null
}

/** Basins named at each zoom: the largest at island scale, more as the reader zooms in. */
function basinRankLimit(zoom: number): number {
  if (zoom <= 8) return 12
  if (zoom <= 9) return 30
  return Infinity
}

/**
 * Reference layers (rivers, basins, CEB grid, plants), each fetched when first switched on.
 * Lines and labels ignore the pointer so the choropleth keeps hover and selection; plants show
 * capacity on hover and a Global Energy Monitor link on click.
 */
const MapDataLayers = memo(function MapDataLayers({ showRivers, showPlants, showGrid, showBasins, isDark, lift }: MapDataLayersProps) {
  const liftRenderer = lift?.renderer
  const rivers = useGeoLayer<RiverProps>(`${PUBLIC_BASE_PATH}/data/sri-lanka-rivers.geojson`, showRivers)
  const grid = useGeoLayer<GridProps>(`${PUBLIC_BASE_PATH}/data/sri-lanka-grid.geojson`, showGrid)
  const plants = useGeoLayer<PlantProps>(`${PUBLIC_BASE_PATH}/data/sri-lanka-power-plants.geojson`, showPlants)
  const basins = useGeoLayer<BasinProps>(`${PUBLIC_BASE_PATH}/data/sri-lanka-basins.geojson`, showBasins)
  const { plantCategories, showRiverLabels, showBasinLabels, referenceParts } = useAppStore(useShallow((s) => ({
    plantCategories: s.plantCategories,
    showRiverLabels: s.showRiverLabels,
    showBasinLabels: s.showBasinLabels,
    referenceParts: s.referenceParts,
  })))
  const zoom = useZoom()
  const labelPane = usePane(LABEL_PANE, MAP_PANES.labels.zIndex)
  const linePane = usePane(LINE_PANE, MAP_PANES.lines.zIndex)
  const plantPane = usePane(PLANT_PANE, MAP_PANES.plants.zIndex)
  // SVG, not canvas: only the drawn circles take the pointer, so the regions below keep their hover.
  const plantRenderer = useMemo(() => (plantPane ? L.svg({ pane: PLANT_PANE }) : null), [plantPane])

  const layer = isDark ? REFERENCE_LAYER_STYLE.dark : REFERENCE_LAYER_STYLE.light
  const tokens = themeTokens(isDark)
  const riverColor = layer.river
  const gridColor = layer.grid
  const basinColor = layer.basin
  const rim = isDark ? PLANT_RIM.dark : PLANT_RIM.light

  const riverTiers = useMemo(() => {
    const byTier: Record<1 | 2 | 3, Feature<LineString | MultiLineString, RiverProps>[]> = { 1: [], 2: [], 3: [] }
    for (const f of (rivers as FeatureCollection<LineString | MultiLineString, RiverProps> | null)?.features ?? []) byTier[riverTier(f.properties)].push(f)
    const fc = (features: Feature<LineString | MultiLineString, RiverProps>[]): FeatureCollection<LineString | MultiLineString, RiverProps> => ({ type: 'FeatureCollection', features })
    return { 1: fc(byTier[1]), 2: fc(byTier[2]), 3: fc(byTier[3]) }
  }, [rivers])

  const riverLabels = useMemo(() => {
    const seen = new Set<string>()
    return riverTiers[1].features.flatMap((f) => {
      const name = f.properties.name?.trim()
      if (!name || seen.has(name)) return []
      seen.add(name)
      const place = lineLabelPlacement(f.geometry)
      return place ? [{ name, ...place }] : []
    })
  }, [riverTiers])

  // Rank by area, so "the largest 12" is the same set for borders and names.
  const basinsByArea = useMemo(() => {
    const features = (basins as FeatureCollection<Polygon | MultiPolygon, BasinProps> | null)?.features ?? []
    return [...features].sort((a, b) => (b.properties.areaKm2 ?? 0) - (a.properties.areaKm2 ?? 0))
  }, [basins])
  const partsKey = referenceParts.join(',')
  const shownBasins = useMemo<FeatureCollection<Polygon | MultiPolygon, BasinProps>>(
    () => ({ type: 'FeatureCollection', features: basinsByArea.filter((_, i) => referenceParts.includes(basinPart(i + 1))) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- partsKey stands for referenceParts
    [basinsByArea, partsKey],
  )

  const basinLabels = useMemo(() => {
    const named = basinsByArea.filter((f) => f.properties.named !== false && f.properties.name)
    return named.map((f, i) => ({
      name: f.properties.name as string,
      rank: f.properties.rank ?? i + 1,
      at: (f.properties.labelLat !== undefined && f.properties.labelLon !== undefined
        ? [f.properties.labelLat, f.properties.labelLon]
        : polygonFallbackPoint(f.geometry)) as [number, number],
    }))
  }, [basinsByArea])

  const shownGrid = useMemo<FeatureCollection<LineString, GridProps> | null>(() => {
    const fc = grid as FeatureCollection<LineString, GridProps> | null
    return fc ? { type: 'FeatureCollection', features: fc.features.filter((f) => referenceParts.includes(gridPart(f.properties?.kv))) } : null
    // eslint-disable-next-line react-hooks/exhaustive-deps -- partsKey stands for referenceParts
  }, [grid, partsKey])
  const tiers = ([1, 2, 3] as const).filter((t) => referenceParts.includes(riverPart(t)))

  // One scale for all plants: area proportional to capacity against the largest.
  const maxCapacity = useMemo(() => {
    let max = 0
    for (const f of (plants as FeatureCollection<Point, PlantProps> | null)?.features ?? []) {
      const cap = f.properties.capMw
      if (typeof cap === 'number' && cap > max) max = cap
    }
    return max
  }, [plants])

  // Zoom-aware weights: main stems at island scale, streams as the reader zooms in.
  const zoomStep = Math.max(0, Math.min(3, zoom - 8))
  const majorStyle: PathOptions = { color: riverColor, weight: 2 + 0.6 * zoomStep, opacity: 0.95, lineCap: 'round', lineJoin: 'round', interactive: false }
  // Casing: river blue is close to the middle classes in lightness (contrast 1.1 to 1.3) and a 2px line reads by lightness. Kept slim so it reads as an edge.
  const casingStyle: PathOptions = { color: tokens.surface, weight: 2 + 0.6 * zoomStep + 1.6, opacity: isDark ? 0.35 : 0.65, lineCap: 'round', lineJoin: 'round', interactive: false }
  const minorStyle: PathOptions = { color: riverColor, weight: 1 + 0.25 * zoomStep, opacity: 0.7, interactive: false }
  const streamStyle: PathOptions = { color: riverColor, weight: 0.7, opacity: 0.45, interactive: false }

  // Non-interactive, so an invisible basin fill cannot steal hover, tap or keyboard selection from the choropleth.
  const basinStyle = (): PathOptions => ({
    color: basinColor,
    weight: 1.3,
    opacity: 0.85,
    dashArray: '5 4',
    fill: false,
    interactive: false,
  })

  const gridStyle = (feature?: Feature<Geometry, GridProps>): PathOptions => {
    const kv = feature?.properties?.kv ?? 0
    const weight = kv >= 220 ? 2.2 : kv >= 132 ? 1.5 : 1
    return { color: gridColor, weight, opacity: kv >= 132 ? 0.85 : 0.55, dashArray: '1 3', interactive: false }
  }

  const visiblePlants = useMemo(
    () => ((plants as FeatureCollection<Point, PlantProps> | null)?.features ?? []).filter((f) => plantCategories.includes(plantCategory(f.properties.segment).id)),
    [plants, plantCategories],
  )
  // Names follow zoom, and never name a basin whose border is hidden.
  const basinLimit = basinRankLimit(zoom)
  const basinNamed = (rank: number) => rank <= basinLimit && referenceParts.includes(basinPart(rank))

  // Once settled: the longest stretch of each named river inside the lifted region, basins whose name point is inside, and plants inside.
  const liftFeatures = lift?.features
  const liftSettled = Boolean(lift?.settled)
  const liftShapes = useMemo(
    () => (liftFeatures ?? []).filter((f): f is Feature<Polygon | MultiPolygon> => f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'),
    [liftFeatures],
  )
  // A region still lifted keeps its names while the lift settles on another (a held region under a passing hover).
  const namedShapes = useRef(NO_SHAPES)
  const liftPolygons = useMemo(() => {
    const next = liftSettled ? liftShapes : namedShapes.current.filter((shape) => liftShapes.includes(shape))
    namedShapes.current = next.length > 0 ? next : NO_SHAPES
    return namedShapes.current
  }, [liftSettled, liftShapes])
  const liftLabels = useMemo(() => {
    if (liftPolygons.length === 0) return []
    const inside = (p: Position) => liftPolygons.some((poly) => booleanPointInPolygon(p as [number, number], poly))
    const labels: Array<{ kind: 'river' | 'basin'; name: string; at: [number, number]; angle: number }> = []
    if (showBasins && showBasinLabels) {
      basinLabels
        .filter((b) => referenceParts.includes(basinPart(b.rank)) && inside([b.at[1], b.at[0]]))
        .sort((a, b) => a.rank - b.rank)
        .slice(0, LIFT_BASIN_NAMES)
        .forEach((b) => labels.push({ kind: 'basin', name: b.name, at: b.at, angle: 0 }))
    }
    const riverSlots = LIFT_NAMES - labels.length
    if (showRivers && showRiverLabels) {
      const best = new Map<string, { run: Position[]; length: number }>()
      for (const tier of tiers) {
        for (const f of riverTiers[tier].features) {
          const name = f.properties.name?.trim()
          if (!name) continue
          const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates
          for (const part of parts) {
            let run: Position[] = []
            const consider = () => {
              if (run.length < 3) return
              let length = 0
              for (let i = 1; i < run.length; i += 1) length += Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1])
              if (length > (best.get(name)?.length ?? 0)) best.set(name, { run, length })
            }
            for (const p of part) {
              if (inside(p)) run.push(p)
              else {
                consider()
                run = []
              }
            }
            consider()
          }
        }
      }
      // A name needs room: only stretches at least a quarter of the region's span, the longest few.
      const [minX, minY, maxX, maxY] = liftPolygons.reduce((b, poly) => {
        const rings = poly.geometry.type === 'Polygon' ? [poly.geometry.coordinates[0]] : poly.geometry.coordinates.map((c) => c[0])
        for (const ring of rings) for (const [x, y] of ring) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]
        return b
      }, [Infinity, Infinity, -Infinity, -Infinity])
      const span = Math.hypot(maxX - minX, maxY - minY)
      Array.from(best.entries())
        // A basin already named after its river says it once.
        .filter(([name, b]) => b.length >= span * 0.25 && !labels.some((l) => l.name === name))
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, riverSlots)
        .forEach(([name, { run }]) => {
          const place = lineLabelPlacement({ type: 'LineString', coordinates: run })
          if (place) labels.push({ kind: 'river', name, ...place })
        })
    }
    return labels
    // eslint-disable-next-line react-hooks/exhaustive-deps -- partsKey stands for referenceParts; tiers follows it
  }, [liftPolygons, showRivers, showRiverLabels, showBasins, showBasinLabels, riverTiers, basinLabels, partsKey])
  const liftedPlants = useMemo(
    // Plants ride up with the lift at once: the lifted fill covers the originals, so waiting would blink them out.
    () => (liftShapes.length === 0 ? [] : visiblePlants.filter((f) => liftShapes.some((poly) => booleanPointInPolygon(f.geometry.coordinates as [number, number], poly)))),
    [liftShapes, visiblePlants],
  )

  return (
    <>
      <KeepCardsClear />
      {linePane && showBasins && basins && (
        <GeoJSON
          key={`basins-${isDark}-${partsKey}`}
          data={shownBasins}
          style={basinStyle as () => PathOptions}
          pane={LINE_PANE}
          interactive={false}
        />
      )}

      {linePane && showGrid && shownGrid && (
        <GeoJSON
          key={`grid-${isDark}-${partsKey}`}
          data={shownGrid}
          style={gridStyle as (f?: Feature<Geometry, Record<string, unknown>>) => PathOptions}
          pane={LINE_PANE}
          interactive={false}
        />
      )}

      {linePane && showRivers && rivers && (
        <>
          {tiers.includes(3) && zoom >= 9 && <GeoJSON key={`rivers-3-${isDark}`} data={riverTiers[3]} style={() => streamStyle} pane={LINE_PANE} interactive={false} />}
          {tiers.includes(2) && <GeoJSON key={`rivers-2-${isDark}-${zoomStep}`} data={riverTiers[2]} style={() => minorStyle} pane={LINE_PANE} interactive={false} />}
          {tiers.includes(1) && <GeoJSON key={`rivers-1c-${isDark}-${zoomStep}`} data={riverTiers[1]} style={() => casingStyle} pane={LINE_PANE} interactive={false} />}
          {tiers.includes(1) && <GeoJSON key={`rivers-1-${isDark}-${zoomStep}`} data={riverTiers[1]} style={() => majorStyle} pane={LINE_PANE} interactive={false} />}
        </>
      )}

      {/* The same lines again in the lift pane, clipped to the hovered region (empty clip: hidden). */}
      {liftRenderer && (
        <>
          {showBasins && basins && <GeoJSON key={`lift-basins-${isDark}-${partsKey}`} data={shownBasins} style={basinStyle as () => PathOptions} interactive={false} {...({ renderer: liftRenderer, className: LIFT_CLIPPED } as object)} />}
          {showGrid && shownGrid && <GeoJSON key={`lift-grid-${isDark}-${partsKey}`} data={shownGrid} style={gridStyle as (f?: Feature<Geometry, Record<string, unknown>>) => PathOptions} interactive={false} {...({ renderer: liftRenderer, className: LIFT_CLIPPED } as object)} />}
          {showRivers && rivers && (
            <>
              {tiers.includes(3) && zoom >= 9 && <GeoJSON key={`lift-rivers-3-${isDark}`} data={riverTiers[3]} style={() => streamStyle} interactive={false} {...({ renderer: liftRenderer, className: LIFT_CLIPPED } as object)} />}
              {tiers.includes(2) && <GeoJSON key={`lift-rivers-2-${isDark}-${zoomStep}`} data={riverTiers[2]} style={() => minorStyle} interactive={false} {...({ renderer: liftRenderer, className: LIFT_CLIPPED } as object)} />}
              {tiers.includes(1) && <GeoJSON key={`lift-rivers-1c-${isDark}-${zoomStep}`} data={riverTiers[1]} style={() => casingStyle} interactive={false} {...({ renderer: liftRenderer, className: LIFT_CLIPPED } as object)} />}
              {tiers.includes(1) && <GeoJSON key={`lift-rivers-1-${isDark}-${zoomStep}`} data={riverTiers[1]} style={() => majorStyle} interactive={false} {...({ renderer: liftRenderer, className: LIFT_CLIPPED } as object)} />}
            </>
          )}
        </>
      )}

      {labelPane && showRivers && showRiverLabels && tiers.includes(1) && riverLabels.map((l) => (
        <Marker key={`river-label-${l.name}`} position={l.at} icon={labelIcon(l.name, 'river', l.angle)} pane={LABEL_PANE} interactive={false} keyboard={false} />
      ))}

      {labelPane && showBasins && showBasinLabels && basinLabels.filter((b) => basinNamed(b.rank)).map((b) => (
        <Marker key={`basin-label-${b.name}-${b.rank}`} position={b.at} icon={labelIcon(b.name, 'basin')} pane={LABEL_PANE} interactive={false} keyboard={false} />
      ))}

      {/* Names and plants on the lifted region, drawn on it once it has settled. */}
      {liftRenderer && liftLabels.map((l) => (
        <Marker key={`lift-label-${l.kind}-${l.name}`} position={l.at} icon={labelIcon(l.name, l.kind, l.angle, 'lift-label')} pane={MAP_PANES.lift.name} interactive={false} keyboard={false} />
      ))}
      {liftRenderer && showPlants && liftedPlants.map((f, i) => {
        const [lon, lat] = f.geometry.coordinates
        const cap = f.properties.capMw
        const approx = f.properties.approx === true
        const color = plantCategory(f.properties.segment ?? 'hydro').color
        const r = maxCapacity > 0 && typeof cap === 'number' && cap > 0 ? Math.max(PLANT_R_MIN, PLANT_R_MAX * Math.sqrt(cap / maxCapacity)) : PLANT_R_MIN
        const radius = approx ? Math.max(3, r * 0.8) : r
        const options = { renderer: liftRenderer } as object
        return (
          <Fragment key={`lift-plant-${f.properties.name ?? i}-${lat}-${lon}`}>
            <CircleMarker center={[lat, lon]} radius={radius} interactive={false} pathOptions={{ color: rim.halo, weight: approx ? 4 : 3.5, fill: false, opacity: 0.95 }} {...options} />
            <CircleMarker
              center={[lat, lon]}
              radius={radius}
              interactive={false}
              pathOptions={approx ? { color, weight: 1.6, fillColor: color, fillOpacity: 0.12, dashArray: '2 2' } : { color: rim.keyline, weight: 0.75, fillColor: color, fillOpacity: 0.95 }}
              {...options}
            />
          </Fragment>
        )
      })}

      {plantRenderer && showPlants && visiblePlants.map((f, i) => {
        const [lon, lat] = f.geometry.coordinates
        const seg = f.properties.segment ?? 'hydro'
        const cap = f.properties.capMw
        const approx = f.properties.approx === true
        const category = plantCategory(seg)
        const color = category.color
        const r = maxCapacity > 0 && typeof cap === 'number' && cap > 0
          ? Math.max(PLANT_R_MIN, PLANT_R_MAX * Math.sqrt(cap / maxCapacity))
          : PLANT_R_MIN
        const gem = gemWikiLink(f.properties.name)
        const radius = approx ? Math.max(3, r * 0.8) : r
        return (
          <Fragment key={`plant-${f.properties.name ?? i}-${lat}-${lon}`}>
          {/* The halo, drawn first: it separates the plant from a region of the same hue. */}
          <CircleMarker
            center={[lat, lon]}
            radius={radius}
            pane={PLANT_PANE}
            {...({ renderer: plantRenderer } as object)}
            interactive={false}
            pathOptions={{ color: rim.halo, weight: approx ? 4 : 3.5, fill: false, opacity: 0.95 }}
          />
          <CircleMarker
            center={[lat, lon]}
            radius={radius}
            pane={PLANT_PANE}
            {...({ renderer: plantRenderer } as object)}
            /* Approximate (town-level) plants are hollow and dashed so they read as estimates. */
            pathOptions={approx
              ? { color, weight: 1.6, fillColor: color, fillOpacity: 0.12, dashArray: '2 2' }
              : { color: rim.keyline, weight: 0.75, fillColor: color, fillOpacity: 0.95 }}
          >
            <Tooltip direction="top" offset={[0, -2]} opacity={1} className="custom-leaflet-tooltip" pane={CARD_PANE}>
              <div className="px-3 py-2">
                <div className="flex items-center gap-1.5 text-s text-ink-2">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full border border-ink" style={{ background: color }} />
                  <span className="capitalize">{seg === category.id ? category.label : seg}</span>
                </div>
                <div className="mt-0.5 text-m font-semibold text-ink">{f.properties.name}</div>
                {cap != null && <div className="num mt-0.5 text-s text-ink">{formatValue(cap, MEGAWATTS, 'tooltip')}</div>}
                <div className="mt-1 text-s text-ink-3">Click for details</div>
              </div>
            </Tooltip>
            {/* No autoPan: opening a popup never moves the camera; KeepCardsClear finds it room instead. */}
            <Popup className="plant-popup" maxWidth={280} minWidth={220} autoPan={false} pane={CARD_PANE}>
              <div data-testid="plant-popup" className="space-y-1 px-3 py-2.5 text-s text-ink-2">
                <div className="flex items-center gap-1.5">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full border border-ink" style={{ background: color }} />
                  <span className="capitalize">{seg === category.id ? category.label : seg}</span>
                </div>
                <div className="text-m font-semibold leading-snug text-ink">{f.properties.name}</div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                  {cap != null && (<><dt>Capacity</dt><dd className="num text-ink">{formatValue(cap, MEGAWATTS, 'tooltip')}</dd></>)}
                  {f.properties.firm && (<><dt>Operator</dt><dd className="text-ink">{f.properties.firm}</dd></>)}
                  {f.properties.river && (<><dt>River</dt><dd className="text-ink">{f.properties.river}</dd></>)}
                  <dt>Location</dt>
                  <dd className="text-ink">
                    {approx ? `Approximate (town level${f.properties.confidence ? `, ${f.properties.confidence} confidence` : ''})` : 'Mapped site'}
                    {f.properties.source ? <span className="block text-ink-3">{f.properties.source}</span> : null}
                  </dd>
                </dl>
                {gem && (
                  <a
                    href={gem.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-block font-semibold text-link underline underline-offset-[3px]"
                  >
                    {gem.exact ? 'Global Energy Monitor wiki page' : 'Search the Global Energy Monitor wiki'}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                )}
                {gem && <p className="text-ink-3">Ownership, units and status are on {GEM_WIKI_ATTRIBUTION}.</p>}
              </div>
            </Popup>
          </CircleMarker>
          </Fragment>
        )
      })}
    </>
  )
})

export default MapDataLayers
