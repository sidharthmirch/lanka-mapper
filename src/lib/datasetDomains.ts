import type { DatasetManifestEntry } from '@/types'

/**
 * Topic domains that group related datasets (all of power, all of government
 * spending) so a reader can move between them without searching. Upstream
 * categories are uneven (CBSL, World Bank and LDFLK each use their own, and a
 * quarter of the catalog has none), so a dataset's domains come from its own
 * name (its category and tags only when the name matches nothing). The first
 * match is the primary domain; a dataset can belong to several ("Firewood and
 * Gas for Cooking" is energy and housing).
 */
export interface DatasetDomain {
  id: string
  label: string
}

interface DomainRule extends DatasetDomain {
  /** Tested against the dataset's name, original name, category and tags. */
  pattern: RegExp
}

// Order matters: a name is tested against every rule and the first hit is the
// primary domain. Specific subjects come before broad ones ("Electricity
// Sales - Revenue" is energy before it is revenue; "Provincial Council
// Revenue - Licence Fee - Vehicles" is government finance before transport).
const RULES: readonly DomainRule[] = [
  {
    id: 'public-finance',
    label: 'Government revenue and spending',
    pattern: /provincial council|central government|government (?:revenue|expenditure|finance|debt|spending)|fiscal|taxation|\btax(?:es)?\b|excise|stamp duty|turnover tax|budget|revenue (?:&|and) taxation|public (?:debt|finance)|grants? from the central/i,
  },
  {
    id: 'energy',
    label: 'Energy and power',
    pattern: /electric|\bpower\b|energy|petroleum|\bfuel|firewood|cooking gas|\bkwh\b|\bgwh\b|\bmw\b|generation|\bcoal\b|crude oil|\blpg\b|kerosene|diesel|petrol/i,
  },
  {
    id: 'housing',
    label: 'Housing, water and sanitation',
    pattern: /drinking water|water (?:supply|consumption)|\bwater\b|sanitation|toilet|housing|tenure|dwelling|household type|households by type/i,
  },
  {
    id: 'household',
    label: 'Household income, spending and poverty',
    pattern: /household (?:income|expenditure|spending|consumption)|poverty|\bhies\b|gini|income (?:share|distribution)|consumption expenditure/i,
  },
  {
    id: 'labour',
    label: 'Jobs and wages',
    pattern: /labou?r|employ|unemploy|\bwage|workforce|workers|occupation|slbfe|manpower/i,
  },
  {
    id: 'education',
    label: 'Education',
    pattern: /educat|literacy|school|preschool|universit|student|teacher|\ba\/l\b|\bo\/l\b|enrol/i,
  },
  {
    id: 'health',
    label: 'Health',
    pattern: /health|hospital|disease|\bncd\b|mortality|life expectancy|doctor|nurse|immuni|birth|death|fertility|maternal|malnutrition/i,
  },
  {
    id: 'safety',
    label: 'Crime and safety',
    pattern: /crime|police|accident|casualt|safety|offence/i,
  },
  {
    id: 'tourism',
    label: 'Tourism',
    pattern: /touris|hotel|occupancy|visitor|guest night|source markets/i,
  },
  {
    id: 'transport',
    label: 'Transport and roads',
    pattern: /transport|vehicle|\broad|motor|railway|\bbus\b|kilometerage|expressway|aviation|airport|\bports?\b|shipping|cargo|passenger/i,
  },
  {
    id: 'agriculture',
    label: 'Agriculture and fisheries',
    pattern: /agricult|paddy|\brice\b|\btea\b|rubber|coconut|crop|fisher|\bfish|livestock|milk|cultivat|harvest/i,
  },
  {
    id: 'trade',
    label: 'Trade and the external sector',
    pattern: /import|export|\btrade\b|balance of payments|\bbop\b|reserve|remittance|foreign direct|\bfdi\b|external debt|external indebtedness|foreign exchange earnings|investment position|\biip\b|\beds\b|current account|capital account|financial account|tariff/i,
  },
  {
    id: 'prices',
    label: 'Prices and inflation',
    pattern: /price|\bcpi\b|ccpi|ncpi|inflation|deflator/i,
  },
  {
    id: 'money',
    label: 'Banking and money',
    pattern: /bank|credit|deposit|interest rate|money|payment|\bcards?\b|loan|exchange rate|financ|insurance|stock market|share market|treasury|bond|\brtgs\b|cheque/i,
  },
  {
    id: 'economy',
    label: 'Output and growth',
    pattern: /\bgdp\b|national accounts|gross domestic|gross national|value added|industrial production|\bgrowth\b|economy|output|manufactur|industry|construction|services sector/i,
  },
  {
    id: 'population',
    label: 'Population and society',
    // Not "census", "sector", "age" or "gender": in a name those say where the
    // numbers came from or how they are broken down, not what they are about.
    pattern: /population|religio|ethnic|migrat|marriage|heads? of household|living abroad|urbani[sz]|demograph|nationality|asylum|refugee|visa\b|arrivals|departures/i,
  },
]

export const OTHER_DOMAIN: DatasetDomain = { id: 'other', label: 'Other' }

export const DATASET_DOMAINS: readonly DatasetDomain[] = [...RULES.map(({ id, label }) => ({ id, label })), OTHER_DOMAIN]

const BY_ID = new Map(DATASET_DOMAINS.map((d) => [d.id, d]))

export function domainById(id: string): DatasetDomain {
  return BY_ID.get(id) ?? OTHER_DOMAIN
}

type DomainInput = Pick<DatasetManifestEntry, 'name' | 'originalName' | 'category' | 'tags'>

const cache = new WeakMap<object, string[]>()

/** Domain ids for a dataset, primary first; never empty ('other' when nothing matches). */
export function datasetDomainIds(d: DomainInput): string[] {
  const hit = cache.get(d)
  if (hit) return hit
  // Name first: it says what is measured. Category and tags only break ties.
  const own = [d.name, d.originalName].filter(Boolean).join(' · ')
  const context = [d.category, ...(d.tags ?? []).filter((t) => !['local', 'live-catalog', 'national', 'district', 'province', 'timeseries'].includes(t))]
    .filter(Boolean)
    .join(' · ')
  // The category only decides when the name says nothing: census tables all carry
  // the category "Population", and would otherwise all join that topic.
  const match = (text: string) => RULES.filter((rule) => rule.pattern.test(text)).map((rule) => rule.id)
  const fromName = match(own)
  const ids = fromName.length ? fromName : match(context)
  const result = ids.length ? ids : [OTHER_DOMAIN.id]
  cache.set(d, result)
  return result
}

export function primaryDomain(d: DomainInput): DatasetDomain {
  return domainById(datasetDomainIds(d)[0])
}

/** Datasets sharing the primary domain of `d` (not `d` itself), in manifest order. */
export function relatedDatasets<T extends DomainInput & { id: string }>(d: T, manifest: readonly T[]): T[] {
  const domain = datasetDomainIds(d)[0]
  return manifest.filter((other) => other.id !== d.id && datasetDomainIds(other).includes(domain))
}
