/**
 * Build the rivers overlay: named main stems with a size tier, from the Survey
 * Department of Sri Lanka 1:250k hydrography (RapidSL "River and Streams",
 * HDX: sri-lanka-water-bodies-0-0, file lka_rapidsl_rvr_250k_sdlka), as
 * redistributed by nuuuwan/rivers_lk. Reprojected from Kandawala / Sri Lanka Grid.
 *
 * Why this source (docs/cartography/river-sources.md has the comparison): its
 * channels sit closest to OpenStreetMap's (OSM main stems are a median 115 m from
 * it; 255 m from HydroRIVERS, 216 m from the Irrigation Department's DEM-derived
 * streams), it carries river names, and the network is cleanly noded.
 *
 * The raw layer is 4,199 reaches whose NAME is smeared over whole sub-networks
 * (every twig in the Mahaweli basin says "Mahaweli Ganga") and whose main stems
 * break at every reservoir. Drawing it as-is is noise, so this script rebuilds
 * the network and keeps the rivers people know:
 *
 *   1. Graph of CODE 1 reaches (rivers and streams; CODE 2 canals and CODE 3–12
 *      standing water are not rivers). Endpoints coincide exactly at confluences.
 *      Each reach is assigned to the basin (sri-lanka-basins.geojson, built
 *      first) holding its midpoint; where reaches of two basins meet inland the
 *      node is split, because a few streams run across watersheds at 1:250k.
 *   2. Outlets: dangling ends within OUTLET_COAST_KM of the coast, or touching a
 *      lagoon / coastal lake that does.
 *   3. Reservoir bridging: a piece cut off by a tank (Victoria, Randenigala,
 *      Senanayake Samudra, …) is joined to the downstream network's exit from
 *      that tank, along a path routed through the water body away from its shores.
 *   4. Flow direction from a shortest-path tree rooted at the outlets; upstream
 *      channel length accumulated at every node.
 *   5. Main stems: from each mouth go upstream along the branch with the most
 *      channel upstream, unless a branch carries the stem's own name and is at
 *      least NAME_KEEP_SHARE as large (so Mahaweli does not turn up Amban Ganga).
 *      Every side branch then starts its own stem, recursively.
 *   6. Names: the main stem of a basin's largest river system takes the official
 *      basin name; any other stem takes the SDLKA name covering most of it,
 *      unless that name is its basin's, an ancestor's, or held by a longer stem
 *      within SAME_NAME_KM (all signs of smearing).
 *
 * Output: LineString per stem (one feature per named river, so a label fits),
 *   properties { name: string|null, tier: 1|2|3, lengthKm, basin: string|null }
 *   tier 1 = main stems of the major basins + hydro-scheme feeders (TIER1_*),
 *   tier 2 = other named rivers, tier 3 = unnamed channels with at least
 *   T3_MIN_ACC_KM of channel upstream (headwater twigs are dropped).
 *   Features are ordered tier 3, 2, 1 so major rivers draw on top.
 *
 * Usage:
 *   git clone --depth 1 https://github.com/nuuuwan/rivers_lk /tmp/rivers_lk
 *   # (same file as https://data.humdata.org/dataset/cb9f7ddd-4379-4f0e-a809-93ff7f24a25d/resource/dc6a9a3a-ad4d-4fe1-8266-da4daf758e4e/download/lka_rapidsl_rvr_250k_sdlka.zip)
 *   node scripts/build-basins-geojson.mjs …     # first: rivers read basin names from it
 *   node scripts/build-rivers-geojson.mjs /tmp/rivers_lk/data/hdx/lka_rapidsl_rvr_250k_sdlka.geo.json
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { bbox, booleanPointInPolygon } from '@turf/turf'
import proj4 from 'proj4'

const requireFromTurf = createRequire(createRequire(import.meta.url).resolve('@turf/concave'))
const { topology } = requireFromTurf('topojson-server')

/**
 * Source CRS: Kandawala / Sri Lanka Grid (EPSG:5234) — Transverse Mercator on
 * the Everest 1830 (Sri Lanka) ellipsoid, taken from the SDLKA .prj. The
 * `towgs84` 3-parameter shift (EPSG transformation "Kandawala to WGS 84 (1)",
 * code 1259) is what makes the reprojected channels land on OSM (median offset
 * vector to OSM after this shift: under 20 m).
 */
const SLD_KANDAWALA =
  '+proj=tmerc +lat_0=7.0004802778 +lon_0=80.77171111111112 +k=0.9999238418'
  + ' +x_0=200000 +y_0=200000 +a=6377276.345 +rf=300.80169999'
  + ' +towgs84=-97,787,86,0,0,0,0 +units=m +no_defs'
const toWgs84 = proj4(SLD_KANDAWALA, 'WGS84')

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const SRC = process.argv[2]
  || process.env.RIVERS_SRC
  || '/tmp/rivers_lk/data/hdx/lka_rapidsl_rvr_250k_sdlka.geo.json'
const outPath = process.env.RIVERS_OUT || path.join(root, 'public/data/sri-lanka-rivers.geojson')
const basinsPath = path.join(root, 'public/data/sri-lanka-basins.geojson')
const provincesPath = path.join(root, 'public/data/sri-lanka-provinces.geojson')

/** SDLKA CODE values drawn as rivers: 1 (rivers and streams). CODE 2 canals (yoda ela) and CODE 3–12 standing water are not. */
const KEEP_CODES = new Set([1])
/** SDLKA CODE values that are standing water (tanks, villus, lagoons, lakes, lewayas, kalapuwas…): used to bridge and find mouths. */
const WATER_MIN_CODE = 3
/** A dangling end this close to the coast (km) is a river mouth. */
const OUTLET_COAST_KM = Number(process.env.OUTLET_COAST_KM || 1.0)
/** A dangling end this close (km) to a water-body outline enters or leaves it. */
const WATER_TOUCH_KM = Number(process.env.WATER_TOUCH_KM || 0.15)
/** Leftover pieces this close (km) to the network are joined (digitising gaps). */
const GAP_KM = Number(process.env.GAP_KM || 0.3)
/** Inland of this distance (km) from the coast, reaches of different basins are never joined. */
const COAST_SPLIT_KM = Number(process.env.COAST_SPLIT_KM || 4)
/** Two stems with the same SDLKA name closer than this (km) are one smeared name; the longer keeps it. */
const SAME_NAME_KM = 20
/** At a confluence the same-named branch wins if it carries at least this share of the largest branch. */
const NAME_KEEP_SHARE = 0.25
/** A name labels a stem when it covers at least this share of the stem's length. */
const NAME_COVER_SHARE = 0.3
const T2_MIN_LEN_KM = Number(process.env.T2_MIN_LEN_KM || 5)
const T3_MIN_LEN_KM = Number(process.env.T3_MIN_LEN_KM || 6)
/** Unnamed channels need this much channel upstream of their mouth (km) to be drawn. */
const T3_MIN_ACC_KM = Number(process.env.T3_MIN_ACC_KM || 20)
/** Douglas–Peucker tolerance (degrees) per tier: ~55 m, ~90 m, ~150 m. */
const SIMPLIFY_TOL = { 1: 0.0005, 2: 0.0008, 3: 0.0014 }
const PRECISION = 4

/**
 * Main stems drawn at tier 1: the basins over ~800 km² (official names), and
 * tributaries that feed the big hydro schemes (Moragahakanda/Kalu Ganga on
 * Amban Ganga, Uma Oya into Rantembe).
 */
const TIER1_BASINS = new Set([
  'Mahaweli Ganga', 'Malwathu Oya', 'Kalu Ganga', 'Deduru Oya', 'Kala Oya', 'Walawe Ganga',
  'Kelani Ganga', 'Gal Oya', 'Mi Oya', 'Yan Oya', 'Maha Oya', 'Maduru Oya', 'Mundeni Aru',
  'Menik Ganga', 'Kumbukkan Oya', 'Kirindi Oya', 'Nilwala Ganga', 'Ma Oya', 'Modaragam Aru',
  'Gin Ganga', 'Attanagalu Oya',
])
const TIER1_TRIBUTARIES = new Map([['Amban Ganga', 'Mahaweli Ganga'], ['Uma Oya', 'Mahaweli Ganga']])

/** SDLKA spellings → the Irrigation Department / common map spelling. */
const NAME_FIX = {
  'Nilwala Gannga': 'Nilwala Ganga',
  'Welawe Ganga': 'Walawe Ganga',
  'Kambukkan Oya': 'Kumbukkan Oya',
  'Malwatu Oya': 'Malwathu Oya',
  'Aruvi Aru': 'Malwathu Oya', // the lower Malwathu Oya
  'Kuurunde Ara': 'Kurunde Ara',
  'Magalavatavan Aru': 'Magalawatavan Aru',
  'Miyangolla Ela': 'Miyangolle Ela',
}
const normName = (s) => {
  const n = (s || '').trim().replace(/\s+/g, ' ')
  return n ? (NAME_FIX[n] ?? n) : null
}

// ---------------------------------------------------------------- geometry helpers

const LAT0 = 7.8
const KX = 111.32 * Math.cos(LAT0 * Math.PI / 180)
const KY = 110.57
const planar = (p) => [p[0] * KX, p[1] * KY]
function haversineKm(a, b) {
  const r = Math.PI / 180
  const dLat = (b[1] - a[1]) * r
  const dLon = (b[0] - a[0]) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2
  return 2 * 6371.0088 * Math.asin(Math.sqrt(h))
}
const lineKm = (c) => c.reduce((s, p, i) => (i ? s + haversineKm(c[i - 1], p) : 0), 0)

/** Uniform-grid index of line segments in planar km, for "nearest within r" queries. */
class SegmentIndex {
  constructor(cell = 2) { this.cell = cell; this.grid = new Map() }
  add(a, b, tag) {
    const A = planar(a); const B = planar(b); const c = this.cell
    for (let x = Math.floor(Math.min(A[0], B[0]) / c); x <= Math.floor(Math.max(A[0], B[0]) / c); x++) {
      for (let y = Math.floor(Math.min(A[1], B[1]) / c); y <= Math.floor(Math.max(A[1], B[1]) / c); y++) {
        const k = `${x},${y}`
        if (!this.grid.has(k)) this.grid.set(k, [])
        this.grid.get(k).push([A, B, tag])
      }
    }
  }
  /** Calls fn(distanceKm, tag) for every segment in the cells within r km of p. */
  each(p, r, fn) {
    const P = planar(p); const c = this.cell; const n = Math.ceil(r / c)
    const cx = Math.floor(P[0] / c); const cy = Math.floor(P[1] / c)
    for (let x = cx - n; x <= cx + n; x++) {
      for (let y = cy - n; y <= cy + n; y++) {
        for (const [A, B, tag] of this.grid.get(`${x},${y}`) || []) {
          const dx = B[0] - A[0]; const dy = B[1] - A[1]; const L = dx * dx + dy * dy
          let t = L ? ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L : 0
          t = Math.max(0, Math.min(1, t))
          fn(Math.hypot(A[0] + t * dx - P[0], A[1] + t * dy - P[1]), tag)
        }
      }
    }
  }
  nearest(p, r) { let best = Infinity; this.each(p, r, (d) => { if (d < best) best = d }); return best }
}

function douglasPeucker(pts, tol) {
  if (pts.length <= 2) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    const [ax, ay] = pts[a]; const dx = pts[b][0] - ax; const dy = pts[b][1] - ay; const L = dx * dx + dy * dy
    let maxD = -1; let idx = -1
    for (let i = a + 1; i < b; i++) {
      let t = L ? ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / L : 0
      t = Math.max(0, Math.min(1, t))
      const d = (ax + t * dx - pts[i][0]) ** 2 + (ay + t * dy - pts[i][1]) ** 2
      if (d > maxD) { maxD = d; idx = i }
    }
    if (maxD > tol * tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]) }
  }
  return pts.filter((_, i) => keep[i])
}

/** Union–find over string or numeric keys. */
class DisjointSet {
  constructor() { this.p = new Map() }
  find(x) {
    if (!this.p.has(x)) this.p.set(x, x)
    let r = x
    while (this.p.get(r) !== r) r = this.p.get(r)
    while (this.p.get(x) !== r) { const n = this.p.get(x); this.p.set(x, r); x = n }
    return r
  }
  union(a, b) { const ra = this.find(a); const rb = this.find(b); if (ra !== rb) this.p.set(ra, rb) }
}

/** Binary min-heap of [priority, value]. */
class MinHeap {
  constructor() { this.a = [] }
  get size() { return this.a.length }
  push(item) {
    const a = this.a; a.push(item); let i = a.length - 1
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p }
  }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop()
    if (a.length) {
      a[0] = last; let i = 0
      for (;;) {
        const l = 2 * i + 1; const r = l + 1; let m = i
        if (l < a.length && a[l][0] < a[m][0]) m = l
        if (r < a.length && a[r][0] < a[m][0]) m = r
        if (m === i) break
        ;[a[m], a[i]] = [a[i], a[m]]; i = m
      }
    }
    return top
  }
}

// ---------------------------------------------------------------- 1. read + reproject

const fc = JSON.parse(fs.readFileSync(SRC, 'utf8'))
const raw = fc.type === 'FeatureCollection' ? fc.features : [fc]
const nativeKey = (p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`
const project = (p) => toWgs84.forward([p[0], p[1]])

const nodeId = new Map()
const nodeXY = []
const nodeOf = (nativePt) => {
  const k = nativeKey(nativePt)
  if (!nodeId.has(k)) { nodeId.set(k, nodeXY.length); nodeXY.push(project(nativePt)) }
  return nodeId.get(k)
}

const edges = [] // { a, b, coords (lon/lat, a→b), len, name, bridge, basin }
const waterParts = [] // { k0 (native key of first point), code, coords }
const waterSets = new DisjointSet()
for (const f of raw) {
  const g = f.geometry
  if (!g || g.type !== 'LineString' || g.coordinates.length < 2) continue
  const code = Number(f.properties?.CODE)
  const c = g.coordinates
  if (KEEP_CODES.has(code)) {
    const coords = c.map(project)
    edges.push({ a: nodeOf(c[0]), b: nodeOf(c[c.length - 1]), coords, len: lineKm(coords), name: normName(f.properties.NAME), bridge: false, basin: -1 })
  } else if (code >= WATER_MIN_CODE) {
    // Standing water: tank, lagoon, lake, villu… outlines, grouped into bodies by shared endpoints.
    const k0 = nativeKey(c[0])
    waterSets.union(k0, nativeKey(c[c.length - 1]))
    waterParts.push({ k0, code, coords: c.map(project) })
  }
}
const sourceReaches = edges.length
let watershedSplits = 0

// ---------------------------------------------------------------- 2. coastline, basins, water bodies

const provinces = JSON.parse(fs.readFileSync(provincesPath, 'utf8'))
const provTopo = topology({ p: provinces })
const arcUse = new Map()
const countArcs = (x) => (Array.isArray(x) ? x.forEach(countArcs) : arcUse.set(x < 0 ? ~x : x, (arcUse.get(x < 0 ? ~x : x) || 0) + 1))
provTopo.objects.p.geometries.forEach((g) => countArcs(g.arcs))
const coast = new SegmentIndex(2)
provTopo.arcs.forEach((arc, i) => { if (arcUse.get(i) === 1) for (let j = 1; j < arc.length; j++) coast.add(arc[j - 1], arc[j]) })
const distToCoast = (p) => coast.nearest(p, 4)

// Each reach belongs to the basin holding its midpoint (-1: off the coastline, e.g. in a lagoon).
const basins = JSON.parse(fs.readFileSync(basinsPath, 'utf8')).features
const basinBoxes = basins.map((b) => bbox(b))
const basinIndexAt = (p) => basins.findIndex((b, i) => {
  const [x0, y0, x1, y1] = basinBoxes[i]
  return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && booleanPointInPolygon(p, b)
})
const midpoint = (c, len) => {
  let walked = 0
  for (let i = 1; i < c.length; i++) {
    const d = haversineKm(c[i - 1], c[i])
    if (walked + d >= len / 2) { const t = d ? (len / 2 - walked) / d : 0; return [c[i - 1][0] + t * (c[i][0] - c[i - 1][0]), c[i - 1][1] + t * (c[i][1] - c[i - 1][1])] }
    walked += d
  }
  return c[c.length - 1]
}
for (const e of edges) e.basin = basinIndexAt(midpoint(e.coords, e.len))

// The 1:250k streams sometimes run across a watershed (Kelani headwaters touch
// Walawe's). Where reaches from two basins meet inland, split the node so the
// networks stay apart; near the coast, the basin outlines are too coarse to trust.
{
  const incident = Array.from({ length: nodeXY.length }, () => [])
  edges.forEach((e, i) => { incident[e.a].push(i); incident[e.b].push(i) })
  for (let n = 0, N = nodeXY.length; n < N; n++) {
    const groups = new Map()
    for (const ei of incident[n]) {
      const b = edges[ei].basin
      if (b < 0) continue
      if (!groups.has(b)) groups.set(b, [])
      groups.get(b).push(ei)
    }
    if (groups.size < 2 || distToCoast(nodeXY[n]) <= COAST_SPLIT_KM) continue
    const ranked = [...groups.values()].sort((x, y) => y.reduce((s, i) => s + edges[i].len, 0) - x.reduce((s, i) => s + edges[i].len, 0))
    for (const group of ranked.slice(1)) {
      const copy = nodeXY.length
      nodeXY.push(nodeXY[n])
      for (const ei of group) { if (edges[ei].a === n) edges[ei].a = copy; if (edges[ei].b === n) edges[ei].b = copy }
      watershedSplits++
    }
  }
}

const nodeCount = nodeXY.length
const adj = Array.from({ length: nodeCount }, () => [])
const addEdge = (e) => { edges.push(e); const i = edges.length - 1; adj[e.a].push(i); adj[e.b].push(i); return i }
edges.forEach((e, i) => { adj[e.a].push(i); adj[e.b].push(i) })
const degree = (n) => adj[n].length
const nodeBasins = (n) => new Set(adj[n].map((ei) => edges[ei].basin))
const sameBasin = (n, m) => { const A = nodeBasins(n); const B = nodeBasins(m); return A.has(-1) || B.has(-1) || [...A].some((b) => B.has(b)) }

const waterSegs = new SegmentIndex(1)
const bodyCode = new Map() // body → code counts
for (const w of waterParts) {
  w.body = waterSets.find(w.k0)
  for (let j = 1; j < w.coords.length; j++) waterSegs.add(w.coords[j - 1], w.coords[j], w.body)
  const counts = bodyCode.get(w.body) || {}
  counts[w.code] = (counts[w.code] || 0) + 1
  bodyCode.set(w.body, counts)
}
/** Lagoons, coastal lakes, lewayas, kalapuwas and double-line river mouths that reach the coast act as the sea. */
const SEA_CODES = new Set([5, 7, 9, 10, 11])
const seaBodies = new Set()
for (const w of waterParts) {
  if (seaBodies.has(w.body)) continue
  const main = Number(Object.entries(bodyCode.get(w.body)).sort((a, b) => b[1] - a[1])[0][0])
  if (SEA_CODES.has(main) && w.coords.some((p, i) => i % 3 === 0 && distToCoast(p) <= OUTLET_COAST_KM)) seaBodies.add(w.body)
}
const bodyParts = new Map()
for (const w of waterParts) { if (!bodyParts.has(w.body)) bodyParts.set(w.body, []); bodyParts.get(w.body).push(w.coords) }

/**
 * Path from `a` to `b` through a water body, kept inside its outline and away
 * from its shores: a least-cost walk over a raster of the body (cells near the
 * shore cost more), then simplified. Falls back to the straight line.
 */
function routeThroughWater(a, b, body) {
  const parts = bodyParts.get(body)
  if (!parts) return [a, b]
  const segs = []
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const c of parts) {
    for (let i = 1; i < c.length; i++) {
      const P = planar(c[i - 1]); const Q = planar(c[i]); segs.push([P, Q])
      x0 = Math.min(x0, P[0], Q[0]); y0 = Math.min(y0, P[1], Q[1]); x1 = Math.max(x1, P[0], Q[0]); y1 = Math.max(y1, P[1], Q[1])
    }
  }
  const cell = Math.max(0.06, Math.sqrt(((x1 - x0) * (y1 - y0)) / 60000))
  const W = Math.ceil((x1 - x0) / cell) + 2
  const H = Math.ceil((y1 - y0) / cell) + 2
  const ox = x0 - cell; const oy = y0 - cell
  // Scanline fill (even–odd) of the outline.
  const inside = new Uint8Array(W * H)
  for (let r = 0; r < H; r++) {
    const y = oy + (r + 0.5) * cell
    const xs = []
    for (const [P, Q] of segs) if ((P[1] > y) !== (Q[1] > y)) xs.push(P[0] + ((y - P[1]) / (Q[1] - P[1])) * (Q[0] - P[0]))
    xs.sort((m, n) => m - n)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let col = Math.max(0, Math.ceil((xs[k] - ox) / cell - 0.5)); col < W && ox + (col + 0.5) * cell <= xs[k + 1]; col++) inside[r * W + col] = 1
    }
  }
  // Distance to shore (in cells), by breadth-first search from outside cells.
  const shore = new Int32Array(W * H).fill(-1)
  const bfs = []
  for (let i = 0; i < W * H; i++) if (!inside[i]) { shore[i] = 0; bfs.push(i) }
  for (let h = 0; h < bfs.length; h++) {
    const i = bfs[h]; const r = Math.floor(i / W); const c = i % W
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr; const cc = c + dc
      if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue
      const j = rr * W + cc
      if (shore[j] < 0) { shore[j] = shore[i] + 1; bfs.push(j) }
    }
  }
  const nearestInside = (p) => {
    const P = planar(p)
    const c0 = Math.floor((P[0] - ox) / cell); const r0 = Math.floor((P[1] - oy) / cell)
    for (let rad = 0; rad <= Math.ceil(0.6 / cell); rad++) {
      let best = -1; let bd = Infinity
      for (let r = r0 - rad; r <= r0 + rad; r++) {
        for (let c = c0 - rad; c <= c0 + rad; c++) {
          if (r < 0 || c < 0 || r >= H || c >= W || !inside[r * W + c]) continue
          const d = (r - r0) ** 2 + (c - c0) ** 2
          if (d < bd) { bd = d; best = r * W + c }
        }
      }
      if (best >= 0) return best
    }
    return -1
  }
  const s = nearestInside(a); const t = nearestInside(b)
  if (s < 0 || t < 0) return [a, b]
  const cost = new Float64Array(W * H).fill(Infinity)
  const prev = new Int32Array(W * H).fill(-1)
  const heap = new MinHeap()
  cost[s] = 0; heap.push([0, s])
  while (heap.size) {
    const [d, i] = heap.pop()
    if (i === t) break
    if (d > cost[i]) continue
    const r = Math.floor(i / W); const c = i % W
    for (const [dr, dc, step] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]]) {
      const rr = r + dr; const cc = c + dc
      if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue
      const j = rr * W + cc
      if (!inside[j]) continue
      const nd = d + step * (1 + 4 / shore[j])
      if (nd < cost[j]) { cost[j] = nd; prev[j] = i; heap.push([nd, j]) }
    }
  }
  if (!Number.isFinite(cost[t])) return [a, b]
  const cells = []
  for (let i = t; i >= 0; i = prev[i]) cells.push(i)
  cells.reverse()
  const pts = cells.map((i) => [(ox + ((i % W) + 0.5) * cell) / KX, (oy + (Math.floor(i / W) + 0.5) * cell) / KY])
  return douglasPeucker([a, ...pts, b], (cell * 1.5) / KY)
}

// ---------------------------------------------------------------- 3. outlets + reservoir bridging

const dangling = []
const nodeBodies = new Map()
for (let n = 0; n < nodeCount; n++) {
  if (degree(n) !== 1) continue
  dangling.push(n)
  const bodies = new Set()
  waterSegs.each(nodeXY[n], WATER_TOUCH_KM, (d, body) => { if (d <= WATER_TOUCH_KM) bodies.add(body) })
  nodeBodies.set(n, bodies)
}
const outlets = new Set(dangling.filter((n) => distToCoast(nodeXY[n]) <= OUTLET_COAST_KM || [...nodeBodies.get(n)].some((b) => seaBodies.has(b))))

const comp = new DisjointSet()
for (const e of edges) comp.union(e.a, e.b)
const connected = new Set([...outlets].map((n) => comp.find(n)))
const inMain = (n) => connected.has(comp.find(n))
const markMain = (n) => { connected.add(comp.find(n)) }

/** Multi-source Dijkstra from the outlets over the current graph. */
function shortestFromOutlets() {
  const dist = new Float64Array(nodeCount).fill(Infinity)
  const via = new Int32Array(nodeCount).fill(-1)
  const heap = new MinHeap()
  for (const o of outlets) { dist[o] = 0; heap.push([0, o]) }
  while (heap.size) {
    const [d, n] = heap.pop()
    if (d > dist[n]) continue
    for (const ei of adj[n]) {
      const e = edges[ei]; const m = e.a === n ? e.b : e.a; const nd = d + e.len
      if (nd < dist[m]) { dist[m] = nd; via[m] = ei; heap.push([nd, m]) }
    }
  }
  return { dist, via }
}

const bridge = (from, to, body) => {
  const coords = body === undefined ? [nodeXY[from], nodeXY[to]] : routeThroughWater(nodeXY[from], nodeXY[to], body)
  addEdge({ a: from, b: to, coords, len: lineKm(coords), name: null, bridge: true, basin: edges[adj[from][0]].basin })
  comp.union(from, to)
  markMain(from)
}

let bridges = 0
for (let round = 0; round < 200; round++) {
  const { dist } = shortestFromOutlets()
  // (body, basin) → the connected network's exit from that water body: its dangling end nearest the sea.
  const exitOf = new Map()
  for (const n of dangling) {
    if (!inMain(n) || outlets.has(n)) continue
    for (const b of nodeBodies.get(n)) {
      if (seaBodies.has(b)) continue
      const key = `${b}|${edges[adj[n][0]].basin}`
      const cur = exitOf.get(key)
      if (cur === undefined || dist[n] < dist[cur]) exitOf.set(key, n)
    }
  }
  // Each cut-off piece enters through a body it shares with the network, within its own basin.
  const joined = new Map() // component root → [from, to, gap]
  for (const n of dangling) {
    if (inMain(n)) continue
    for (const b of nodeBodies.get(n)) {
      const exit = exitOf.get(`${b}|${edges[adj[n][0]].basin}`)
      if (exit === undefined) continue
      const gap = haversineKm(nodeXY[n], nodeXY[exit])
      const r = comp.find(n)
      if (!joined.has(r) || gap < joined.get(r)[2]) joined.set(r, [n, exit, gap, b])
    }
  }
  if (!joined.size) break
  for (const [from, to, , body] of joined.values()) { bridge(from, to, body); bridges++ }
}

// Digitising gaps: a leftover piece whose end is within GAP_KM of its basin's network joins it.
let gapJoins = 0
for (let round = 0; round < 50; round++) {
  const mainIndex = new SegmentIndex(1)
  for (let n = 0; n < nodeCount; n++) if (inMain(n)) mainIndex.add(nodeXY[n], nodeXY[n], n)
  const joined = new Map()
  for (const n of dangling) {
    if (inMain(n)) continue
    const r = comp.find(n)
    mainIndex.each(nodeXY[n], GAP_KM, (d, m) => {
      if (d <= GAP_KM && sameBasin(n, m) && (!joined.has(r) || d < joined.get(r)[2])) joined.set(r, [n, m, d])
    })
  }
  if (!joined.size) break
  for (const [from, to] of joined.values()) { bridge(from, to); gapJoins++ }
}

// Pieces still unconnected drain from their end nearest the coast.
const orphanRoots = new Map()
for (const n of dangling) {
  if (inMain(n)) continue
  const r = comp.find(n)
  const d = distToCoast(nodeXY[n])
  if (!orphanRoots.has(r) || d < orphanRoots.get(r)[1]) orphanRoots.set(r, [n, d])
}
for (const [n] of orphanRoots.values()) outlets.add(n)

// ---------------------------------------------------------------- 4. flow tree + accumulation

const { dist, via } = shortestFromOutlets()
const upstreamOf = (ei, down) => (edges[ei].a === down ? edges[ei].b : edges[ei].a)
const children = Array.from({ length: nodeCount }, () => [])
for (let n = 0; n < nodeCount; n++) {
  const ei = via[n]
  if (ei < 0) continue
  const down = edges[ei].a === n ? edges[ei].b : edges[ei].a
  children[down].push(ei)
}
const acc = new Float64Array(nodeCount) // channel length upstream of each node (km)
const order = [...Array(nodeCount).keys()].filter((n) => Number.isFinite(dist[n])).sort((x, y) => dist[y] - dist[x])
for (const n of order) {
  const ei = via[n]
  if (ei < 0) continue
  const down = edges[ei].a === n ? edges[ei].b : edges[ei].a
  acc[down] += acc[n] + edges[ei].len
}
const weight = (ei, down) => edges[ei].len + acc[upstreamOf(ei, down)]
const treeOf = new Int32Array(nodeCount).fill(-1) // outlet of each node's tree
for (const n of [...order].reverse()) {
  const ei = via[n]
  treeOf[n] = ei < 0 ? n : treeOf[edges[ei].a === n ? edges[ei].b : edges[ei].a]
}

// ---------------------------------------------------------------- 5. stems

/** Walk upstream from `down` along `first`, preferring the running name at confluences. */
function traceStem(down, first) {
  const path = []
  let node = down
  let ei = first
  let running = edges[first].name
  while (ei >= 0) {
    path.push({ ei, down: node })
    node = upstreamOf(ei, node)
    if (edges[ei].name) running = edges[ei].name
    const kids = children[node]
    if (!kids.length) break
    let best = kids[0]
    for (const k of kids) if (weight(k, node) > weight(best, node)) best = k
    if (running && edges[best].name && edges[best].name !== running) {
      let alt = -1
      for (const k of kids) if (edges[k].name === running && (alt < 0 || weight(k, node) > weight(alt, node))) alt = k
      if (alt >= 0 && weight(alt, node) >= NAME_KEEP_SHARE * weight(best, node)) best = alt
    }
    ei = best
  }
  return path
}

const dominantName = (path) => {
  const byName = new Map()
  let total = 0
  for (const { ei } of path) {
    total += edges[ei].len
    const n = edges[ei].name
    if (n) byName.set(n, (byName.get(n) || 0) + edges[ei].len)
  }
  const [name, len] = [...byName.entries()].sort((a, b) => b[1] - a[1])[0] || [null, 0]
  return name && len >= NAME_COVER_SHARE * total ? name : null
}

const stems = [] // { path, outlet, parent, sdlkaName, rootAcc }
const queue = []
for (const o of outlets) for (const ei of children[o]) queue.push({ down: o, ei, parent: null })
while (queue.length) {
  const { down, ei, parent } = queue.shift()
  const pathEdges = traceStem(down, ei)
  const stem = { path: pathEdges, outlet: treeOf[down], parent, sdlkaName: dominantName(pathEdges), rootAcc: weight(ei, down) }
  stems.push(stem)
  const onStem = new Set(pathEdges.map((s) => s.ei))
  for (const { ei: e, down: d } of pathEdges) {
    const up = upstreamOf(e, d)
    for (const k of children[up]) if (!onStem.has(k)) queue.push({ down: up, ei: k, parent: stem })
  }
}

// ---------------------------------------------------------------- 6. basins, names, tiers

const stemCoords = (stem) => {
  // mouth → source; a tributary that enters a reservoir stops at the shore
  // instead of drawing its bridge across the water to the dam.
  let path = stem.path
  if (stem.parent) { let i = 0; while (i < path.length && edges[path[i].ei].bridge) i++; path = path.slice(i) }
  const out = []
  for (const { ei, down } of path) {
    const e = edges[ei]
    const c = e.a === down ? e.coords : [...e.coords].reverse()
    out.push(...(out.length ? c.slice(1) : c))
  }
  return out
}

// A tree belongs to the basin holding most of its channel (its mouth may sit in a coarse coastal unit).
const treeChannel = new Map() // outlet → Map(basinIndex → km)
for (let n = 0; n < nodeCount; n++) {
  const ei = via[n]
  if (ei < 0 || edges[ei].basin < 0) continue
  const t = treeOf[n]
  if (!treeChannel.has(t)) treeChannel.set(t, new Map())
  const m = treeChannel.get(t)
  m.set(edges[ei].basin, (m.get(edges[ei].basin) || 0) + edges[ei].len)
}
const treeBasin = new Map() // outlet → basin feature | null
for (const [t, m] of treeChannel) {
  const [bi] = [...m.entries()].sort((x, y) => y[1] - x[1])[0]
  treeBasin.set(t, basins[bi])
}
for (const s of stems) {
  s.coords = stemCoords(s)
  s.lengthKm = s.coords.length > 1 ? lineKm(s.coords) : 0
}
// The principal tree of a named basin is the one with the most channel; its main stem takes the basin's name.
const principal = new Map()
for (const s of stems) {
  if (s.parent) continue
  const b = treeBasin.get(s.outlet)
  if (!b?.properties.named) continue
  const inBasin = treeChannel.get(s.outlet).get(basins.indexOf(b)) || 0
  const cur = principal.get(b.properties.name)
  if (!cur || inBasin > cur.inBasin) principal.set(b.properties.name, Object.assign(s, { inBasin }))
}
// Basins named after a lake or tank (Bolgoda Lake, Koggala Lake…) do not name the river that feeds them.
for (const [basinName, s] of principal) if (!/ (Lake|Tank|Wewa)$/.test(basinName)) s.officialName = basinName

// SDLKA smears a river's name over its whole sub-network, so a name only counts
// where it is not a copy of an ancestor's name, its basin's name, or another
// stem of the same name within SAME_NAME_KM (the longest one keeps it).
const ancestorHas = (s, name) => { for (let p = s.parent; p; p = p.parent) if (p.name === name || p.sdlkaName === name) return true; return false }
for (const s of stems) {
  const b = treeBasin.get(s.outlet)
  s.basin = b?.properties.named ? b.properties.name : null
  if (s.officialName) s.name = s.officialName
  else if (!s.sdlkaName || s.sdlkaName === s.basin || ancestorHas(s, s.sdlkaName)) s.name = null
  else s.name = s.sdlkaName
}
const sameNameGroups = new Map()
for (const s of stems) {
  if (!s.name) continue
  const key = s.name
  if (!sameNameGroups.has(key)) sameNameGroups.set(key, [])
  sameNameGroups.get(key).push(s)
}
for (const group of sameNameGroups.values()) {
  group.sort((x, y) => Boolean(y.officialName) - Boolean(x.officialName) || y.lengthKm - x.lengthKm)
  const kept = []
  for (const s of group) {
    const mouth = s.coords[0]
    const near = mouth && kept.some((k) => k.coords.some((p, i) => i % 4 === 0 && haversineKm(p, mouth) < SAME_NAME_KM))
    if (near && !s.officialName) s.name = null
    else kept.push(s)
  }
}
for (const s of stems) {
  if (!s.parent && s.officialName && TIER1_BASINS.has(s.officialName)) s.tier = 1
  else if (s.parent && s.name && TIER1_TRIBUTARIES.get(s.name) === s.basin) s.tier = 1
  else if (s.name && s.lengthKm >= T2_MIN_LEN_KM) s.tier = 2
  else if (s.lengthKm >= T3_MIN_LEN_KM && s.rootAcc >= T3_MIN_ACC_KM) s.tier = 3
  else s.tier = 0
}
// One feature per tier-1 river: a name that appears twice at tier 1 keeps the longer stem there.
const tier1Seen = new Map()
for (const s of stems.filter((x) => x.tier === 1).sort((a, b) => b.lengthKm - a.lengthKm)) {
  if (tier1Seen.has(s.name)) s.tier = 2
  else tier1Seen.set(s.name, s)
}

// ---------------------------------------------------------------- 7. emit

const round = (p) => [Number(p[0].toFixed(PRECISION)), Number(p[1].toFixed(PRECISION))]
const features = []
for (const s of stems) {
  if (!s.tier) continue
  const source = [...s.coords].reverse() // draw downstream: source → mouth
  const simplified = douglasPeucker(source, SIMPLIFY_TOL[s.tier]).map(round)
    .filter((p, i, arr) => i === 0 || p[0] !== arr[i - 1][0] || p[1] !== arr[i - 1][1])
  if (simplified.length < 2) continue
  features.push({
    type: 'Feature',
    properties: { name: s.name ?? null, tier: s.tier, lengthKm: Number(s.lengthKm.toFixed(1)), basin: s.basin },
    geometry: { type: 'LineString', coordinates: simplified },
  })
}
features.sort((a, b) => (b.properties.tier - a.properties.tier) || (a.properties.lengthKm - b.properties.lengthKm))

fs.writeFileSync(outPath, JSON.stringify({ type: 'FeatureCollection', features }))

const byTier = (t) => features.filter((f) => f.properties.tier === t)
const km = (fs_) => fs_.reduce((s, f) => s + f.properties.lengthKm, 0).toFixed(0)
console.log(`source: ${path.basename(SRC)} (${raw.length} features, ${sourceReaches} river reaches, ${watershedSplits} watershed splits)`)
console.log(`outlets ${outlets.size - orphanRoots.size} (+${orphanRoots.size} unconnected pieces), reservoir bridges ${bridges}, gap joins ${gapJoins}`)
for (const t of [1, 2, 3]) console.log(`tier ${t}: ${byTier(t).length} features, ${km(byTier(t))} km`)
console.log(`tier 1: ${byTier(1).sort((a, b) => b.properties.lengthKm - a.properties.lengthKm).map((f) => `${f.properties.name} ${f.properties.lengthKm}`).join(', ')}`)
const unnamedBasins = basins.filter((b) => b.properties.named && !principal.has(b.properties.name)).map((b) => b.properties.name)
if (unnamedBasins.length) console.log(`named basins without a traced main stem: ${unnamedBasins.join(', ')}`)
console.log(`-> ${outPath} (${(fs.statSync(outPath).size / 1024).toFixed(0)} KB)`)
