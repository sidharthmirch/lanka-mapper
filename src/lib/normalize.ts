/**
 * Normalisation of additive totals for the map (digest R1).
 *
 * Raw additive totals (persons, Rs, tonnes, km) mostly paint "where people
 * are", so they never fill polygons as-is: a dataset is drawn either as a
 * normalised choropleth (per resident, per household, per km² of land) or as
 * proportional symbols on neutral polygons. This module decides which, and
 * computes the derived values with a denominator from the same year (or the
 * nearest census / estimate, labelled as such).
 *
 * The options come from the dataset's classification (datasetProfile.ts):
 * what it measures decides what it can be divided by.
 *
 * Pure and data-only: denominators come from `src/data/denominators.json`
 * (built by `scripts/build-denominators.mjs`), never from the network.
 */
import type { DatasetManifestEntry, MapData, MeasureSpec } from '@/types'
import denominators from '@/data/denominators.json'
import { resolveMeasure } from './formatDataValue'
import { flowNoun, profileDataset, type DatasetProfile, type Entity, type Universe } from './datasetProfile'
import { DISTRICT_TO_PROVINCE, resolveDistrict, resolveProvince, type DistrictName } from './regions'

export type RegionLevel = 'district' | 'province'

// ---------------------------------------------------------------------------
// Denominators
// ---------------------------------------------------------------------------

/**
 * How a population denominator was obtained for the requested year, strongest
 * first (docs/data/population-sources.md):
 *   census              census count
 *   estimate            official mid-year estimate as published
 *   estimate-adjusted   official mid-year estimate adjusted to the censuses on either side
 *   share-interpolated  share of the parent interpolated between two censuses × the parent's yearly figure
 *   interpolated        straight line between two stored years (runtime; pre-1981 provinces)
 *   nearest             the nearest stored year, within NEAREST_YEAR_LIMIT (runtime)
 * The first four are stored in denominators.json; the last two are computed here.
 */
export type PopulationBasis = 'census' | 'estimate' | 'estimate-adjusted' | 'share-interpolated' | 'interpolated' | 'nearest'

/** Stored bases. */
type StoredPopulationBasis = Extract<PopulationBasis, 'census' | 'estimate' | 'estimate-adjusted' | 'share-interpolated'>

/** Weakest last: what a legend caption names when bases are mixed. */
export const POPULATION_BASIS_ORDER: readonly PopulationBasis[] = ['census', 'estimate', 'estimate-adjusted', 'share-interpolated', 'interpolated', 'nearest']

export interface PopulationValue {
  /** Resident population (persons). */
  value: number
  /**
   * The year the figure describes: the requested year for every basis but
   * `nearest`, where it is the year actually used.
   */
  basisYear: number
  basis: PopulationBasis
  /**
   * estimate-adjusted: the censuses the estimate was adjusted to;
   * share-interpolated: the censuses the share lies between;
   * interpolated: the two stored years the value lies between.
   */
  bracket?: [number, number]
}

export interface AreaValue {
  /** Land area in km² (inland water excluded). */
  km2: number
  /** `official` = published land area; `geodesic` = computed from the geojson (within 1% of official). */
  basis: 'official' | 'geodesic'
}

/**
 * How a household denominator was obtained (docs/data/household-sources.md):
 *   census              census count of households
 *   ratio-interpolated  that year's population × households per resident,
 *                       interpolated between the two censuses (bracket)
 *   ratio-carried       that year's population × the last census's households per resident
 *   interpolated / nearest  as for population (runtime)
 */
export type HouseholdBasis = 'census' | 'ratio-interpolated' | 'ratio-carried' | 'interpolated' | 'nearest'

/** Weakest last. */
export const HOUSEHOLD_BASIS_ORDER: readonly HouseholdBasis[] = ['census', 'ratio-interpolated', 'ratio-carried', 'interpolated', 'nearest']

export interface HouseholdValue {
  /** Households. */
  value: number
  basisYear: number
  basis: HouseholdBasis
  /** ratio-interpolated: the two censuses; ratio-carried: [census, census]; interpolated: the stored years. */
  bracket?: [number, number]
}

interface StoredYear<B> { value: number; basis: B; source?: string; bracket?: [number, number] }
type YearTable<B> = Record<string, Record<string, StoredYear<B>>>
type AreaTable = Record<string, { km2: number; basis: string }>

const POPULATION = denominators.population as unknown as Record<RegionLevel, YearTable<StoredPopulationBasis>>
const HOUSEHOLDS = denominators.households as unknown as Record<RegionLevel, YearTable<HouseholdBasis>>
const AREA: Record<RegionLevel, AreaTable> = denominators.area as unknown as Record<RegionLevel, AreaTable>

/** Outside the known years, the nearest year is used only within this many years. */
const NEAREST_YEAR_LIMIT = 10

function canonicalRegion(region: string, level: RegionLevel): string | null {
  return level === 'district' ? resolveDistrict(region) : resolveProvince(region)
}

const sortedYearsCache = new Map<string, number[]>()
function knownYears(kind: string, table: Record<string, unknown> | undefined, level: RegionLevel, region: string): number[] {
  const key = `${kind}:${level}:${region}`
  let years = sortedYearsCache.get(key)
  if (!years) {
    years = Object.keys(table ?? {}).map(Number).sort((a, b) => a - b)
    sortedYearsCache.set(key, years)
  }
  return years
}

/**
 * A stored yearly figure for a year: its own basis when stored; between two
 * stored years a straight line ('interpolated'); outside the stored range the
 * nearest year within NEAREST_YEAR_LIMIT ('nearest'), otherwise null. With
 * `backwards: false` years before the first stored one get null.
 */
function yearLookup<B extends string>(
  kind: string,
  tables: Record<RegionLevel, YearTable<B>>,
  region: string,
  level: RegionLevel,
  year: number,
  { backwards = true }: { backwards?: boolean } = {},
): { value: number; basisYear: number; basis: B | 'interpolated' | 'nearest'; bracket?: [number, number] } | null {
  const name = canonicalRegion(region, level)
  if (!name || !Number.isFinite(year)) return null
  const table = tables[level][name]
  const years = knownYears(kind, table, level, name)
  if (!table || years.length === 0) return null

  const exact = table[String(year)]
  if (exact) return { value: exact.value, basisYear: year, basis: exact.basis, ...(exact.bracket ? { bracket: [exact.bracket[0], exact.bracket[1]] as [number, number] } : {}) }

  const first = years[0]
  const last = years[years.length - 1]
  if (year < first && !backwards) return null
  if (year < first || year > last) {
    const nearest = year < first ? first : last
    if (Math.abs(nearest - year) > NEAREST_YEAR_LIMIT) return null
    return { value: table[String(nearest)].value, basisYear: nearest, basis: 'nearest' }
  }
  let i = 0
  while (years[i + 1] < year) i += 1
  const y0 = years[i]
  const y1 = years[i + 1]
  const v0 = table[String(y0)].value
  const v1 = table[String(y1)].value
  const value = Math.round(v0 + ((v1 - v0) * (year - y0)) / (y1 - y0))
  return { value, basisYear: year, basis: 'interpolated', bracket: [y0, y1] }
}

/**
 * Resident population of a region in a year. Stored years (every year from
 * 1981 for districts and provinces, except Jaffna and Kilinochchi before 2012)
 * return their own basis; between two stored years the value is linearly
 * interpolated; outside the stored range the nearest year is used if it is
 * within NEAREST_YEAR_LIMIT years, otherwise null.
 */
export function populationFor(region: string, level: RegionLevel, year: number): PopulationValue | null {
  return yearLookup('population', POPULATION, region, level, year)
}

/**
 * Households in a region in a year: census counts (1981, 2001, 2012, 2024),
 * and every other year from 1981 the population × households per resident
 * from the censuses around it. After the last stored year the nearest one is
 * used, as for `populationFor`; before the first, nothing: household size
 * shrank from about 5 persons in 1981 to 3.5 in 2024, too fast to borrow a
 * later count for an earlier population.
 */
export function householdsFor(region: string, level: RegionLevel, year: number): HouseholdValue | null {
  return yearLookup('households', HOUSEHOLDS, region, level, year, { backwards: false })
}

/** Land area of a region (km²), or null for an unknown name. */
export function areaFor(region: string, level: RegionLevel): AreaValue | null {
  const name = canonicalRegion(region, level)
  const row = name ? AREA[level][name] : undefined
  return row ? { km2: row.km2, basis: row.basis as AreaValue['basis'] } : null
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export type NormalizationId =
  | 'none' // raw value (for additive totals: proportional symbols, never a choropleth)
  | 'per-capita' // money or consumption per resident
  | 'per-1000' // per 1,000 residents
  | 'per-10k' // per 10,000 residents
  | 'per-100k' // per 100,000 residents
  | 'pct-population' // % of resident population
  | 'per-household' // money, consumption or persons per household
  | 'per-100-households' // accounts, vehicles, housing units per 100 households
  | 'per-1000-households' // house-breaking per 1,000 households
  | 'per-km2' // per km² of land area (density)
  | 'per-100km2' // per 100 km² of land area (sparse networks and sites)
  | 'pct-area' // % of land area (hectares / km² of land)

export type NormalizationOptionId = Exclude<NormalizationId, 'none'>

export type DenominatorKind = 'population' | 'households' | 'land-area'

export interface NormalizationOption {
  id: NormalizationOptionId
  denominator: DenominatorKind
  /**
   * Phrase for legends and subtitles that names the denominator: "per 1,000
   * residents", "% of land area"; for flows it also names the numerator
   * ("arrivals per 1,000 residents") so it cannot be read as a resident rate.
   */
  label: string
  /** Numerator noun when the label must name it (visitor flows). */
  noun?: string
}

const BASE_LABEL: Record<NormalizationOptionId, string> = {
  'per-capita': 'per resident',
  'per-1000': 'per 1,000 residents',
  'per-10k': 'per 10,000 residents',
  'per-100k': 'per 100,000 residents',
  'pct-population': '% of residents',
  'per-household': 'per household',
  'per-100-households': 'per 100 households',
  'per-1000-households': 'per 1,000 households',
  'per-km2': 'per km² of land',
  'per-100km2': 'per 100 km² of land',
  'pct-area': '% of land area',
}

const DENOMINATOR_OF: Record<NormalizationOptionId, DenominatorKind> = {
  'per-capita': 'population',
  'per-1000': 'population',
  'per-10k': 'population',
  'per-100k': 'population',
  'pct-population': 'population',
  'per-household': 'households',
  'per-100-households': 'households',
  'per-1000-households': 'households',
  'per-km2': 'land-area',
  'per-100km2': 'land-area',
  'pct-area': 'land-area',
}

/** Every option id, in menu order (URL parsing, review tooling). */
export const NORMALIZATION_OPTION_IDS = Object.keys(BASE_LABEL) as NormalizationOptionId[]

/** Option descriptor; `noun` prefixes the label ("arrivals per 1,000 residents"). */
export function normalizationOption(id: NormalizationOptionId, noun?: string): NormalizationOption {
  const denominator = DENOMINATOR_OF[id]
  const usesNoun = noun && denominator === 'population' && id !== 'pct-population'
  return usesNoun
    ? { id, denominator, label: `${noun} ${BASE_LABEL[id]}`, noun }
    : { id, denominator, label: BASE_LABEL[id] }
}

type EntryLike = Pick<DatasetManifestEntry, 'name'> & Partial<Pick<DatasetManifestEntry, 'originalName' | 'category' | 'id'>>

/**
 * The rates an entity takes against each universe, most natural first. The
 * universe order comes from the profile; this table only says how to scale
 * ("per 100,000" for rare incidents, "per 10,000" for rooms).
 */
const OPTIONS_BY_UNIVERSE: Record<Universe, Partial<Record<Entity, NormalizationOptionId[]>>> = {
  residents: {
    persons: ['pct-population', 'per-1000'],
    'person-events': ['per-1000', 'pct-population'],
    visits: ['per-1000', 'per-100k'],
    incidents: ['per-100k', 'per-1000'],
    'property-crime': ['per-100k', 'per-1000'],
    rooms: ['per-10k', 'per-100k'],
    accounts: ['per-1000'],
    vehicles: ['per-1000'],
    facilities: ['per-100k', 'per-10k'],
    money: ['per-capita'],
    energy: ['per-capita'],
    water: ['per-capita'],
  },
  households: {
    population: ['per-household'],
    'property-crime': ['per-1000-households'],
    accounts: ['per-100-households'],
    vehicles: ['per-100-households'],
    'housing-units': ['per-100-households'],
    money: ['per-household'],
    energy: ['per-household'],
    water: ['per-household'],
  },
  'land-area': {
    population: ['per-km2'],
    households: ['per-km2'],
    'housing-units': ['per-km2'],
    facilities: ['per-100km2'],
    sites: ['per-100km2'],
    output: ['per-km2'],
    'land-extent': ['pct-area', 'per-km2'],
    length: ['per-100km2', 'per-km2'],
  },
}

/** Why a total is divided the way it is (the rules fallback's reason; curated decisions carry their own). */
const WHY_BY_ENTITY: Partial<Record<Entity, string>> = {
  population: 'The population itself: density in persons per km² of land, or persons per household (dividing by itself is meaningless).',
  persons: 'A group of residents: % of the population (R1.3).',
  'person-events': 'Flows of residents in a year (registrations, births, net change): per 1,000 residents.',
  visits: 'Where-it-happened flows (R1.4): per 1,000 residents, labelled with the numerator ("arrivals per 1,000 residents") so it is not read as a resident rate.',
  incidents: 'Incidents and cases: per 100,000 residents (R1.3).',
  'property-crime': 'House-breaking happens to households: per 1,000 households, or per 100,000 residents.',
  rooms: 'Tourism capacity (rooms, beds, establishments) is a facility: per 10,000 residents.',
  accounts: 'Service accounts are held mostly by households: per 100 households (business accounts can take it above 100), or per 1,000 residents.',
  vehicles: 'Registered vehicles: per 1,000 residents (motorisation rate), or per 100 households (ownership).',
  facilities: 'Facilities: per 100,000 residents (R1.3), or per 100 km² of land for spatial coverage.',
  sites: 'Processing sites serve the land around them, not residents: per 100 km² of land.',
  households: 'A count of households: households per km² of land.',
  'housing-units': 'Housing units against households: per 100 households (below 100 means households share), or per km² of land.',
  energy: 'Electricity sold: per resident, or per household.',
  water: 'Water sold: per resident, or per household.',
  output: 'Physical output tied to land: per km² of land (R1.3).',
  'land-extent': 'Land extent (hectares): share of land area (R1.3).',
  length: 'Length of road or network: km per 100 km² of land (R1.3; per km² reads 0.0x for most classes).',
}

const MONEY_WHY: Partial<Record<DatasetProfile['subject'], string>> = {
  government: 'A public budget serves residents: per resident (R1.3). A provincial council budget covers devolved services only, not all public spending.',
  utility: 'Utility bills: per resident, or per household.',
  households: 'Household money totals: per household, or per resident.',
}

/** Why the profile leads to these options (or to none). */
function whyFor(profile: DatasetProfile): string {
  switch (profile.statistic) {
    case 'rate':
      return 'Percent, rate, index or ratio: already comparable across regions, map as-is (R1.1).'
    case 'average':
      return 'An average per household, person or hectare as published: already comparable across regions, map as-is (R1.1).'
    case 'distinct-count':
      return 'A count that does not sum across regions (banks operating in a district): not a rate, show as symbols.'
    default:
      break
  }
  if (profile.entity === 'money') return MONEY_WHY[profile.subject] ?? 'Money totals: per capita (R1.3).'
  return WHY_BY_ENTITY[profile.entity] ?? 'No denominator is known to suit this total: show as symbols.'
}

/**
 * Every valid normalisation for a dataset + metric, recommended first: for
 * each universe of the dataset's profile, in order, the rates its entity
 * takes against it. Empty means the value is either already a rate or an
 * average (non-additive: map it as-is) or a total with no suitable
 * denominator (proportional symbols). `'none'` is never listed: for additive
 * totals the raw value is a symbol map, not a choropleth. This is the menu;
 * `displayModeFor` / `resolveMapDecision` give the default.
 */
export function normalizationOptions(measure: MeasureSpec, entry: EntryLike | null | undefined, metric?: string | null): NormalizationOption[] {
  return optionsForProfile(profileDataset(measure, entry, metric), entry, metric)
}

function optionsForProfile(profile: DatasetProfile, entry: EntryLike | null | undefined, metric?: string | null): NormalizationOption[] {
  const noun = profile.entity === 'visits' ? flowNoun(entry, metric) : undefined
  const ids = profile.universes.flatMap((u) => OPTIONS_BY_UNIVERSE[u][profile.entity] ?? [])
  return Array.from(new Set(ids)).map((id) => normalizationOption(id, noun))
}

/**
 * Whether denominators exist for an option at a level: land area always; a
 * population or household option needs at least one of `years` (2012 when
 * omitted) with a figure for every region of the level.
 */
export function optionAvailable(option: NormalizationOption | NormalizationOptionId, level: RegionLevel, years?: readonly number[]): boolean {
  const id = typeof option === 'string' ? option : option.id
  const regions = Object.keys(AREA[level])
  const kind = DENOMINATOR_OF[id]
  if (kind === 'land-area') return regions.length > 0
  const lookup = kind === 'households' ? householdsFor : populationFor
  const candidates = years && years.length > 0 ? years : [2012]
  return candidates.some((y) => regions.every((r) => lookup(r, level, y) !== null))
}

export type PopulationCoverage = Partial<Record<PopulationBasis | 'none', number>>
export type HouseholdCoverage = Partial<Record<HouseholdBasis | 'none', number>>

function basisCoverage(lookup: (r: string, level: RegionLevel, y: number) => { basis: string } | null, level: RegionLevel, years: readonly number[]): Record<string, number> {
  const regions = Object.keys(AREA[level])
  const counts: Record<string, number> = {}
  for (const y of years) {
    for (const r of regions) {
      const key = lookup(r, level, y)?.basis ?? 'none'
      counts[key] = (counts[key] ?? 0) + 1
    }
  }
  const n = years.length * regions.length
  return n === 0 ? {} : Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / n]))
}

/**
 * For a dataset's years at a level: the share (0–1) of region-years whose
 * population denominator has each basis ('none' = no denominator). Shares sum
 * to 1; empty when there are no years. Used by npm run report:denominators.
 */
export function populationBasisCoverage(level: RegionLevel, years: readonly number[]): PopulationCoverage {
  return basisCoverage(populationFor, level, years) as PopulationCoverage
}

/** The same for household denominators. */
export function householdBasisCoverage(level: RegionLevel, years: readonly number[]): HouseholdCoverage {
  return basisCoverage(householdsFor, level, years) as HouseholdCoverage
}

export type DisplayMode = 'choropleth' | 'normalized-choropleth' | 'symbols'

/**
 * How the map draws a dataset by default (rule table only; see
 * `resolveMapDecision` for curated overrides). Non-additive rates →
 * choropleth; additive totals with a valid denominator at this level (and,
 * when given, for these years) → normalised choropleth with the first
 * available option; any other total, or a non-additive count → proportional
 * symbols on neutral polygons. Raw additive values never resolve to
 * 'choropleth' (R1.1).
 */
export function displayModeFor(
  measure: MeasureSpec,
  entry: EntryLike | null | undefined,
  metric: string | null | undefined,
  level: RegionLevel | 'national' | null | undefined,
  years?: readonly number[],
): DisplayMode {
  if (!measure.additive && measure.kind !== 'count') return 'choropleth'
  if (level !== 'district' && level !== 'province') return 'symbols'
  return normalizationOptions(measure, entry, metric).some((o) => optionAvailable(o, level, years)) ? 'normalized-choropleth' : 'symbols'
}

// ---------------------------------------------------------------------------
// Curated per-dataset decisions (override the rule table)
// ---------------------------------------------------------------------------

/** A curated map decision for one dataset + metric. */
export interface MapDecision {
  display: DisplayMode
  /** Required for 'normalized-choropleth'. */
  normalization?: NormalizationId
  /**
   * Meaningful diverging midpoint of the mapped value (digest R6.2): 0 for
   * change / growth, 100 for an index based at 100. Omitted: sequential scheme.
   */
  midpoint?: number
  /** Short user-facing caveat (≤ 90 chars), e.g. "Pre-1981 districts used older boundaries". */
  note?: string
  /** One plain sentence a non-specialist could read. */
  reason: string
  /** `decisionSignature(entry, metric)` when the decision was made; a mismatch marks it stale. */
  signature: string
}

/** Decisions keyed by `decisionKey(datasetId, metric)` = `${datasetId}::${metric}`. */
export type MapDecisions = Readonly<Record<string, MapDecision>>

export function decisionKey(datasetId: string, metric: string): string {
  return `${datasetId}::${metric}`
}

export type DecisionEntry = Pick<DatasetManifestEntry, 'id' | 'name' | 'unit' | 'level'> &
  Partial<Pick<DatasetManifestEntry, 'originalName' | 'category' | 'metricUnits' | 'measure' | 'metricMeasures' | 'defaultMetric' | 'years'>>

function metricOf(entry: DecisionEntry, metric?: string | null): string {
  return metric || entry.defaultMetric || 'Value'
}

/** FNV-1a 32-bit as hex: stable across runtimes. */
function fnv1a(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

/**
 * Deterministic fingerprint of what a decision was made about: id, metric,
 * name, unit, the resolved measure's kind / unit / additive, and level. When
 * any of these change upstream the stored decision is stale and the rule
 * table applies again.
 */
export function decisionSignature(entry: DecisionEntry, metric?: string | null): string {
  const m = metricOf(entry, metric)
  const measure = resolveMeasure({ defaultMetric: 'Value', ...entry }, m)
  const parts = [entry.id, m, entry.name, entry.unit ?? '', measure.kind, measure.unit, measure.additive, entry.level]
  return fnv1a(JSON.stringify(parts))
}

export interface MapDecisionResult {
  display: DisplayMode
  /** 'none' for a rate choropleth and for symbols. */
  normalization: NormalizationId
  /** Descriptor of `normalization` (null for 'none'). */
  option: NormalizationOption | null
  /** Every valid option for the UI menu, recommended first (rule table). */
  options: NormalizationOption[]
  /** The dataset's measure for this metric (raw values). */
  measure: MeasureSpec
  /** What the dataset measures (datasetProfile.ts); the options follow from it. */
  profile: DatasetProfile
  source: 'decision' | 'rules'
  reason: string
  /** Diverging midpoint from the decision (R6.2); undefined when `source === 'rules'` or none set. */
  midpoint?: number
  /** User-facing caveat from the decision; undefined when `source === 'rules'` or none set. */
  note?: string
  /** Entity rule id of the profile when `source === 'rules'`. */
  rule?: string
  /** A decision existed but was ignored: stale signature, or invalid for this measure / level. */
  ignoredDecision?: 'stale' | 'invalid'
}

/**
 * The map decision for a dataset + metric at a level. A curated decision wins
 * when its signature is current and it is valid (never a raw choropleth of an
 * additive total, never a denominator the dataset's classification does not
 * offer or the level or years lack); otherwise the classification decides.
 */
export function resolveMapDecision(
  entry: DecisionEntry,
  metric: string | null | undefined,
  level: RegionLevel | 'national' | null | undefined,
  decisions?: MapDecisions | null,
): MapDecisionResult {
  const m = metricOf(entry, metric)
  const measure = resolveMeasure({ defaultMetric: 'Value', ...entry }, m)
  const profile = profileDataset(measure, entry, m)
  const options = optionsForProfile(profile, entry, m)
  const years = entry.years
  const mapLevel = level === 'district' || level === 'province' ? level : null

  let ignoredDecision: MapDecisionResult['ignoredDecision']
  const decision = decisions?.[decisionKey(entry.id, m)]
  if (decision) {
    if (decision.signature !== decisionSignature(entry, m)) {
      ignoredDecision = 'stale'
    } else {
      const norm = decision.normalization
      const rawTotalChoropleth = decision.display === 'choropleth' && (measure.additive || measure.kind === 'count')
      // The classification bounds the choice: a decision picks among the options its profile offers.
      // Only a total the classifier cannot place (entity 'other') takes any denominator: there the
      // reviewer's decision is the classification.
      const unclassifiedTotal = profile.statistic === 'total' && profile.entity === 'other'
      const outsideProfile = !!norm && norm !== 'none' && !unclassifiedTotal && !options.some((o) => o.id === norm)
      const badNormalization = decision.display === 'normalized-choropleth' &&
        (!norm || norm === 'none' || !mapLevel || outsideProfile || !optionAvailable(norm, mapLevel, years))
      if (rawTotalChoropleth || badNormalization) {
        ignoredDecision = 'invalid'
      } else {
        const normalization: NormalizationId = decision.display === 'normalized-choropleth' ? norm! : 'none'
        const option = normalization === 'none'
          ? null
          : options.find((o) => o.id === normalization) ?? normalizationOption(normalization)
        return {
          display: decision.display,
          normalization,
          option,
          options,
          measure,
          profile,
          source: 'decision',
          reason: decision.reason,
          ...(typeof decision.midpoint === 'number' && Number.isFinite(decision.midpoint) ? { midpoint: decision.midpoint } : {}),
          ...(decision.note ? { note: decision.note } : {}),
        }
      }
    }
  }

  const display = displayModeFor(measure, entry, m, level, years)
  const option = display === 'normalized-choropleth' && mapLevel
    ? options.find((o) => optionAvailable(o, mapLevel, years)) ?? null
    : null
  return {
    display,
    normalization: option ? option.id : 'none',
    option,
    options,
    measure,
    profile,
    source: 'rules',
    reason: whyFor(profile),
    rule: profile.rules.entity,
    ...(ignoredDecision ? { ignoredDecision } : {}),
  }
}

// ---------------------------------------------------------------------------
// Derived values
// ---------------------------------------------------------------------------

/** Unit conversions for per-resident quantities, so values read in familiar units. */
const PER_CAPITA_UNITS: Record<string, [unit: string, factor: number]> = {
  gwh: ['kWh', 1e6],
  mwh: ['kWh', 1e3],
  tonnes: ['kg', 1e3],
  tons: ['kg', 1e3],
}

const MULTIPLIER: Partial<Record<NormalizationId, number>> = {
  'per-100km2': 100,
  'per-capita': 1,
  'per-1000': 1e3,
  'per-10k': 1e4,
  'per-100k': 1e5,
  'pct-population': 100,
  'per-household': 1,
  'per-100-households': 100,
  'per-1000-households': 1e3,
}

/** Options that divide a quantity per person or per household, converting GWh → kWh and tonnes → kg. */
const PER_UNIT_OPTIONS: ReadonlySet<NormalizationId> = new Set<NormalizationId>(['per-capita', 'per-household'])

/** Hectares or acres → km², for `pct-area`. */
function areaUnitToKm2(unit: string): number | null {
  const u = unit.toLowerCase()
  if (/^(?:ha|hectares?)$/.test(u)) return 0.01
  if (/^acres?$/.test(u)) return 0.00404686
  if (/^(?:sq\.?\s?km|km2|km²)$/.test(u)) return 1
  return null
}

/** Factor from a stored value to the numerator in the derived unit (before dividing). */
function numeratorFactor(measure: MeasureSpec, option: NormalizationId): number {
  const base = measure.scale
  if (PER_UNIT_OPTIONS.has(option) && measure.kind === 'quantity') {
    const conv = PER_CAPITA_UNITS[measure.unit.trim().toLowerCase()]
    return base * (conv ? conv[1] : 1)
  }
  if (option === 'pct-area') return base * (areaUnitToKm2(measure.unit.trim()) ?? NaN) * 100
  return base * (MULTIPLIER[option] ?? 1)
}

/** What a derived value was divided by, for tooltips and legends (R1.3, R9.1). */
export interface DenominatorInfo {
  kind: DenominatorKind
  /** Persons, households, or km² of land. */
  value: number
  /** Population / households: the year the denominator describes (see PopulationValue.basisYear). */
  year?: number
  basis: PopulationBasis | HouseholdBasis | AreaValue['basis']
  bracket?: [number, number]
}

function denominatorFor(region: string, level: RegionLevel, year: number, option: NormalizationId): DenominatorInfo | null {
  const kind = option === 'none' ? 'population' : DENOMINATOR_OF[option]
  if (kind === 'land-area') {
    const a = areaFor(region, level)
    return a ? { kind: 'land-area', value: a.km2, basis: a.basis } : null
  }
  const p = kind === 'households' ? householdsFor(region, level, year) : populationFor(region, level, year)
  if (!p || p.value <= 0) return null
  return { kind, value: p.value, year: p.basisYear, basis: p.basis, ...(p.bracket ? { bracket: p.bracket } : {}) }
}

interface NormalizedValue {
  /** Derived value in `derivedMeasure` units, or null when there is no denominator (no data, never 0). */
  value: number | null
  denominator: DenominatorInfo | null
}

/**
 * One derived value. `value` is in the measure's stored units (as published,
 * before `scale`). `'none'` returns the value unchanged.
 */
function normalizeValue(
  value: number | null | undefined,
  region: string,
  level: RegionLevel,
  year: number,
  option: NormalizationId,
  measure: MeasureSpec,
): NormalizedValue {
  if (value === null || value === undefined || !Number.isFinite(value)) return { value: null, denominator: null }
  if (option === 'none') return { value, denominator: null }
  const denominator = denominatorFor(region, level, year, option)
  const factor = numeratorFactor(measure, option)
  if (!denominator || !Number.isFinite(factor)) return { value: null, denominator: null }
  return { value: (value * factor) / denominator.value, denominator }
}

export interface NormalizedSeries {
  /** Same keys as the input; a region-year without a denominator is omitted (no data). */
  values: Record<string, Record<number, number>>
  denominators: Record<string, Record<number, DenominatorInfo>>
  /** Region-years that had a value but no denominator. */
  noData: Array<{ region: string; year: number }>
}

/**
 * Normalise a store `seriesData` (region → year → value, keyed by province
 * names at province level). Omitted years stay omitted.
 */
export function normalizeSeries(
  seriesData: Record<string, Record<number, number>>,
  level: RegionLevel,
  option: NormalizationId,
  measure: MeasureSpec,
): NormalizedSeries {
  const out: NormalizedSeries = { values: {}, denominators: {}, noData: [] }
  for (const [region, byYear] of Object.entries(seriesData)) {
    const values: Record<number, number> = {}
    const dens: Record<number, DenominatorInfo> = {}
    for (const [y, v] of Object.entries(byYear)) {
      const year = Number(y)
      if (!Number.isFinite(v)) continue
      const n = normalizeValue(v, region, level, year, option, measure)
      if (n.value === null) {
        out.noData.push({ region, year })
        continue
      }
      values[year] = n.value
      if (n.denominator) dens[year] = n.denominator
    }
    out.values[region] = values
    out.denominators[region] = dens
  }
  return out
}

export interface NormalizedMapRow extends MapData {
  /** The published value before normalisation. */
  rawValue: number
  denominator: DenominatorInfo | null
}

/** The region a map row's value belongs to: its province for province-expanded rows. */
export function mapRowRegion(row: Pick<MapData, 'name' | 'district' | 'originalName'>, level: RegionLevel): string | null {
  if (level === 'district') return resolveDistrict(row.district ?? row.name) ?? resolveDistrict(row.name)
  const fromOriginal = row.originalName ? resolveProvince(row.originalName) : null
  if (fromOriginal) return fromOriginal
  const district = resolveDistrict(row.district ?? row.name)
  return district ? DISTRICT_TO_PROVINCE[district as DistrictName] : resolveProvince(row.name)
}

/**
 * Normalise the store's `data` rows for one year. Province datasets arrive
 * expanded to one row per district carrying the province value
 * (`originalName` = province); each row is divided by its province's
 * denominator, so all districts of a province keep one shared value. Rows
 * without a denominator are dropped (no data) and listed in `noData`.
 */
export function normalizeMapRows(
  rows: readonly MapData[],
  level: RegionLevel,
  year: number,
  option: NormalizationId,
  measure: MeasureSpec,
): { rows: NormalizedMapRow[]; noData: string[] } {
  const out: NormalizedMapRow[] = []
  const noData = new Set<string>()
  for (const row of rows) {
    const region = mapRowRegion(row, level)
    const n = region ? normalizeValue(row.value, region, level, year, option, measure) : { value: null, denominator: null }
    if (n.value === null) {
      noData.add(region ?? row.name)
      continue
    }
    out.push({ ...row, value: n.value, rawValue: row.value, denominator: n.denominator })
  }
  return { rows: out, noData: Array.from(noData) }
}

// ---------------------------------------------------------------------------
// Derived measure
// ---------------------------------------------------------------------------

/** Median magnitude of the non-zero values (zeros say nothing about precision). */
function median(values: readonly number[]): number | null {
  const s = values.filter((v) => Number.isFinite(v) && v !== 0).map(Math.abs).sort((a, b) => a - b)
  if (s.length === 0) return null
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Decimals giving about three significant digits at the typical value, 0–3. */
function decimalsForTypical(typical: number | null, fallback: number): number {
  if (typical === null || typical <= 0) return fallback
  return Math.max(0, Math.min(3, 2 - Math.floor(Math.log10(typical))))
}

const DEFAULT_DECIMALS: Record<NormalizationOptionId, number> = {
  'per-capita': 0,
  'per-1000': 1,
  'per-10k': 1,
  'per-100k': 1,
  'pct-population': 1,
  'per-household': 0,
  'per-100-households': 1,
  'per-1000-households': 1,
  'per-km2': 1,
  'per-100km2': 1,
  'pct-area': 1,
}

/**
 * The MeasureSpec of a normalised value, for `formatValue` and
 * `measureUnitLabel`. Never additive. Money per resident stays `currency`
 * (so it renders "Rs 1,234/person"); everything else is `rate` or `percent`.
 * Pass the option descriptor (not just the id) so flow labels keep their
 * numerator ("arrivals per 1,000 residents"), and the derived values
 * (`sample`) to size `sourceDecimals` to about three significant digits at
 * the typical value.
 */
export function derivedMeasure(
  measure: MeasureSpec,
  normalization: NormalizationId | NormalizationOption,
  sample?: readonly number[],
): MeasureSpec {
  const option = typeof normalization === 'string' ? normalization : normalization.id
  if (option === 'none') return measure
  const descriptor = typeof normalization === 'string' ? normalizationOption(option) : normalization
  const typical = sample ? median(sample) : null
  let decimals = decimalsForTypical(typical, DEFAULT_DECIMALS[option])
  const common = { scale: 1 as const, additive: false, annualRollup: 'mean' as const }
  const unit = measure.unit.trim()

  switch (option) {
    case 'pct-population':
    case 'pct-area':
      return { ...common, kind: 'percent', unit: '%', sourceDecimals: Math.max(1, decimals) }
    case 'per-capita': {
      if (measure.kind === 'currency') {
        return { ...common, kind: 'currency', currency: measure.currency, unit: '/person', sourceDecimals: Math.min(decimals, 1) }
      }
      const conv = PER_CAPITA_UNITS[unit.toLowerCase()]
      const shown = conv ? conv[0] : unit
      return { ...common, kind: 'rate', unit: shown ? `${shown} per person` : 'per person', sourceDecimals: decimals }
    }
    case 'per-household': {
      if (measure.kind === 'currency') {
        return { ...common, kind: 'currency', currency: measure.currency, unit: '/household', sourceDecimals: Math.min(decimals, 1) }
      }
      // The population over households is the average household size: "3.59 persons per household".
      const isPopulation = measure.kind === 'count' && /^(?:persons?|people)$/i.test(unit)
      const conv = measure.kind === 'quantity' ? PER_CAPITA_UNITS[unit.toLowerCase()] : undefined
      const shown = isPopulation ? 'persons' : conv ? conv[0] : unit
      return { ...common, kind: 'rate', unit: shown ? `${shown} per household` : 'per household', sourceDecimals: isPopulation && !sample ? 2 : decimals }
    }
    case 'per-1000':
    case 'per-10k':
    case 'per-100k':
    case 'per-100-households':
    case 'per-1000-households':
      return { ...common, kind: 'rate', unit: descriptor.label, sourceDecimals: decimals }
    case 'per-km2':
    case 'per-100km2': {
      const isPopulation = measure.kind === 'count' && /^(?:persons?|people)$/i.test(unit)
      if (isPopulation && !sample) decimals = 0
      const head = isPopulation ? 'persons' : unit
      const per = option === 'per-km2' ? 'per km²' : 'per 100 km²'
      return { ...common, kind: 'rate', unit: head ? `${head} ${per}` : per, sourceDecimals: decimals }
    }
  }
}
