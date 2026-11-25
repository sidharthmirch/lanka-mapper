/**
 * CEB / EDL Generation Summary: turn the 15-minute load curve into the
 * snapshot that src/components/map/CebLivePanel.tsx renders. Pure functions;
 * the network and file I/O live in scripts/build-ceb-generation.mjs.
 */

/** LANKA_MAPPER_CEB_BASE exists only to exercise the failure path against a local stub. */
export const CEB_BASE = process.env.LANKA_MAPPER_CEB_BASE || 'https://edlcare.edl.lk'
export const CEB_SOURCE_LABEL = 'CEB Generation Summary (edlcare.edl.lk/gensum)'

// fuel column -> display, color (matches plant/segment palette), clean flag
export const CEB_SOURCES = [
  { key: 'Major Hydro', label: 'Major hydro', color: '#4ea3d1', clean: true },
  { key: 'SPP Minihydro', label: 'Mini hydro', color: '#5fa8d3', clean: true },
  { key: 'Wind', label: 'Wind', color: '#6fcf97', clean: true },
  { key: 'Solar', label: 'Solar', color: '#f2c14e', clean: true },
  { key: 'SPP Biomass', label: 'Biomass', color: '#8a6d3b', clean: true },
  { key: 'Coal', label: 'Coal', color: '#8a8f98', clean: false },
  { key: 'Thermal-Oil', label: 'Oil', color: '#b3553a', clean: false },
]

/** Columns we know about but deliberately leave out of the generation mix. BESS = battery storage (negative while charging). */
export const CEB_IGNORED_COLUMNS = ['DateTime', 'BESS']

/** National demand never drops near this; anything lower is a partial interval. Peak demand is ~2.9 GW, installed capacity ~5 GW. */
export const CEB_MIN_MW = 300
export const CEB_MAX_MW = 4500

const SL_OFFSET_MS = 5.5 * 3_600_000 // Sri Lanka is UTC+5:30, no DST

/** Sri Lanka local date (YYYY-MM-DD) `offsetDays` from `now`. */
export function slDate(now = new Date(), offsetDays = 0) {
  return new Date(now.getTime() + SL_OFFSET_MS + offsetDays * 86_400_000).toISOString().slice(0, 10)
}

/** "2026-11-24 23:45:00" (Sri Lanka local) -> "2026-11-24T18:15:00.000Z"; null if malformed. */
export function slLocalToIso(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(value))
  if (!m) return null
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - SL_OFFSET_MS
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const round1 = (v) => Math.round(v * 10) / 10

/** A row counts only if every fuel column is a real number (no silent zero for a renamed or missing column). */
const isCompleteRow = (row) => row && slLocalToIso(row.DateTime) && CEB_SOURCES.every((src) => isNum(row[src.key]))

export const rowTotal = (row) => CEB_SOURCES.reduce((sum, src) => sum + row[src.key], 0)

/** Columns in the feed we neither use nor knowingly ignore: a hint that the schema changed. */
export function unknownColumns(rows) {
  const known = new Set([...CEB_SOURCES.map((s) => s.key), ...CEB_IGNORED_COLUMNS])
  return [...new Set(rows.flatMap((row) => Object.keys(row ?? {})))].filter((key) => !known.has(key))
}

/**
 * Build the snapshot from one day's load curve, using the latest *complete*
 * interval: every fuel column numeric, and a total no lower than half the
 * day's median (a trailing interval that is still filling in is skipped).
 * Throws with a stable message when the curve has no usable interval.
 */
export function buildCebSnapshot(rows, { fetchedAt = new Date().toISOString() } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('CEB load-curve: no rows')
  const complete = rows.filter(isCompleteRow)
  if (complete.length === 0) {
    const missing = CEB_SOURCES.map((s) => s.key).filter((key) => !rows.some((row) => isNum(row?.[key])))
    throw new Error(
      missing.length
        ? `CEB load-curve: fuel column(s) missing or non-numeric: ${missing.join(', ')} (upstream schema changed?)`
        : 'CEB load-curve: no complete 15-minute interval',
    )
  }
  const totals = complete.map(rowTotal).sort((a, b) => a - b)
  const median = totals[Math.floor(totals.length / 2)]
  const floor = Math.max(CEB_MIN_MW, median * 0.5)
  const usable = complete.filter((row) => rowTotal(row) >= floor).sort((a, b) => a.DateTime.localeCompare(b.DateTime))
  if (usable.length === 0) throw new Error(`CEB load-curve: no interval reaches ${CEB_MIN_MW} MW (partial or empty day)`)

  const latest = usable[usable.length - 1]
  const totalMW = rowTotal(latest)
  const sources = CEB_SOURCES.map((src) => {
    const mw = latest[src.key]
    return { name: src.key, label: src.label, color: src.color, clean: src.clean, mw: round1(mw), pct: totalMW ? round1((mw / totalMW) * 100) : 0 }
  }).sort((a, b) => b.mw - a.mw)
  const cleanMW = sources.filter((s) => s.clean).reduce((sum, s) => sum + s.mw, 0)

  return {
    fetchedAt,
    asOf: latest.DateTime, // Sri Lanka local time
    source: CEB_SOURCE_LABEL,
    totalMW: round1(totalMW),
    cleanPct: totalMW ? round1((cleanMW / totalMW) * 100) : 0,
    sources,
  }
}

/** Same reading as before (ignoring when it was fetched)? */
export const sameCebReading = (a, b) =>
  Boolean(a && b) && a.asOf === b.asOf && a.totalMW === b.totalMW && JSON.stringify(a.sources) === JSON.stringify(b.sources)
