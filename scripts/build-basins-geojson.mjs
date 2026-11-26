/**
 * Build the river-basin overlay: one polygon per river basin, named with the
 * Irrigation Department's official basin names.
 *
 * Geometry: HydroSHEDS HydroBASINS v1c (standard, Asia, Pfafstetter level 12),
 * under the HydroSHEDS v1 License Agreement: free for commercial and
 * non-commercial use, may only be distributed inside a derivative product (not
 * stand-alone), and the Exhibit B attribution must ship with it (text in
 * docs/cartography/river-sources.md). Level-12 sub-basins are dissolved by
 * MAIN_BAS (the sea outlet they all drain to), so every river basin is one unit
 * however many Pfafstetter levels split it: Mahaweli comes out as one
 * 10,161 km² basin (official figure 10,327 km²), not five level-08 pieces.
 * Basins are clipped to the app's own coastline (sri-lanka-provinces.geojson)
 * so their outline meets the choropleth's coast.
 *
 * Names: the Irrigation Department publishes the 103 official river basins
 * (Catch_No 1 = Kelani Ganga … 103 = Attanagalu Oya) as a public ArcGIS Online
 * layer, but with no licence, so we do not ship its geometry. We use it only to
 * name the HydroBASINS units: each official basin goes to the HydroBASINS basin
 * it overlaps best (intersection-over-union >= MIN_IOU, one to one). 55 of the
 * 103 match, including all 21 basins over ~800 km² (IoU 0.75–0.97). Units that
 * lump several small coastal basins match nothing: name "Coastal drainage",
 * `named: false` (do not label them).
 * (BASIN_GEOMETRY=irrigation ships the official polygons instead; only do that
 * with the Irrigation Department's permission.)
 *
 * Output properties: { name, areaKm2, named, rank, labelLon, labelLat }.
 * rank 1 = largest; the label point is the polygon's pole of inaccessibility
 * (largest part), so it always sits inside the basin.
 *
 * Usage (see docs/cartography/river-sources.md):
 *   curl -sLO https://data.hydrosheds.org/file/HydroBASINS/standard/hybas_as_lev12_v1c.zip
 *   unzip -o hybas_as_lev12_v1c.zip -d /tmp/hybas_lev12
 *   # Irrigation Department "river_basins" (owner irrigationgis, item 91debf347c9745cbaf2be5ba11b792a7)
 *   curl -sL -o /tmp/id_basins.zip https://www.arcgis.com/sharing/rest/content/items/91debf347c9745cbaf2be5ba11b792a7/data
 *   unzip -o /tmp/id_basins.zip -d /tmp/id_basins && unzip -o /tmp/id_basins/River_Basins.kmz -d /tmp/id_basins/kml
 *   node scripts/build-basins-geojson.mjs /tmp/hybas_lev12/hybas_as_lev12_v1c.shp /tmp/id_basins/kml/doc.kml
 *   node scripts/build-rivers-geojson.mjs …   # rivers read this file for their `basin`
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import * as shapefile from 'shapefile'
import * as turf from '@turf/turf'

// topojson ships with @turf/turf (via @turf/concave); resolve it from there so
// the script does not depend on npm hoisting it to the top level.
const requireFromTurf = createRequire(createRequire(import.meta.url).resolve('@turf/concave'))
const { topology } = requireFromTurf('topojson-server')
const { merge, feature: topoFeature } = requireFromTurf('topojson-client')

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const SHP = process.argv[2] || process.env.BASINS_SHP || '/tmp/hybas_lev12/hybas_as_lev12_v1c.shp'
const KML = process.argv[3] || process.env.BASIN_NAMES_KML || '/tmp/id_basins/kml/doc.kml'
const GEOMETRY = process.env.BASIN_GEOMETRY || 'hydrobasins'
/** Douglas–Peucker tolerance (degrees) applied to shared arcs, so neighbours stay gap-free. */
const SIMPLIFY_TOL = Number(process.env.SIMPLIFY_TOL || 0.004)
const PRECISION = Number(process.env.PRECISION || 3)
/** Minimum intersection-over-union for an official name to transfer to a HydroBASINS basin. */
const MIN_IOU = Number(process.env.MIN_IOU || 0.55)
/** Pieces smaller than this (km²) after clipping are coastline slivers, not land. */
const MIN_PART_KM2 = Number(process.env.MIN_PART_KM2 || 0.5)

const outPath = process.env.BASINS_OUT || path.join(root, 'public/data/sri-lanka-basins.geojson')
const provincesPath = path.join(root, 'public/data/sri-lanka-provinces.geojson')

/** Official spellings as published, mapped to the names people use on maps. */
const NAME_FIX = {
  'Aruvi Aru': 'Malwathu Oya', // basin 90: Malwathu Oya is the river; Aruvi Aru its Tamil lower course
  'Telwatta Ganaga': 'Telwatta Ganga',
}

// ---------------------------------------------------------------- helpers

const areaKm2 = (f) => turf.area(f) / 1e6

/** Minimal KML reader for the Irrigation Department export: Placemark name + table attributes + polygons. */
function readOfficialBasins(file) {
  const xml = fs.readFileSync(file, 'utf8')
  const coords = (s) => s.trim().split(/\s+/).map((t) => t.split(',').slice(0, 2).map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite))
  const out = []
  for (const [pm] of xml.matchAll(/<Placemark[\s\S]*?<\/Placemark>/g)) {
    const attrs = {}
    const desc = (pm.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || ''
    for (const row of desc.matchAll(/<tr[^>]*>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<\/tr>/g)) attrs[row[1].trim()] = row[2].trim()
    const polys = []
    for (const [, body] of pm.matchAll(/<Polygon>([\s\S]*?)<\/Polygon>/g)) {
      const outer = (body.match(/<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/) || [])[1]
      if (!outer) continue
      const rings = [coords(outer)]
      for (const [, inner] of body.matchAll(/<innerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/g)) rings.push(coords(inner))
      if (rings[0].length >= 4) polys.push(rings)
    }
    if (!polys.length) continue
    const rawName = (attrs.CatchmentN || '').trim()
    out.push({
      type: 'Feature',
      properties: { name: rawName ? (NAME_FIX[rawName] ?? rawName) : null, no: Number(attrs.Catch_No) || null },
      geometry: polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys },
    })
  }
  return out
}

/** Douglas–Peucker on an open polyline; endpoints are always kept. */
function douglasPeucker(pts, tol) {
  if (pts.length <= 2) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  const tol2 = tol * tol
  while (stack.length) {
    const [a, b] = stack.pop()
    const [ax, ay] = pts[a]
    const dx = pts[b][0] - ax
    const dy = pts[b][1] - ay
    const len2 = dx * dx + dy * dy
    let maxD = -1
    let idx = -1
    for (let i = a + 1; i < b; i++) {
      let t = len2 ? ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / len2 : 0
      t = Math.max(0, Math.min(1, t))
      const ex = ax + t * dx - pts[i][0]
      const ey = ay + t * dy - pts[i][1]
      const d = ex * ex + ey * ey
      if (d > maxD) { maxD = d; idx = i }
    }
    if (maxD > tol2) {
      keep[idx] = 1
      stack.push([a, idx], [idx, b])
    }
  }
  return pts.filter((_, i) => keep[i])
}

/** Simplify an arc; a closed arc (whole ring) is split at its far point so it keeps a shape. */
function simplifyArc(arc, tol) {
  const closed = arc.length > 3 && arc[0][0] === arc[arc.length - 1][0] && arc[0][1] === arc[arc.length - 1][1]
  if (!closed) return douglasPeucker(arc, tol)
  let far = 1
  let best = -1
  for (let i = 1; i < arc.length - 1; i++) {
    const d = (arc[i][0] - arc[0][0]) ** 2 + (arc[i][1] - arc[0][1]) ** 2
    if (d > best) { best = d; far = i }
  }
  const a = douglasPeucker(arc.slice(0, far + 1), tol)
  const b = douglasPeucker(arc.slice(far), tol)
  return a.concat(b.slice(1))
}

/** Pole of inaccessibility (polylabel algorithm) of one polygon, in a locally isotropic frame. */
function poleOfInaccessibility(rings, precisionDeg = 0.002) {
  const kx = Math.cos((rings[0].reduce((s, p) => s + p[1], 0) / rings[0].length) * Math.PI / 180)
  const R = rings.map((r) => r.map(([x, y]) => [x * kx, y]))
  const segDist2 = (px, py, a, b) => {
    let x = a[0]; let y = a[1]
    let dx = b[0] - x; let dy = b[1] - y
    if (dx !== 0 || dy !== 0) {
      const t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy)
      if (t > 1) { x = b[0]; y = b[1] } else if (t > 0) { x += dx * t; y += dy * t }
    }
    dx = px - x; dy = py - y
    return dx * dx + dy * dy
  }
  const signedDist = (x, y) => {
    let inside = false
    let min = Infinity
    for (const ring of R) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]; const b = ring[j]
        if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
        min = Math.min(min, segDist2(x, y, a, b))
      }
    }
    return (inside ? 1 : -1) * Math.sqrt(min)
  }
  const cell = (x, y, h) => { const d = signedDist(x, y); return { x, y, h, d, max: d + h * Math.SQRT2 } }
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of R[0]) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y) }
  const size = Math.min(maxX - minX, maxY - minY)
  if (size === 0) return [minX / kx, minY]
  const queue = []
  for (let x = minX; x < maxX; x += size) for (let y = minY; y < maxY; y += size) queue.push(cell(x + size / 2, y + size / 2, size / 2))
  // Seed with the area centroid (often already good) and the bbox centre.
  let best = cell((minX + maxX) / 2, (minY + maxY) / 2, 0)
  const c = turf.centroid(turf.polygon(R)).geometry.coordinates
  const cc = cell(c[0], c[1], 0)
  if (cc.d > best.d) best = cc
  while (queue.length) {
    let i = 0
    for (let k = 1; k < queue.length; k++) if (queue[k].max > queue[i].max) i = k
    const cur = queue.splice(i, 1)[0]
    if (cur.d > best.d) best = cur
    if (cur.max - best.d <= precisionDeg) continue
    const h = cur.h / 2
    queue.push(cell(cur.x - h, cur.y - h, h), cell(cur.x + h, cur.y - h, h), cell(cur.x - h, cur.y + h, h), cell(cur.x + h, cur.y + h, h))
  }
  return [best.x / kx, best.y]
}

// ---------------------------------------------------------------- 1. coastline

const provinces = JSON.parse(fs.readFileSync(provincesPath, 'utf8'))
const provTopo = topology({ p: provinces })
const country = { type: 'Feature', properties: {}, geometry: merge(provTopo, provTopo.objects.p.geometries) }
const countryBbox = turf.bbox(country)

// ---------------------------------------------------------------- 2. basins

const official = readOfficialBasins(KML)
let basins
if (GEOMETRY === 'irrigation') {
  basins = official.map((f) => ({ type: 'Feature', properties: { name: f.properties.name }, geometry: f.geometry }))
} else {
  // Sri Lankan level-12 units (bbox prefilter; India is dropped by the coastline clip below).
  const units = []
  const src = await shapefile.open(SHP, SHP.replace(/\.shp$/i, '.dbf'))
  for (;;) {
    const r = await src.read()
    if (r.done) break
    const [x0, y0, x1, y1] = turf.bbox(r.value)
    if (x1 < countryBbox[0] || x0 > countryBbox[2] || y1 < countryBbox[1] || y0 > countryBbox[3]) continue
    units.push(r.value)
  }
  // Dissolve by MAIN_BAS: shared edges are exact, so a topology merge is lossless.
  const topo = topology({ u: { type: 'FeatureCollection', features: units } })
  const groups = new Map()
  topo.objects.u.geometries.forEach((g, i) => {
    const k = units[i].properties.MAIN_BAS
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(g)
  })
  basins = [...groups.values()].map((gs) => ({ type: 'Feature', properties: { name: null }, geometry: merge(topo, gs) }))
  console.log(`HydroBASINS: ${units.length} level-12 units -> ${basins.length} river basins (MAIN_BAS)`)
}

// Clip to the app coastline; drop slivers and anything outside Sri Lanka.
const clipped = []
for (const b of basins) {
  let g = null
  try {
    g = turf.intersect(turf.featureCollection([b, country]))
  } catch {
    g = null
  }
  if (!g) continue
  const parts = (g.geometry.type === 'Polygon' ? [g.geometry.coordinates] : g.geometry.coordinates)
    .filter((p) => areaKm2(turf.polygon(p)) >= MIN_PART_KM2)
  if (!parts.length) continue
  clipped.push({
    type: 'Feature',
    properties: { ...b.properties },
    geometry: parts.length === 1 ? { type: 'Polygon', coordinates: parts[0] } : { type: 'MultiPolygon', coordinates: parts },
  })
}

// ---------------------------------------------------------------- 3. official names

if (GEOMETRY !== 'irrigation') {
  const named = official.filter((f) => f.properties.name)
  const offInfo = named.map((f) => ({ f, area: areaKm2(f), bbox: turf.bbox(f) }))
  const pairs = []
  for (const [bi, b] of clipped.entries()) {
    const bb = turf.bbox(b)
    const ba = areaKm2(b)
    for (const [oi, o] of offInfo.entries()) {
      if (bb[2] < o.bbox[0] || o.bbox[2] < bb[0] || bb[3] < o.bbox[1] || o.bbox[3] < bb[1]) continue
      let inter = null
      try {
        inter = turf.intersect(turf.featureCollection([b, o.f]))
      } catch {
        continue
      }
      if (!inter) continue
      const ia = areaKm2(inter)
      pairs.push({ bi, oi, iou: ia / (ba + o.area - ia) })
    }
  }
  // Greedy one-to-one assignment, best overlaps first.
  pairs.sort((a, b) => b.iou - a.iou)
  const usedB = new Set()
  const usedO = new Set()
  for (const p of pairs) {
    if (p.iou < MIN_IOU || usedB.has(p.bi) || usedO.has(p.oi)) continue
    usedB.add(p.bi)
    usedO.add(p.oi)
    clipped[p.bi].properties.name = offInfo[p.oi].f.properties.name
  }
  const missed = offInfo.filter((_, i) => !usedO.has(i)).map((o) => o.f.properties.name)
  console.log(`named ${usedO.size} of ${offInfo.length} official basins; unmatched (HydroBASINS merges them into a neighbour or a coastal unit): ${missed.join(', ')}`)
}

// ---------------------------------------------------------------- 4. shared-arc simplification

const areaOf = new Map(clipped.map((f, i) => [i, areaKm2(f)]))
const topo = topology({ b: { type: 'FeatureCollection', features: clipped } })
topo.arcs = topo.arcs.map((arc) => simplifyArc(arc, SIMPLIFY_TOL).map(([x, y]) => [Number(x.toFixed(PRECISION)), Number(y.toFixed(PRECISION))]))
const simplified = topoFeature(topo, topo.objects.b).features

const ringOk = (r) => r.length >= 4 && Math.abs(turf.area(turf.polygon([r]))) > 0
const features = []
for (const [i, f] of simplified.entries()) {
  const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)
    .map((p) => p.filter(ringOk))
    .filter((p) => p.length && p[0].length >= 4)
  if (!polys.length) continue
  const largest = polys.reduce((a, p) => (areaKm2(turf.polygon(p)) > areaKm2(turf.polygon(a)) ? p : a))
  const [labelLon, labelLat] = poleOfInaccessibility(largest)
  const name = clipped[i].properties.name
  features.push({
    type: 'Feature',
    properties: {
      name: name ?? 'Coastal drainage',
      areaKm2: Math.round(areaOf.get(i)),
      named: Boolean(name),
      rank: 0,
      labelLon: Number(labelLon.toFixed(4)),
      labelLat: Number(labelLat.toFixed(4)),
    },
    geometry: polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys },
  })
}

// rank 1 = largest; larger basins first so smaller ones draw on top.
features.sort((a, b) => b.properties.areaKm2 - a.properties.areaKm2)
features.forEach((f, i) => { f.properties.rank = i + 1 })
for (const f of features) {
  if (!turf.booleanPointInPolygon([f.properties.labelLon, f.properties.labelLat], f)) {
    console.warn(`label point outside polygon: ${f.properties.name}`)
  }
}

fs.writeFileSync(outPath, JSON.stringify({ type: 'FeatureCollection', features }))
const named = features.filter((f) => f.properties.named)
console.log(`geometry: ${GEOMETRY === 'irrigation' ? 'Irrigation Department river_basins' : path.basename(SHP)}; names: ${path.basename(KML)}`)
console.log(`kept ${features.length} basins (${named.length} named, ${features.length - named.length} coastal drainage units)`)
console.log(`largest: ${named.slice(0, 12).map((f) => `${f.properties.name} ${f.properties.areaKm2}`).join(', ')}`)
console.log(`-> ${outPath} (${(fs.statSync(outPath).size / 1024).toFixed(0)} KB)`)
