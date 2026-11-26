'use client'

import { Fragment, memo, useEffect, useMemo, useState } from 'react'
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
import { MAP_PANES } from '@/lib/mapPanes'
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
/** At most this many river names on a lifted region, longest stretch first. */
const LIFT_RIVER_NAMES = 4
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

/** Basins named at each zoom: the largest at island scale, more as the reader zooms in. */
function basinRankLimit(zoom: number): number {
  if (zoom <= 8) return 12
  if (zoom <= 9) return 30
  return Infinity
}

/**
 * Optional reference layers, each fetched the first time it is switched on:
 * rivers (major named rivers emphasised and labelled, minor streams only when
 * zoomed in), river basins with their names, the CEB transmission grid, and
 * power plants by type. Lines and labels never take pointer events, so the
 * choropleth keeps hover and selection; plants show capacity on hover and,
 * on click, details with a link to the plant's Global Energy Monitor page.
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

  // Every basin's rank by area, so "the largest 12" means the same basins for borders and names.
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

  // One size scale for all plants: area proportional to capacity against the
  // largest plant, so a 900 MW plant is not drawn the size of a 75 MW one.
  const maxCapacity = useMemo(() => {
    let max = 0
    for (const f of (plants as FeatureCollection<Point, PlantProps> | null)?.features ?? []) {
      const cap = f.properties.capMw
      if (typeof cap === 'number' && cap > max) max = cap
    }
    return max
  }, [plants])

  // Zoom-aware weights: the main stems carry the picture at island scale; streams appear as the reader zooms in.
  const zoomStep = Math.max(0, Math.min(3, zoom - 8))
  const majorStyle: PathOptions = { color: riverColor, weight: 2 + 0.6 * zoomStep, opacity: 0.95, lineCap: 'round', lineJoin: 'round', interactive: false }
  // The casing stays: river blue is far from every class in hue but close in lightness on the middle
  // classes (contrast 1.1 to 1.3), and a 2px line is read by lightness. Slim, so it reads as an edge, not a second line.
  const casingStyle: PathOptions = { color: tokens.surface, weight: 2 + 0.6 * zoomStep + 1.6, opacity: isDark ? 0.35 : 0.65, lineCap: 'round', lineJoin: 'round', interactive: false }
  const minorStyle: PathOptions = { color: riverColor, weight: 1 + 0.25 * zoomStep, opacity: 0.7, interactive: false }
  const streamStyle: PathOptions = { color: riverColor, weight: 0.7, opacity: 0.45, interactive: false }

  // Basin boundaries are reference context, never an input layer. Keeping them
  // non-interactive means an invisible basin fill cannot steal region hover,
  // tap, or keyboard-alternative selection from the choropleth.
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

  // What lies on the lifted region, worked out once it settles: the longest stretch of each named
  // river inside it (labelled along that stretch), basins whose name point is inside, and plants inside.
  const liftFeatures = lift?.features
  const liftSettled = Boolean(lift?.settled)
  const liftPolygons = useMemo(
    () => (liftSettled ? (liftFeatures ?? []).filter((f): f is Feature<Polygon | MultiPolygon> => f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon') : []),
    [liftFeatures, liftSettled],
  )
  const liftLabels = useMemo(() => {
    if (liftPolygons.length === 0) return []
    const inside = (p: Position) => liftPolygons.some((poly) => booleanPointInPolygon(p as [number, number], poly))
    const labels: Array<{ kind: 'river' | 'basin'; name: string; at: [number, number]; angle: number }> = []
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
        .filter(([, b]) => b.length >= span * 0.25)
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, LIFT_RIVER_NAMES)
        .forEach(([name, { run }]) => {
          const place = lineLabelPlacement({ type: 'LineString', coordinates: run })
          if (place) labels.push({ kind: 'river', name, ...place })
        })
    }
    if (showBasins && showBasinLabels) {
      for (const b of basinLabels) {
        if (referenceParts.includes(basinPart(b.rank)) && inside([b.at[1], b.at[0]])) labels.push({ kind: 'basin', name: b.name, at: b.at, angle: 0 })
      }
    }
    return labels
    // eslint-disable-next-line react-hooks/exhaustive-deps -- partsKey stands for referenceParts; tiers follows it
  }, [liftPolygons, showRivers, showRiverLabels, showBasins, showBasinLabels, riverTiers, basinLabels, partsKey])
  const liftedPlants = useMemo(
    () => (liftPolygons.length === 0 ? [] : visiblePlants.filter((f) => liftPolygons.some((poly) => booleanPointInPolygon(f.geometry.coordinates as [number, number], poly)))),
    [liftPolygons, visiblePlants],
  )

  return (
    <>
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
      {liftRenderer && lift?.settled && liftLabels.map((l) => (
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
            <Tooltip direction="top" offset={[0, -2]} opacity={1} className="custom-leaflet-tooltip">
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
            <Popup className="plant-popup" maxWidth={280} minWidth={220} autoPanPadding={[24, 24]}>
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
