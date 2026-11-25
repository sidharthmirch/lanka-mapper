/**
 * Yearly population series from censuses, official mid-year estimates and a
 * national control total (docs/data/population-sources.md). Pure and
 * dependency-free: scripts/build-denominators.mjs loads it with Node type
 * stripping to write src/data/denominators.json, and the tests import it.
 *
 * Bases, strongest first:
 *   census              a census count, exact.
 *   estimate            an official mid-year estimate as published (no later
 *                       census to reconcile it with yet).
 *   estimate-adjusted   an official mid-year estimate scaled so the series
 *                       meets both censuses around it (intercensal adjustment).
 *   share-interpolated  the region's share of its parent, interpolated
 *                       linearly between two censuses, times the parent's
 *                       value that year; regions with no figure that year
 *                       split what the known ones leave of the parent.
 */

export type StoredBasis = 'census' | 'estimate' | 'estimate-adjusted' | 'share-interpolated'

export interface StoredPopulation {
  /** Persons. */
  value: number
  basis: StoredBasis
  /** Source id (see provenance.population.sources) for estimate bases. */
  source?: string
  /**
   * estimate-adjusted: the two censuses the series was adjusted to.
   * share-interpolated: the two censuses the share lies between (a district's
   * share of its province, a province's share of the nation).
   */
  bracket?: [number, number]
}

export type YearValues = Record<number, number>
export type RegionSeries = Record<number, StoredPopulation>

/** A run of postcensal estimates (persons) made from one census. */
export interface EstimateRun {
  /** The census the estimates were made from. */
  census: number
  values: YearValues
  source: string
}

const yearsOf = (v: YearValues): number[] => Object.keys(v).map(Number).sort((a, b) => a - b)

/**
 * Intercensal adjustment of one run: each estimate is multiplied by a factor
 * that goes linearly from 1 at the run's census to C / E at the next census
 * (C the count, E the run's estimate for that year, or a one-step geometric
 * extrapolation of the run's last two years when it stops earlier). Without
 * a next census the estimates are returned as published.
 *
 * Only years strictly between the two censuses are returned: census years
 * belong to the census.
 */
export function adjustRun(run: EstimateRun, next: { year: number; value: number } | null): RegionSeries {
  const years = yearsOf(run.values).filter((y) => y > run.census && (!next || y < next.year))
  const out: RegionSeries = {}
  if (!next) {
    for (const y of years) out[y] = { value: Math.round(run.values[y]), basis: 'estimate', source: run.source }
    return out
  }
  let atNext = run.values[next.year]
  if (atNext === undefined) {
    const own = yearsOf(run.values).filter((y) => y < next.year)
    const last = own[own.length - 1]
    const prev = own[own.length - 2]
    if (last === undefined || prev !== last - 1) throw new Error(`run from ${run.census} (${run.source}): needs two consecutive years before ${next.year} to extrapolate`)
    atNext = run.values[last] * (run.values[last] / run.values[prev]) ** (next.year - last)
  }
  const closing = next.value / atNext
  for (const y of years) {
    const factor = 1 + ((closing - 1) * (y - run.census)) / (next.year - run.census)
    out[y] = { value: Math.round(run.values[y] * factor), basis: 'estimate-adjusted', source: run.source, bracket: [run.census, next.year] }
  }
  return out
}

/** A member of a parent for share interpolation: its census counts (anchors) and, if any, its value this year. */
export interface ShareMember {
  id: string
  anchors: YearValues
  known?: number
}

/**
 * Share interpolation with a control total. Each unknown member's share of
 * the parent is interpolated linearly between its two nearest anchor years
 * (parentAt must give the parent's value there); the parent's value this year
 * minus the known members is then split among the unknown ones in proportion
 * to those shares, so members always add up to the control total.
 */
export function shareInterpolate(year: number, control: number, members: readonly ShareMember[], parentAt: (year: number) => number | undefined): Record<string, { value: number; bracket: [number, number] }> {
  const unknown = members.filter((m) => m.known === undefined)
  const knownSum = members.reduce((s, m) => s + (m.known ?? 0), 0)
  const shares = unknown.map((m) => {
    const anchors = yearsOf(m.anchors).filter((y) => parentAt(y) !== undefined)
    const c0 = anchors.filter((y) => y < year).pop()
    const c1 = anchors.find((y) => y > year)
    if (c0 === undefined || c1 === undefined) throw new Error(`${m.id} ${year}: no census on both sides to interpolate a share between`)
    const s0 = m.anchors[c0] / parentAt(c0)!
    const s1 = m.anchors[c1] / parentAt(c1)!
    return { id: m.id, share: s0 + ((s1 - s0) * (year - c0)) / (c1 - c0), bracket: [c0, c1] as [number, number] }
  })
  const total = shares.reduce((s, x) => s + x.share, 0)
  const rest = control - knownSum
  if (!(rest > 0) || !(total > 0)) throw new Error(`${year}: known members (${knownSum}) leave nothing of the control total ${control}`)
  return Object.fromEntries(shares.map((x) => [x.id, { value: Math.round((rest * x.share) / total), bracket: x.bracket }]))
}

export interface PopulationInputs {
  /** First and last year to fill. */
  from: number
  to: number
  districts: readonly string[]
  provinces: readonly string[]
  districtToProvince: Readonly<Record<string, string>>
  census: {
    /** Only years on today's boundaries. */
    district: Record<string, YearValues>
    /** Complete census-year sums. */
    province: Record<string, YearValues>
    national: YearValues
  }
  /** Runs in precedence order (the first run with a year wins). */
  estimates: {
    district: Record<string, EstimateRun[]>
    province: Record<string, EstimateRun[]>
    national: EstimateRun[]
  }
  /**
   * Districts that were one unit before `before` (Kilinochchi left Jaffna in
   * 1984 and has no census of its own before 2012): they take part in share
   * interpolation as one member with these anchors, and get no values.
   */
  composites: readonly { id: string; members: readonly string[]; before: number; anchors: YearValues }[]
}

export interface PopulationOutput {
  district: Record<string, RegionSeries>
  province: Record<string, RegionSeries>
  national: RegionSeries
}

const censusEntries = (v: YearValues): RegionSeries => Object.fromEntries(yearsOf(v).map((y) => [y, { value: v[y], basis: 'census' as const }]))

/** Census years, then adjusted estimate runs in precedence order, never overwriting. */
function knownSeries(census: YearValues, runs: readonly EstimateRun[], censusYears: readonly number[]): RegionSeries {
  const out = censusEntries(census)
  for (const run of runs) {
    const nextYear = censusYears.find((y) => y > run.census)
    const next = nextYear !== undefined && census[nextYear] !== undefined ? { year: nextYear, value: census[nextYear] } : null
    if (nextYear !== undefined && !next) continue // a closing census exists but not for this region: cannot reconcile
    for (const [y, p] of Object.entries(adjustRun(run, next))) if (!out[Number(y)]) out[Number(y)] = p
  }
  return out
}

export function buildPopulationSeries(input: PopulationInputs): PopulationOutput {
  const { from, to, districts, provinces, districtToProvince, census, estimates, composites } = input
  const range = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const nationalCensusYears = yearsOf(census.national)
  const inRange = (s: RegionSeries, keepBefore = false): RegionSeries =>
    Object.fromEntries(Object.entries(s).filter(([y]) => (keepBefore || Number(y) >= from) && Number(y) <= to))

  // National control total: census years, then adjusted CBSL national estimates.
  const national = inRange(knownSeries(census.national, estimates.national, nationalCensusYears))

  // Districts: census, then adjusted district estimates.
  const district: Record<string, RegionSeries> = {}
  for (const d of districts) {
    const own = census.district[d] ?? {}
    district[d] = inRange(knownSeries(own, estimates.district[d] ?? [], yearsOf(own)))
  }
  const membersOf = (p: string) => districts.filter((d) => districtToProvince[d] === p)

  // Provinces: census (all years, earlier ones kept), then the sum of member
  // districts where all have an estimate, then adjusted province estimates.
  const province: Record<string, RegionSeries> = {}
  for (const p of provinces) {
    const own = census.province[p] ?? {}
    const series: RegionSeries = censusEntries(own)
    for (const y of range) {
      if (series[y]) continue
      const parts = membersOf(p).map((d) => district[d][y])
      if (parts.every((x) => x && x.basis !== 'census' && x.basis !== 'share-interpolated')) {
        series[y] = {
          value: parts.reduce((s, x) => s + x!.value, 0),
          basis: parts.some((x) => x!.basis === 'estimate-adjusted') ? 'estimate-adjusted' : 'estimate',
          source: parts[0]!.source,
          ...(parts[0]!.bracket ? { bracket: parts[0]!.bracket } : {}),
        }
      }
    }
    // A 2012-basis run that stops early closes on the district-sum estimate for the next census year.
    const runs = (estimates.province[p] ?? []).map((run) => {
      const nextYear = yearsOf(own).find((y) => y > run.census)
      if (nextYear === undefined || run.values[nextYear] !== undefined) return run
      const sum = membersOf(p).map((d) => (estimates.district[d] ?? []).find((r) => r.census === run.census)?.values[nextYear])
      return sum.every((v) => v !== undefined) ? { ...run, values: { ...run.values, [nextYear]: sum.reduce<number>((s, v) => s + (v ?? 0), 0) } } : run
    })
    for (const [y, entry] of Object.entries(knownSeries(own, runs, yearsOf(own)))) {
      const year = Number(y)
      if (!series[year] && year >= from && year <= to) series[year] = entry
    }
    province[p] = series
  }

  // Provinces with no figure: share of the national total.
  for (const y of range) {
    const missing = provinces.filter((p) => !province[p][y])
    if (missing.length === 0) continue
    const control = national[y]?.value
    if (control === undefined) throw new Error(`${y}: provinces ${missing.join(', ')} need a national control total`)
    const members = provinces.map((p) => ({ id: p, anchors: census.province[p] ?? {}, known: province[p][y]?.value }))
    const result = shareInterpolate(y, control, members, (c) => census.national[c])
    for (const [p, r] of Object.entries(result)) province[p][y] = { value: r.value, basis: 'share-interpolated', bracket: r.bracket }
  }

  // Districts with no figure: share of the province (composites stand in for split districts).
  for (const p of provinces) {
    for (const y of range) {
      const active = composites.filter((c) => y < c.before && c.members.some((m) => membersOf(p).includes(m)))
      const hidden = new Set(active.flatMap((c) => c.members))
      const units: ShareMember[] = [
        ...membersOf(p).filter((d) => !hidden.has(d)).map((d) => ({ id: d, anchors: census.district[d] ?? {}, known: district[d][y]?.value })),
        ...active.map((c) => ({ id: c.id, anchors: c.anchors, known: c.anchors[y] })),
      ]
      if (units.every((u) => u.known !== undefined)) continue
      const result = shareInterpolate(y, province[p][y].value, units, (c) => province[p][c]?.value)
      for (const [d, r] of Object.entries(result)) {
        if (district[d]) district[d][y] = { value: r.value, basis: 'share-interpolated', bracket: r.bracket }
      }
    }
  }

  const sortSeries = (s: RegionSeries): RegionSeries => Object.fromEntries(yearsOf(s as unknown as YearValues).map((y) => [y, s[y]]))
  return {
    district: Object.fromEntries(districts.map((d) => [d, sortSeries(district[d])])),
    province: Object.fromEntries(provinces.map((p) => [p, sortSeries(province[p])])),
    national: sortSeries(national),
  }
}

/** Share of region-years by basis ('missing' = no stored figure), for reports. */
export function basisShares(series: Record<string, RegionSeries>, years: readonly number[]): Record<string, number> {
  const counts: Record<string, number> = {}
  let n = 0
  for (const s of Object.values(series)) {
    for (const y of years) {
      const key = s[y]?.basis ?? 'missing'
      counts[key] = (counts[key] ?? 0) + 1
      n += 1
    }
  }
  return Object.fromEntries(Object.entries(counts).sort().map(([k, v]) => [k, n ? v / n : 0]))
}
