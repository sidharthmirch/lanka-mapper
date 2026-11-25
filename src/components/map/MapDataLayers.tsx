'use client'

import { memo, useEffect, useMemo, useState } from 'react'
import { CircleMarker, GeoJSON, Tooltip } from 'react-leaflet'
import type { Feature, FeatureCollection, Geometry, LineString, MultiPolygon, Point, Polygon } from 'geojson'
import type { PathOptions } from 'leaflet'
import type { MeasureSpec } from '@/types'
import { formatValue } from '@/lib/formatDataValue'
import { plantCategory, REFERENCE_LAYER_STYLE } from '@/lib/mapLayerPalette'
import { themeTokens } from '@/lib/themeTokens'

const MEGAWATTS: MeasureSpec = { kind: 'quantity', unit: 'MW', scale: 1, additive: true }
/** Largest plant circle (px); circle area is proportional to capacity up to it (R8.1). */
const PLANT_R_MAX = 16
/** Smallest drawn circle, so mini-hydro plants stay visible and clickable. */
const PLANT_R_MIN = 2.5

const PUBLIC_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

type RiverProps = { ord?: number }
type GridProps = { kv?: number | null }
type BasinProps = { name?: string; areaKm2?: number; named?: boolean }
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

/**
 * Optional map data layers, each lazily fetched the first time it's switched on:
 * rivers (HydroRIVERS), the CEB transmission grid (OSM power=line), and CSE-listed
 * power plants by segment. Lines are non-interactive so they never steal hover from
 * the choropleth; plants are clickable points with a capacity tooltip.
 */
const MapDataLayers = memo(function MapDataLayers({ showRivers, showPlants, showGrid, showBasins, isDark }: MapDataLayersProps) {
  const rivers = useGeoLayer<RiverProps>(`${PUBLIC_BASE_PATH}/data/sri-lanka-rivers.geojson`, showRivers)
  const grid = useGeoLayer<GridProps>(`${PUBLIC_BASE_PATH}/data/sri-lanka-grid.geojson`, showGrid)
  const plants = useGeoLayer<PlantProps>(`${PUBLIC_BASE_PATH}/data/sri-lanka-power-plants.geojson`, showPlants)
  const basins = useGeoLayer<BasinProps>(`${PUBLIC_BASE_PATH}/data/sri-lanka-basins.geojson`, showBasins)

  const layer = isDark ? REFERENCE_LAYER_STYLE.dark : REFERENCE_LAYER_STYLE.light
  const riverColor = layer.river
  const gridColor = layer.grid
  const basinColor = layer.basin
  // A light rim in both themes keeps every plant class clear of the fill beneath.
  const plantStroke = isDark ? themeTokens(true).ink : themeTokens(false).surface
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

  const riverStyle = (feature?: Feature<Geometry, RiverProps>): PathOptions => {
    const ord = feature?.properties?.ord ?? 4
    return { color: riverColor, weight: ord >= 5 ? 1.8 : 1, opacity: 0.75, interactive: false }
  }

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

  return (
    <>
      {showBasins && basins && (
        <GeoJSON
          key={`basins-${isDark}`}
          data={basins as FeatureCollection<Polygon | MultiPolygon, BasinProps>}
          style={basinStyle as () => PathOptions}
          interactive={false}
        />
      )}

      {showGrid && grid && (
        <GeoJSON
          key={`grid-${isDark}`}
          data={grid as FeatureCollection<LineString, GridProps>}
          style={gridStyle as (f?: Feature<Geometry, Record<string, unknown>>) => PathOptions}
          interactive={false}
        />
      )}

      {showRivers && rivers && (
        <GeoJSON
          key={`rivers-${isDark}`}
          data={rivers as FeatureCollection<LineString, RiverProps>}
          style={riverStyle as (f?: Feature<Geometry, Record<string, unknown>>) => PathOptions}
          interactive={false}
        />
      )}

      {showPlants && plants && (plants as FeatureCollection<Point, PlantProps>).features.map((f, i) => {
        const [lon, lat] = f.geometry.coordinates
        const seg = f.properties.segment ?? 'hydro'
        const cap = f.properties.capMw
        const approx = f.properties.approx === true
        const category = plantCategory(seg)
        const color = category.color
        const r = maxCapacity > 0 && typeof cap === 'number' && cap > 0
          ? Math.max(PLANT_R_MIN, PLANT_R_MAX * Math.sqrt(cap / maxCapacity))
          : PLANT_R_MIN
        return (
          <CircleMarker
            key={`plant-${i}`}
            center={[lat, lon]}
            radius={approx ? Math.max(3, r * 0.8) : r}
            pane="markerPane"
            /* Approximate (town-level) plants are hollow and dashed so they read as estimates. */
            pathOptions={approx
              ? { color, weight: 1.4, fillColor: color, fillOpacity: 0.12, dashArray: '2 2' }
              : { color: plantStroke, weight: 1, fillColor: color, fillOpacity: 0.92 }}
          >
            <Tooltip direction="top" offset={[0, -2]} opacity={1} className="custom-leaflet-tooltip">
              <div className="px-3 py-2">
                <div className="flex items-center gap-1.5 text-s text-ink-2">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full border border-ink" style={{ background: color }} />
                  <span className="capitalize">{seg === category.id ? category.label : seg}</span>
                </div>
                <div className="mt-0.5 text-m font-semibold text-ink">{f.properties.name}</div>
                {cap != null && (
                  <div className="num mt-0.5 text-s text-ink">{formatValue(cap, MEGAWATTS, 'tooltip')}</div>
                )}
                {f.properties.firm && (
                  <div className="mt-0.5 max-w-[200px] truncate text-s text-ink-3">{f.properties.firm}</div>
                )}
                {approx && (
                  <div className="mt-1 text-s text-ink-3">
                    Approximate location (town level{f.properties.confidence ? `, ${f.properties.confidence} confidence` : ''})
                  </div>
                )}
              </div>
            </Tooltip>
          </CircleMarker>
        )
      })}
    </>
  )
})

export default MapDataLayers
