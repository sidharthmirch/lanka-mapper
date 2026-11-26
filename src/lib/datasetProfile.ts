/**
 * What a dataset measures, decided before any denominator is chosen.
 *
 * Every dataset × metric is classified on four facets, each from its own
 * small rule list (first match wins, read top to bottom):
 *
 *   statistic  total (sums across regions) / average (per unit already, e.g.
 *              Rs per household per month) / rate (%, index, ratio) /
 *              distinct-count (banks operating in a district: does not sum)
 *   subject    who the figure is about: a government budget, households,
 *              residents, utility customers, the economy, visitors, the land,
 *              service providers
 *   entity     what one unit of the numerator is: a person, a household, an
 *              account, a vehicle, a rupee, a GWh, a hectare, a km …
 *   universes  what the entity can fairly be divided by — residents,
 *              households, land area — most natural first; empty when the
 *              value is already comparable or no universe is known
 *
 * normalize.ts turns (entity, universe) into the "Show as" options, so a
 * provincial council budget and an average household budget can never get
 * the same treatment just because both say "expenditure". Pure and cheap:
 * it runs for every catalog entry, including ones a sync adds later.
 */
import type { DatasetManifestEntry, MeasureSpec } from '@/types'

export type Statistic = 'total' | 'average' | 'rate' | 'distinct-count'

export type Subject =
  | 'government' // public budgets and tax collections
  | 'households' // household survey figures, household counts
  | 'utility' // electricity and water customers (homes and businesses)
  | 'economy' // output: GDP, crops, factories
  | 'visitors' // tourism
  | 'land' // roads, land use
  | 'services' // banks, schools, hospitals
  | 'residents' // people: population, workers, migrants, victims
  | 'unknown'

export type Entity =
  | 'population' // the resident population itself
  | 'persons' // a group of residents (workers, participants)
  | 'person-events' // registrations, births, migration, net change in a year
  | 'visits' // arrivals, guest nights
  | 'incidents' // crimes, accidents, casualties
  | 'property-crime' // house-breaking: households are the ones at risk
  | 'accounts' // utility or service accounts, connections
  | 'vehicles'
  | 'facilities' // bank branches, schools, hospitals
  | 'rooms' // tourism capacity
  | 'sites' // processing sites tied to land (tea factories)
  | 'households' // a count of households
  | 'housing-units'
  | 'money'
  | 'energy' // GWh sold
  | 'water' // cubic metres sold
  | 'output' // crop and industrial production
  | 'land-extent' // hectares
  | 'length' // km of road
  | 'other'

export type Universe = 'residents' | 'households' | 'land-area'

export interface DatasetProfile {
  statistic: Statistic
  subject: Subject
  entity: Entity
  /** What the entity can be divided by, most natural first. Empty: map as published (rates) or as symbols. */
  universes: Universe[]
  /** Short plain description for menus and reports: "Government budget · money", "Households · money (average)". */
  label: string
  /** The rule ids that set subject and entity (reports, tests). */
  rules: { subject: string; entity: string }
}

type EntryLike = Pick<DatasetManifestEntry, 'name'> & Partial<Pick<DatasetManifestEntry, 'originalName' | 'category' | 'id'>>

interface Context {
  measure: MeasureSpec
  /** Lowercased dataset name + original name + category + metric + unit. */
  text: string
  /** Lowercased dataset name + original name + metric: what the dataset says about itself, without its category. */
  own: string
  /** Lowercased metric alone ('' for Value / Total), for metric-specific cues ("H.B. & Theft"). */
  metric: string
  unit: string
}

const isCount = (c: Context) => c.measure.kind === 'count'
const isQuantity = (c: Context) => c.measure.kind === 'quantity'
const AREA_UNITS = /^(?:ha|hectares?|acres?|sq\.?\s?km|km2|km²)$/i
const LENGTH_UNITS = /^(?:km|kilomet(?:re|er)s?|m|metres?|meters?)$/i
const ENERGY_UNITS = /^(?:gwh|mwh|kwh)$/i
const WATER_UNITS = /^(?:cubic m|m3|m³|litres?)$/i

/** Label nouns for visitor flows, most specific first ("tourist arrivals" reads as arrivals). */
export const FLOW_NOUNS = ['arrivals', 'visitors', 'guest nights', 'passengers', 'tourists']
const FLOW_RE = /\b(arrivals?|visitors?|tourists?|guest nights?|passengers?)\b/

function statisticOf(m: MeasureSpec): Statistic {
  if (m.additive) return 'total'
  if (m.kind === 'count') return 'distinct-count'
  if (m.kind === 'currency' || m.kind === 'quantity') return 'average'
  return 'rate'
}

interface Rule<T> { id: string; test: (c: Context) => boolean; value: T }

/** Who the figure is about. Budgets first: "expenditure" alone never decides. */
const SUBJECT_RULES: readonly Rule<Subject>[] = [
  { id: 'public-budget', test: (c) => /\bprovincial councils?\b|\bcentral gov(?:ernmen)?t\b|\bgovernment (?:finance|revenue|expenditure)\b|\blocal gov(?:ernmen)?t\b/.test(c.text), value: 'government' },
  { id: 'utility', test: (c) => /\belectricity sales\b|\bwater consumption\b|\bwater supply\b/.test(c.text), value: 'utility' },
  { id: 'household-survey', test: (c) => /\bhouseholds?\b|\bhies\b|\bhousing units?\b/.test(c.text), value: 'households' },
  { id: 'tourism', test: (c) => FLOW_RE.test(c.text) || /\b(?:tourism|accommodations?|occupancy|hotels?)\b/.test(c.text), value: 'visitors' },
  // Before roads: "Road Accident Casualties" are about people, not the network.
  { id: 'safety', test: (c) => /\bcrimes?\b|\baccidents?\b|\bcasualt(?:y|ies)\b|\boffen[cs]es?\b/.test(c.text), value: 'residents' },
  { id: 'output', test: (c) => /\bgdp\b|\bgross domestic\b|\bproduction\b|\bproduced\b|\bharvest(?:ed)?\b|\bfactor(?:y|ies)\b|\bagricultur/.test(c.text), value: 'economy' },
  { id: 'land-and-roads', test: (c) => /\broad (?:kilometerage|network|length)\b|\bkilometerage\b|\bextent\b|\bland use\b/.test(c.text), value: 'land' },
  { id: 'service-providers', test: (c) => /\bbank(?:s|ing)?\b|\bbranch(?:es)?\b|\boutlets?\b|\bschools?\b|\bhospitals?\b|\bclinics?\b|\bpost offices?\b|\blibrar(?:y|ies)\b|\bpharmac(?:y|ies)\b/.test(c.text), value: 'services' },
  { id: 'people', test: (c) => /\bpopulation\b|\bpersons?\b|\bpeople\b|\blabou?r\b|\bemploy\w*|\bmigra\w*|\bslbfe\b|\bregistrations?\b|\bvehicles?\b|\bliteracy\b|\bpoverty\b|\bunemploy\w*/.test(c.text), value: 'residents' },
  { id: 'unknown-subject', test: () => true, value: 'unknown' },
]

/** What one unit of the numerator is. Measure kind first, then the noun. */
const ENTITY_RULES: readonly Rule<Entity>[] = [
  { id: 'money', test: (c) => c.measure.kind === 'currency', value: 'money' },
  { id: 'land-extent', test: (c) => isQuantity(c) && AREA_UNITS.test(c.unit), value: 'land-extent' },
  { id: 'length', test: (c) => isQuantity(c) && LENGTH_UNITS.test(c.unit), value: 'length' },
  { id: 'energy', test: (c) => isQuantity(c) && (ENERGY_UNITS.test(c.unit) || /\belectricity\b/.test(c.text)), value: 'energy' },
  { id: 'water', test: (c) => isQuantity(c) && (WATER_UNITS.test(c.unit) || /\bwater\b/.test(c.text)), value: 'water' },
  { id: 'output', test: (c) => (isQuantity(c) || isCount(c)) && /\b(?:production|produced|harvest(?:ed)?|output)\b/.test(c.text), value: 'output' },
  // The whole resident population, named in the dataset's own title or metric (a "Population"
  // category alone is not enough: census tables of workers or migrants sit under it too).
  { id: 'population', test: (c) => isCount(c) && /\bpopulation\b/.test(c.own) && !/\b(?:change|growth|vehicles?|aged?|abroad|labou?r|working|migra\w*)\b/.test(c.own), value: 'population' },
  { id: 'visits', test: (c) => isCount(c) && FLOW_RE.test(c.text), value: 'visits' },
  { id: 'rooms', test: (c) => isCount(c) && /\b(?:accommodations?|rooms?|beds?|hotels?|guest ?houses?|establishments?)\b/.test(c.text), value: 'rooms' },
  { id: 'house-breaking', test: (c) => isCount(c) && /\bh\.\s?b\.|\bhouse[- ]?break\w*|\bburglar\w*/.test(c.metric || c.text), value: 'property-crime' },
  { id: 'incidents', test: (c) => isCount(c) && /\b(?:crimes?|incidents?|accidents?|casualt(?:y|ies)|deaths?|injur(?:y|ies)|cases?|offen[cs]es?|complaints?)\b/.test(c.text), value: 'incidents' },
  { id: 'sites', test: (c) => isCount(c) && /\b(?:factor(?:y|ies)|mills?|estates?)\b/.test(c.text), value: 'sites' },
  { id: 'facilities', test: (c) => isCount(c) && /\b(?:schools?|hospitals?|clinics?|police stations?|branch(?:es)?|outlets?|post offices?|banks?|librar(?:y|ies)|pharmac(?:y|ies)|facilit(?:y|ies))\b/.test(c.text), value: 'facilities' },
  { id: 'vehicles', test: (c) => isCount(c) && /\b(?:vehicles?|motor ?cycles?|cars?)\b/.test(c.text), value: 'vehicles' },
  { id: 'accounts', test: (c) => isCount(c) && /\b(?:consumers?|accounts?|connections?|subscri\w+)\b/.test(c.text), value: 'accounts' },
  { id: 'housing-units', test: (c) => isCount(c) && /\b(?:housing units?|dwellings?)\b/.test(c.text), value: 'housing-units' },
  { id: 'households', test: (c) => isCount(c) && /\bhouseholds?\b/.test(c.text), value: 'households' },
  { id: 'person-events', test: (c) => isCount(c) && /\b(?:registrations?|migra\w*|departures?|births?|change)\b/.test(c.text), value: 'person-events' },
  { id: 'persons', test: (c) => isCount(c) && (/\b(?:persons?|people|participants?|employed|workers?|students?|pupils?|members?|voters?)\b/.test(c.text) || /^(?:persons?|people)$/i.test(c.unit)), value: 'persons' },
  { id: 'unknown-entity', test: () => true, value: 'other' },
]

/** The universes a total can be divided by, most natural first. */
function universesOf(statistic: Statistic, entity: Entity, subject: Subject): Universe[] {
  if (statistic !== 'total') return []
  switch (entity) {
    case 'population':
      return ['land-area', 'households'] // density; persons per household
    case 'persons':
    case 'person-events':
    case 'visits':
    case 'incidents':
    case 'rooms':
      return ['residents']
    case 'property-crime': // households are the ones at risk of a break-in
    case 'accounts': // one account per home (plus businesses): coverage reads per household
      return ['households', 'residents']
    case 'housing-units':
      return ['households', 'land-area']
    case 'vehicles':
      return ['residents', 'households']
    case 'facilities':
      return ['residents', 'land-area']
    case 'money':
      // A budget serves residents; a utility bill or a household total is paid by households.
      if (subject === 'utility') return ['residents', 'households']
      if (subject === 'households') return ['households', 'residents']
      return ['residents']
    case 'energy':
    case 'water':
      return ['residents', 'households']
    case 'households':
    case 'sites':
    case 'output':
    case 'land-extent':
    case 'length':
      return ['land-area']
    default:
      return []
  }
}

const SUBJECT_LABEL: Record<Subject, string> = {
  government: 'Government budget',
  households: 'Households',
  utility: 'Utility customers',
  economy: 'Economic output',
  visitors: 'Tourism',
  land: 'Land and roads',
  services: 'Service providers',
  residents: 'Residents',
  unknown: 'Unclassified',
}

const ENTITY_LABEL: Record<Entity, string> = {
  population: 'population',
  persons: 'people',
  'person-events': 'flows of people',
  visits: 'visits',
  incidents: 'incidents',
  'property-crime': 'house-breaking',
  accounts: 'accounts',
  vehicles: 'vehicles',
  facilities: 'facilities',
  rooms: 'rooms',
  sites: 'sites',
  households: 'households',
  'housing-units': 'housing units',
  money: 'money',
  energy: 'electricity',
  water: 'water',
  output: 'output',
  'land-extent': 'land extent',
  length: 'length',
  other: 'other',
}

const STATISTIC_LABEL: Record<Statistic, string> = {
  total: '',
  average: ' (average)',
  rate: ' (rate)',
  'distinct-count': ' (distinct count)',
}

function contextOf(measure: MeasureSpec, entry: EntryLike | null | undefined, metric?: string | null): Context {
  const metricText = metric && !/^(?:value|total)$/i.test(metric) ? metric : ''
  const text = [entry?.name, entry?.originalName, entry?.category, metricText, measure.unit]
    .filter(Boolean)
    .join(' | ')
    .toLowerCase()
  const own = [entry?.name, entry?.originalName, metricText].filter(Boolean).join(' | ').toLowerCase()
  return { measure, text, own, metric: metricText.toLowerCase(), unit: measure.unit.trim() }
}

/** Classify one dataset × metric (the metric's resolved measure decides the statistic). */
export function profileDataset(measure: MeasureSpec, entry: EntryLike | null | undefined, metric?: string | null): DatasetProfile {
  const c = contextOf(measure, entry, metric)
  const statistic = statisticOf(measure)
  const subjectRule = SUBJECT_RULES.find((r) => r.test(c))!
  const entityRule = statistic === 'rate' ? { id: 'rate', value: 'other' as Entity } : ENTITY_RULES.find((r) => r.test(c))!
  const subject = subjectRule.value
  const entity = entityRule.value
  return {
    statistic,
    subject,
    entity,
    universes: universesOf(statistic, entity, subject),
    label: statistic === 'rate' ? `${SUBJECT_LABEL[subject]} · rate or share` : `${SUBJECT_LABEL[subject]} · ${ENTITY_LABEL[entity]}${STATISTIC_LABEL[statistic]}`,
    rules: { subject: subjectRule.id, entity: entityRule.id },
  }
}

/** Numerator noun for labels that must name it (visitor flows: "arrivals per 1,000 residents"). */
export function flowNoun(entry: EntryLike | null | undefined, metric?: string | null): string {
  const text = [entry?.name, entry?.originalName, entry?.category, metric].filter(Boolean).join(' ').toLowerCase()
  return FLOW_NOUNS.find((n) => text.includes(n.replace(/s$/, ''))) ?? 'arrivals'
}
