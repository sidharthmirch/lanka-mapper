/**
 * Measure resolution: turn the messy unit/scale strings, titles and values the
 * upstream catalogs publish into one canonical `MeasureSpec` per series, so
 * every view formats, totals and rolls up the same number the same way.
 *
 * Everything here is pure and data-only (no network, no React): it is shared
 * by `dataService` for the live LDFLK + nuuuwan catalogs and mirrors the
 * explicit measures `scripts/build-local-datasets.mjs` writes for curated data.
 *
 * Resolution order (first match wins, explicit evidence before title cues):
 *   1. explicit unit: %, index, physical unit, currency
 *   2. title cues: percent → index → counted items → money → rate → physical
 *   3. source conventions (CBSL/ADB category tables that state units elsewhere)
 *   4. fallback from the values themselves (integers → count, else quantity)
 *
 * Magnitude (`scale`) comes from the unit, then the title, then documented
 * source conventions (CBSL population/labour tables are published in '000
 * without saying so). It is never guessed from values alone.
 */
import type { MeasureKind, MeasureSpec } from '@/types'

type MeasureScale = MeasureSpec['scale']
export type AnnualRollup = NonNullable<MeasureSpec['annualRollup']>

interface MeasureContext {
  /** Upstream category (nuuuwan `category`), used for source conventions. */
  category?: string
  /** Upstream source id (`cbsl`, `world_bank`, `adb`, `imf`, `ldflk`, …). */
  sourceId?: string
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

/** Cell strings that mean "no value published" in Sri Lankan statistical tables. */
const MISSING_CELL_RE = /^(?:-+|–|—|\.{2,}|…|n\.?\s*a\.?|n\/a|na|nil|null|none|x|\*+|not available|not applicable)$/i

/**
 * Parse one published table cell into a finite number, or `null` when the
 * source published no value. Handles thousands separators ("1,234"), footnote
 * markers ("12.5*", "1,234(a)", "98.1 r", "45†"), trailing percent signs, the
 * usual missing-value glyphs ("-", "n.a.", "…") and blanks. A bare number
 * stays as-is; this never rescales.
 */
export function parseNumericCell(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  let t = value.replace(/[\u00a0\u2009\u202f]/g, ' ').trim()
  if (!t || MISSING_CELL_RE.test(t)) return null
  t = t
    .replace(/\((?:[a-z]{1,2}|\d{1,2})\)\s*$/i, '') // footnote "(a)" / "(1)"
    .replace(/[*\u2020\u2021\u00a7\u00b6#]+\s*$/, '') // footnote glyphs
    .replace(/\s+[a-z]{1,2}$/i, '') // revision flags "98.1 r", "12 p"
    .replace(/(\d)[a-z]$/i, '$1') // glued flag "98.1r"
    .replace(/%\s*$/, '')
    .trim()
  const unsigned = t.replace(/^[+−-]/, '')
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$|^\.\d+$/.test(unsigned)) return null
  const n = Number(t.replace(/,/g, '').replace(/^−/, '-'))
  return Number.isFinite(n) ? n : null
}

/** Zero is a value this series really takes: it is all zeros, or a zero recurs after its first non-zero value. */
export function hasMeaningfulZero(values: number[]): boolean {
  const first = values.findIndex((v) => v !== 0)
  return first === -1 || values.slice(first).some((v) => v === 0)
}

export interface LeadingZeroOptions {
  /**
   * Evidence from outside the series (e.g. a sibling region in the same
   * group is all zeros) that zero is a real value of this measure; the
   * leading run is then kept.
   */
  zeroIsMeaningful?: boolean
  /**
   * A placeholder run is followed by a series that *steps* into existence:
   * its first non-zero value is at least this fraction of the median
   * non-zero magnitude. A series that *ramps* up from zero (mobile
   * subscriptions, coal's share of generation), or has a single non-zero
   * observation, keeps its zeros. 0 disables the shape test (callers that
   * judge by sibling evidence instead).
   */
  stepRatio?: number
}

/**
 * Step threshold, tuned on the nuuuwan snapshot's 34 national series that
 * open with zeros: real-zero series ramp in at ≤ 0.56 of their median
 * (national expressway km 0.56, coal share 0.27, mobile subscriptions ~0),
 * placeholder series step in at ≥ 0.60 (LECO bulk-supply revenue 0.60,
 * GCE candidates 0.74–1.04, effective exchange-rate indices ~1.0).
 */
const LEADING_ZERO_STEP_RATIO = 0.58

/**
 * Drop a series' leading run of zeros when it is a "not yet collected"
 * placeholder rather than data. CBSL tables zero-fill the years before a
 * series starts ("All candidates sat for GCE (A-L)": 2000–2004 = 0, then
 * 2005 = 203,688). The run is a placeholder only when
 *   - the series has no zero after its first non-zero value (all-zero
 *     series and zeros inside or after the data are real),
 *   - nothing outside the series shows zero is meaningful for the measure
 *     (`zeroIsMeaningful`), and
 *   - the series steps into existence rather than ramping up from zero.
 * Returns the kept observations in period order, the period keys dropped,
 * and, when a leading run was kept, why.
 */
export function dropLeadingZeroRun<K extends string | number>(
  entries: Array<[K, number]>,
  options: LeadingZeroOptions = {},
): { kept: Array<[K, number]>; dropped: K[]; keptBecause?: 'later-zero' | 'siblings' | 'ramp' } {
  const order = (key: K) => {
    const p = parsePeriodKey(key)
    return p ? p.year * 100 + (p.month ?? 0) : Number.POSITIVE_INFINITY
  }
  const sorted = [...entries].sort((a, b) => order(a[0]) - order(b[0]))
  const firstNonZero = sorted.findIndex(([, v]) => v !== 0)
  if (firstNonZero <= 0) return { kept: sorted, dropped: [] }
  const rest = sorted.slice(firstNonZero)
  if (rest.some(([, v]) => v === 0)) return { kept: sorted, dropped: [], keptBecause: 'later-zero' }
  if (options.zeroIsMeaningful) return { kept: sorted, dropped: [], keptBecause: 'siblings' }
  const ratio = options.stepRatio ?? LEADING_ZERO_STEP_RATIO
  if (ratio > 0) {
    // One non-zero observation cannot show a step ("COVID-19 deaths": 0 until 2021).
    if (rest.length < 2) return { kept: sorted, dropped: [], keptBecause: 'ramp' }
    const magnitudes = rest.map(([, v]) => Math.abs(v)).sort((a, b) => a - b)
    const mid = magnitudes.length / 2
    const median = magnitudes.length % 2 ? magnitudes[Math.floor(mid)] : (magnitudes[mid - 1] + magnitudes[mid]) / 2
    if (Math.abs(rest[0][1]) < ratio * median) return { kept: sorted, dropped: [], keptBecause: 'ramp' }
  }
  return { kept: rest, dropped: sorted.slice(0, firstNonZero).map(([k]) => k) }
}

/**
 * Max fraction digits the source actually publishes, ignoring binary
 * floating-point noise (0.1 + 0.2). Capped at 4: beyond that, digits are
 * model output, not published precision.
 */
export function inferSourceDecimals(values: Iterable<number>, cap = 4): number {
  let max = 0
  for (const v of Array.from(values)) {
    if (!Number.isFinite(v)) continue
    const s = String(Number(v.toPrecision(12)))
    if (s.includes('e')) {
      const [mantissa, exp] = s.split('e')
      const frac = (mantissa.split('.')[1] ?? '').length - Number(exp)
      max = Math.max(max, Math.max(0, frac))
    } else {
      max = Math.max(max, (s.split('.')[1] ?? '').length)
    }
    if (max >= cap) return cap
  }
  return max
}

// ---------------------------------------------------------------------------
// Unit strings
// ---------------------------------------------------------------------------

/** Upstream `scale` strings that carry no real unit. */
const PLACEHOLDER_UNIT_RE =
  /^(?:unit|units|number|numbers|nos?\.?|none|null|value|values|n\.?\s*a\.?|n\/a|tbd|unknown|unspecified|-|—|--)$/i

const BILLION_RE = /\b(?:bn|billions?)\b\.?/i
const MILLION_RE = /\b(?:mn|mln|millions?)\b\.?/i
const THOUSAND_RE = /['’`]\s*0{3}\b|\bthousands?\b|\b000s\b/i
const USD_RE = /\bus\s*\$|\busd\b|\bus\b(?=\s*(?:dollars?|mn|million|bn|billion|\$))|\$\s*(?:mn|million|bn|billion)|^\$$|\(\s*\$/i
const RS_RE = /\b(?:rs|lkr|slrs|rupees?)\b\.?|\blcu\b/i

/** Physical units: canonical label per match, longest/most specific first. */
const PHYSICAL_UNITS: Array<[RegExp, string]> = [
  [/\bgiga\s*watt\s*hours?\b|\bgwh\b/i, 'GWh'],
  [/\bmega\s*watt\s*hours?\b|\bmwh\b/i, 'MWh'],
  [/\bkilo\s*watt\s*hours?\b|\bkwh\b/i, 'kWh'],
  [/\bmega\s*watts?\b|\bmw\b/i, 'MW'],
  [/\bton(?:ne)?\s*-?\s*kilomet(?:re|er)s?\b|\bton-km\b/i, 'ton-km'],
  [/\bpassenger\s*-?\s*(?:kilomet(?:re|er)s?|km)\b/i, 'passenger-km'],
  [/\bmt\s*co2e?\b|\bco2\s*equivalent\b/i, 'tonnes CO2e'],
  [/\bmetric\s*tonn?e?s?\b|\btonnes?\b|\btons?\b|\(\s*t\b|\bmt\b|\(kt\)|\bkilotonn?e?s?\b/i, 'tonnes'],
  [/\bcubic\s*met(?:re|er)s?\b|\bm3\b/i, 'cubic m'],
  [/\bkg\b|\bkilograms?\b/i, 'kg'],
  [/\bsq\.?\s*km\.?|\bsquare\s*kilomet/i, 'sq km'],
  [/\bkilomet(?:re|er)s?\b|\bkm\b|\bkilometerage\b/i, 'km'],
  [/\bhectares?\b|\bha\b/i, 'ha'],
  [/\bacres?\b/i, 'acres'],
  [/\bbushels?\b/i, 'bushels'],
  [/\blit(?:re|er)s?\b/i, 'litres'],
  [/\bteus?\b/i, 'TEUs'],
  [/\bmm\b|\bmillimet(?:re|er)s?\b/i, 'mm'],
  [/°\s*c\b|\bdegrees?\s*celsius\b/i, '°C'],
]

/** Durations: physical but never additive across regions. */
const DURATION_RE = /\((?:[^()]*\b)?(years?|days?|hours?(?: per week)?|months?)\)/i

/** Strip magnitude/currency tokens from a unit string, leaving the noun. */
function stripUnitDecorations(unit: string): string {
  return unit
    .replace(BILLION_RE, ' ')
    .replace(MILLION_RE, ' ')
    .replace(THOUSAND_RE, ' ')
    .replace(USD_RE, ' ')
    .replace(RS_RE, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,/-]+|[\s.,-]+$/g, '')
    .trim()
}

function scaleFromUnit(raw: string | null | undefined): MeasureScale | null {
  const t = (raw ?? '').trim()
  if (!t) return null
  if (BILLION_RE.test(t)) return 1e9
  if (MILLION_RE.test(t)) return 1e6
  if (THOUSAND_RE.test(t)) return 1e3
  return null
}

/**
 * Magnitude declared in a title: "(Rs. Mn)", "USD mn.", "($ million)",
 * "(SLRs million)", "(t '000)", "('000)", "US Million", "(million passenger-km)".
 * Bare "million" mid-sentence is ignored ("per million people").
 */
function scaleFromTitle(title: string): MeasureScale | null {
  const t = title ?? ''
  const near = (word: string) => new RegExp(
    `(?:\\(\\s*[^()]{0,24}?\\b${word}\\b[^()]*\\)|(?:\\b(?:rs|slrs|lkr|usd|us)\\b\\.?|us\\$|\\$)\\s*${word}\\b|\\bin\\s+${word}\\b|[-–]\\s*${word}\\b\\.?\\s*$)`,
    'i',
  )
  if (/per\s+(?:million|thousand|billion)/i.test(t)) {
    // rate denominators are not magnitudes
    const cleaned = t.replace(/per\s+(?:million|thousand|billion)[^,;)]*/gi, '')
    return scaleFromTitle(cleaned)
  }
  if (near('(?:bn|billions?)').test(t)) return 1e9
  if (near('(?:mn|millions?)').test(t) || /\bmt\s*co2e?\b/i.test(t)) return 1e6
  if (/\(\s*[^()]*['’`]\s*000\s*\)|\(\s*thousands?\b[^()]*\)|\bthousand\s+metric\s+tons?\b|\(kt\)|\bkilotonn?e?s?\b/i.test(t)) return 1e3
  return null
}

/**
 * Legacy canonical unit label (the vocabulary `formatMetricValue` already
 * understands): placeholders → '', "%"/"Percentage" → '%', magnitudes fold to
 * Mn/Bn/'000 keeping any currency ("Rs. million" → "Rs. Mn", "US$ '000"),
 * physical units map to short forms ("Metric Tonne" → "tonnes").
 *
 * Moved here from `formatDataValue.normalizeUnitLabel` with two parsing fixes:
 * plural "Billions" now folds to Bn, and a thousands scale keeps its currency
 * ("Rs. '000" used to lose the "Rs.").
 */
export function canonicalUnitLabel(raw: string | null | undefined): string {
  if (raw == null) return ''
  const t = raw.trim().replace(/\s+/g, ' ')
  if (t === '' || PLACEHOLDER_UNIT_RE.test(t)) return ''
  const lower = t.toLowerCase()
  if (t === '%' || lower === 'percent' || lower === 'percentage' || lower === 'per cent') return '%'
  const currency = USD_RE.test(t) ? 'US$' : RS_RE.test(t) ? 'Rs.' : ''
  const magnitude = BILLION_RE.test(t) ? 'Bn' : MILLION_RE.test(t) ? 'Mn' : THOUSAND_RE.test(t) ? "'000" : ''
  if (magnitude) {
    const rest = stripUnitDecorations(t)
    const noun = rest ? canonicalNoun(rest) : ''
    return [currency, magnitude, noun].filter(Boolean).join(' ')
  }
  if (/^index(?: value| points?)?$/i.test(t)) return 'index'
  for (const [re, label] of PHYSICAL_UNITS) {
    if (re.test(t) && stripUnitDecorations(t.replace(re, '')).length === 0) return label
  }
  return t
}

function canonicalNoun(rest: string): string {
  for (const [re, label] of PHYSICAL_UNITS) if (re.test(rest)) return label
  return rest
}

// ---------------------------------------------------------------------------
// Title cues
// ---------------------------------------------------------------------------

const PERCENT_TITLE_RE =
  /%|\bpct\.?(?=\W|$)|\bper\s*cent\b|\bpercent(?:age)?\b|\bmarket share\b|\bshare of\b|\(share\)|\by-?o-?y\b|\byear[- ]on[- ]year\b|\bgrowth\b|\binflation\b|\bpenetration\b/i
/** "<x> rate" phrases that are percentages (not prices or per-1,000 rates). */
const PERCENT_RATE_RE =
  /\b(?:unemployment|employment|literacy|occupancy|participation|interest|deposit|lending|policy|repo|discount|bank|call money|treasury bill|t-bill|yield|inflation|growth|enrol(?:l)?ment|pass|completion|dropout|coverage|utili[sz]ation|vacancy|tax|tariff|capacity utili[sz]ation)\s+rates?\b|\brates?\s+of\s+(?:interest|growth|inflation|unemployment)\b|\bfixed deposit rates?\b|\bweighted (?:average )?(?:lending|deposit|prime) rate\b|\bprime lending rate\b|\bawpr\b|\bawlr\b|\bawdr\b/i
const INDEX_TITLE_RE =
  /\bindex\b|\bindices\b|\(\s*\d{4}\s*=\s*100\s*\)|\b\d{4}\s*=\s*100\b|\bscale\s*\d|\b\d\s*=\s*low\b|\bgpi\b|\bscore\b|governance estimate/i
const COUNT_LEAD_RE = /\b(?:number|no\.|nos\.|volume|count)\s+of\b|\btotal number\b|\bnumber\b\s*$/i
const MONEY_TITLE_RE =
  /\b(?:revenue|expenditures?|income|earnings|receipts|gdp|gnp|gni|gross domestic|gross national|value added|value of|values of|deposits?|loans?|advances|credit(?! cards?\b)|capital(?! ratio| adequacy)|profit|dividends?|tax(?:es)?|duty|duties|fees?|levy|salar(?:y|ies)|wages?(?! rate)|compensation|remittances?|debt|borrowings?|liabilities|assets|balance|investments?|savings|budget|cost|spending|consumption expenditure|grants?|subsid(?:y|ies)|turnover|exports?|imports?|reserves|financing|deficit|surplus|outstanding|payments?|transfers?|premium|price|prices)\b/i
const RATE_TITLE_RE =
  /\bper\b|\/\s*(?:capita|ha|acre|month|day|year|person|household|1,?000)\b|\bper capita\b|\byield\b|\bexchange rates?\b|\bratio\b|\bdensity\b|\bbirth rate\b|\bdeath rate\b|\bmortality\b|\bfertility\b|\blife expectancy\b|\baverage\b|\bmean\b|\bmedian\b|\brate\b|\brates\b/i
const COUNT_NOUNS: Array<[RegExp, string]> = [
  [/\bvehicle population\b|\bvehicles?\b|\bmotor cycles?\b|\bbuses\b|\bbusses\b|\bthree wheelers?\b|\blorries\b|\btractors?\b/i, 'vehicles'],
  [/\bpopulation\b|\bpersons?\b|\bpeople\b|\binhabitants?\b|\bresidents?\b/i, 'persons'],
  [/\bregistrations?\b|\bregistered\b/i, 'registrations'],
  [/\barrivals?\b|\bdepartures?\b|\btourists?\b|\bvisitors?\b|\bpassengers\b/i, 'persons'],
  [/\bstudents?\b|\bpupils?\b|\benrol(?:l)?ment\b|\bcandidates?\b|\badmitted\b|\bgraduates?\b/i, 'students'],
  [/\bteachers?\b|\bdoctors?\b|\bnurses?\b|\bstaff\b|\bemployees?\b|\bemployed\b|\bemployment\b|\bworkers?\b|\blabou?r force\b|\bunemployed\b|\bcadre\b|\bpersonnel\b|\bpersonel\b/i, 'persons'],
  [/\brooms?\b|\baccommodations?\b|\bbeds?\b/i, 'rooms'],
  [/\bcrimes?\b|\boffen[cs]es?\b|\bincidents?\b|\bcases?\b|\bcomplaints?\b|\braids?\b|\bdetections?\b/i, 'incidents'],
  [/\bcasualties\b|\bdeaths\b|\binjur(?:y|ies)\b|\baccidents?\b/i, 'casualties'],
  [/\btransactions?\b|\bcheques?\b|\btraffic\b/i, 'transactions'],
  [/\baccounts?\b|\bcards?\b|\bterminals?\b|\batms?\b|\bsubscri(?:bers?|ptions?)\b|\bconnections?\b|\bphones?\b|\bconsumers?\b/i, ''],
  // Plural only: "Central Bank" in a debt title is an institution, not a count.
  [/\bbanks\b|\bbranches\b|\boutlets?\b|\bfactories\b|\bschools?\b|\bhospitals?\b|\buniversit(?:y|ies)\b|\bstations?\b|\bestablishments?\b|\bsocieties\b/i, ''],
  [/\bbirths?\b|\bmarriages?\b|\bhouseholds?\b|\bfamilies\b|\brefugees?\b|\basylum seekers?\b|\bdeportations?\b|\bmigrants?\b|\bpassports?\b|\bvisas?\b|\bnews\b|\bnotices?\b/i, ''],
]

/**
 * Stocks (positions at a point in time). Strong cues always mean a stock;
 * weak cues only when the title carries no flow cue ("Departures for Foreign
 * Employment" is a flow even though "employment" alone would read as a stock).
 */
const STRONG_STOCK_RE =
  /\boutstanding\b|\bstocks?\b|\bposition\b|\biip\b|\breserves?\b|\bactive\b|\bas at\b|\bend[- ](?:of[- ])?(?:period|year|month)\b|\bmonth end\b|\bcumulative\b|\bpopulation\b|\blabou?r force\b|\bnumber of (?:banks|branches|outlets|accounts|cards|atms?|machines|terminals|factories|schools|hospitals|members|societies|post offices)\b|\bmoney supply\b|\bkilometerage\b/i
const WEAK_STOCK_RE =
  /\bdeposits?\b|\bloans?\b|\badvances\b|\bassets\b|\bliabilities\b|\bdebt\b|\bborrowings\b|\bterminals?\b|\baccounts\b|\bsubscri(?:bers|ptions)\b|\bconnections\b|\bcellular phones\b|\bemployment\b|\bemployed\b|\bunemployed\b|\bcapital\b|\bcapacity\b|\broute\b|\bnetwork\b|\brooms?\b|\bm[124]\b|\bcadre\b|\bstaff\b|\bschools?\b|\bteachers?\b|\buniversities\b|\bfactories\b/i
const FLOW_RE =
  /\btransactions?\b|\barrivals?\b|\barrived\b|\bdepartures?\b|\bregistrations?\b|\bsales\b|\bsold\b|\bproduction\b|\boutput\b|\bissues\b|\bissued\b|\bearnings\b|\breceipts\b|\bpayments?\b|\bvalue of\b|\bvolume of\b|\brevenue\b|\bexpenditure\b|\bconsumption\b|\bcargo\b|\bhandled\b|\bcleared\b|\boperated\b|\bcarried\b|\bremittances?\b|\bexports?\b|\bimports?\b|\bincome\b|\bprofit\b|\bdividends?\b|\btax\b|\bduty\b|\bfees?\b|\bgrants?\b|\bdeficit\b|\bsurplus\b|\bfinancing\b|\bbop\b|\bbalance of payments\b|\bflows?\b|\bdisbursements?\b|\brepayments?\b|\bgeneration\b|\bcatch\b|\bharvest(?:ed)?\b|\bgdp\b|\bvalue added\b|\bcrimes?\b|\bcasualties\b|\baccidents?\b|\bbirths\b|\bdeaths\b|\bcomplaints?\b|\bkilometres\b|\bkilometers\b|\bpassengers\b/i
const NON_ADDITIVE_RE =
  /\bper\b|\bper capita\b|\baverage\b|\bmean\b|\bmedian\b|\bratio\b|\byield\b|\bprices?\b|\bdensity\b|\/\s*(?:month|capita|household|person)\b|\bnumber of banks\b|\bmonthly household\b/i

// ---------------------------------------------------------------------------
// Source conventions
// ---------------------------------------------------------------------------

/** CBSL/ADB tables that state the currency in the table heading, not the series. */
function conventionalCurrency(category: string, title: string): 'Rs' | 'US$' | undefined {
  const c = `${category} ${title}`
  if (/\$\s*million|\(\$|\(in usd terms\)/i.test(category)) return 'US$'
  if (/slrs|\brs\b|\(in rs terms\)/i.test(category)) return 'Rs'
  if (/balance of payments|international investment position|\biip\b|\bbop\b|gross official reserves|\beds\b|external debt|workers'? remittances|tourism earnings|tourist earnings|earnings from tourism|crude oil|cpc import prices/i.test(c)) return 'US$'
  if (/central government finance|provincial councils|national accounts|banking sector|co-operative rural banks|thrift & credit|payment data|electricity sales-revenue|water consumption-revenue|revenue billed|government finance|money and interest/i.test(c)) return 'Rs'
  return undefined
}

/** CBSL population/labour tables publish persons in '000 with a blank scale. */
function conventionalScale(category: string, title: string, kind: MeasureKind, values: number[]): MeasureScale | null {
  if (kind !== 'count') return null
  const cbslThousands = /population statistics|labou?r force and employment|labor force/i.test(category)
    || /\bmid[- ]year population\b|\bpopulation\s*\(census\)/i.test(title)
  if (!cbslThousands) return null
  // Sri Lanka's population is ~22 million: a persons series that tops out
  // below 100,000 at national/province level can only be in thousands.
  const max = values.reduce((m, v) => (Number.isFinite(v) ? Math.max(m, Math.abs(v)) : m), 0)
  return max > 0 && max < 100_000 ? 1e3 : null
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

function physicalUnitFrom(text: string): string | null {
  for (const [re, label] of PHYSICAL_UNITS) if (re.test(text)) return label
  return null
}

function rateUnitFrom(text: string): string {
  const per = text.match(/\bper\s+(1[\s,]?000|100[\s,]?000|100|10[\s,]?000)\s*([a-z ]{0,30}?)(?:\)|$|,)/i)
  if (per) {
    const n = per[1].replace(/\s/g, '').replace(/(\d)(?=(\d{3})+$)/g, '$1,')
    const noun = per[2].trim()
    return `per ${n}${noun ? ` ${noun}` : ''}`
  }
  if (/\bper capita\b|\/\s*capita\b/i.test(text)) return 'per capita'
  if (/\bkg\s*(?:per|\/)\s*(?:hectare|ha)\b/i.test(text)) return 'kg/ha'
  if (/\bbushels?\s*(?:per|\/)\s*acre\b/i.test(text)) return 'bushels/acre'
  if (/\bhours?\s+per\s+week\b/i.test(text)) return 'hours/week'
  return ''
}

function countNounFrom(text: string): string | null {
  for (const [re, label] of COUNT_NOUNS) if (re.test(text)) return label
  return null
}

const POINT_IN_TIME_RE = /\bmonth[- ]end\b|\bend[- ](?:of[- ])?(?:period|month|year)\b|\bas at\b/i
const CUMULATIVE_TITLE_RE = /\bcumulative\b|\bytd\b|\byear[- ]to[- ]date\b/i
const CHANGE_TITLE_RE = /\by-?o-?y\b|\byear[- ]on[- ]year\b|\b(?:change|growth)\b/i

/**
 * Whether a series' year-end observation is its annual value, so a `last`
 * roll-up must not label a partial year: YTD-cumulative series (detected
 * from the data, or named so) and year-on-year change/growth percentages.
 */
export function requiresYearEnd(measure: MeasureSpec, title: string, detectedCumulative = false): boolean {
  if (detectedCumulative || CUMULATIVE_TITLE_RE.test(title)) return true
  return measure.kind === 'percent' && CHANGE_TITLE_RE.test(title)
}

/**
 * How a sub-annual series becomes one value per year. Non-additive measures
 * (rates, percents, indices, prices, averages) never sum: they take the mean,
 * or the last value when the series is explicitly end-of-period or a
 * year-on-year change (December's y-o-y is the published annual change; a
 * mean of monthly y-o-y rates is a number nobody published). Additive flows
 * sum; stocks and YTD-cumulative flows take the year's last value. With no
 * cue either way, `last` is used: it always shows a value the source
 * actually published, where a wrong `sum` would invent a 12x figure.
 */
function pickRollup(additive: boolean, name: string, category: string, isCumulative: boolean): AnnualRollup {
  if (!additive) return POINT_IN_TIME_RE.test(name) || CHANGE_TITLE_RE.test(name) ? 'last' : 'mean'
  if (isCumulative || CUMULATIVE_TITLE_RE.test(name)) return 'last'
  if (STRONG_STOCK_RE.test(name)) return 'last'
  if (FLOW_RE.test(name)) return 'sum'
  if (WEAK_STOCK_RE.test(name)) return 'last'
  if (FLOW_RE.test(category)) return 'sum'
  return 'last'
}

export interface ResolveMeasureOptions extends MeasureContext {
  /** Series accumulates within each year (YTD); see `isCumulativeWithinYear`. */
  cumulative?: boolean
}

/** Curated, source-documented series units that titles don't spell out. */
const KNOWN_SERIES_UNITS: Array<{ re: RegExp; kind: MeasureKind; unit: string }> = [
  // CBSL Agriculture tables: tea & rubber in million kg, coconut in million nuts,
  // paddy extent in '000 ha and production in '000 metric tonnes.
  { re: /\b(?:tea|rubber)\b.*\bproduction\b(?!.*\b(?:growth|y-?o-?y|change)\b)/i, kind: 'quantity', unit: 'kg' },
  { re: /\bcoconut\b.*\bproduction\b(?!.*\b(?:growth|y-?o-?y|change)\b)/i, kind: 'count', unit: 'nuts' },
  { re: /\bpaddy\b.*\b(?:extent|area)\b/i, kind: 'quantity', unit: 'ha' },
  { re: /\bpaddy production\b/i, kind: 'quantity', unit: 'tonnes' },
  // CEB/CBSL electricity sales "Units" are GWh.
  { re: /\belectricity\b.*\bunits\b|\bunits\b.*\belectricity\b/i, kind: 'quantity', unit: 'GWh' },
  // NWSDB water sales "Quantity of Water" are million cubic metres (scale "Mn.").
  { re: /\bquantity of water\b/i, kind: 'quantity', unit: 'cubic m' },
  // LDFLK publishes these two tourism tables as a "Percentage" column summing to 100, not head counts.
  { re: /^tourist arrivals by (?:sex|age)\b/i, kind: 'percent', unit: '%' },
]

function exchangeRateUnit(name: string): string {
  const against = name.match(/\((usd|gbp|eur|jpy|inr|cny|aud|sgd|us\$)\)/i)?.[1]?.toUpperCase()
  if (!against) return ''
  return `per ${against === 'USD' || against === 'US$' ? 'US$' : against}`
}

/**
 * Resolve a canonical measure from an upstream unit/scale string, the series
 * or dataset title, and a sample of its published values (as stored).
 */
export function resolveMeasure(
  rawUnit: string | null | undefined,
  title: string,
  sampleValues: Iterable<number> = [],
  options: ResolveMeasureOptions = {},
): MeasureSpec {
  const values = Array.from(sampleValues).filter((v) => Number.isFinite(v))
  const unitText = (rawUnit ?? '').trim().replace(/\s+/g, ' ')
  const unit = PLACEHOLDER_UNIT_RE.test(unitText) ? '' : unitText
  const category = options.category ?? ''
  const name = (title ?? '').replace(/\s+/g, ' ').trim()
  const parens = (name.match(/\(([^()]*)\)/g) ?? []).join(' ')

  let kind = null as MeasureKind | null
  let displayUnit = ''
  let currency: 'Rs' | 'US$' | undefined
  let additiveOverride: boolean | null = null
  const set = (k: MeasureKind, u = '') => { kind = k; displayUnit = u }

  const unitCurrency = USD_RE.test(unit) ? 'US$' : RS_RE.test(unit) ? 'Rs' : undefined
  const titleCurrency = USD_RE.test(name) ? 'US$' : RS_RE.test(name) ? 'Rs' : undefined
  const unitNoun = stripUnitDecorations(unit)
  const known = KNOWN_SERIES_UNITS.find(({ re }) => re.test(name))

  // 1. Explicit unit string.
  if (unit === '%' || /^(?:percent(?:age)?|per\s*cent|pct\.?)$/i.test(unit) || /^%\s/.test(unit)) set('percent', '%')
  else if (/^index(?: value| points?)?$/i.test(unit)) set('index', 'index')
  else if (unitCurrency) {
    set('currency', unit.match(/\/\s*([a-z]+)/i) ? `/${unit.match(/\/\s*([a-z]+)/i)![1].toLowerCase()}` : '')
    currency = unitCurrency
  } else if (unitNoun && physicalUnitFrom(unitNoun)) set('quantity', physicalUnitFrom(unitNoun)!)
  else if (unitNoun && /^(?:persons?|people|rooms|registrations|vehicles|students|incidents|casualties|households)$/i.test(unitNoun)) {
    set('count', /^(?:person|people)$/i.test(unitNoun) ? 'persons' : unitNoun.toLowerCase())
  }

  // 2. Title cues, most specific first.
  if (!kind) {
    if (/\bpct\.?|%|\bpercent/i.test(parens) || PERCENT_TITLE_RE.test(name) || PERCENT_RATE_RE.test(name)
      || (/interest rates/i.test(category) && /\brates?(?:\b|_)/i.test(name))
      || /\blabou?r statistics-unemployment-/i.test(name)) {
      set('percent', '%')
    } else if (INDEX_TITLE_RE.test(name) || /\bpercentile rank\b|_\s*(?:estimate|standard error)\b|\bindicator\b.*=\s*100\b/i.test(name)) {
      set('index', 'index')
    } else if (known) {
      set(known.kind, known.unit)
    } else if (/\bexchange rates?\b/i.test(name)) {
      set('currency', exchangeRateUnit(name))
      currency = 'Rs'
      additiveOverride = false
    } else if (COUNT_LEAD_RE.test(name)) {
      set('count', countNounFrom(name.replace(/^.*?\b(?:number|no\.|nos\.|volume|count)\s+of\b/i, '')) ?? '')
    } else if (DURATION_RE.test(name)) {
      set('quantity', name.match(DURATION_RE)![1].toLowerCase().replace(/^(year|day|hour|month)$/, '$1s'))
      additiveOverride = false
    } else if (/\b(?:kg|tonnes?|kwh|litres?|oil equivalent)\s+per\b|\bper\s+(?:\d{4}\s+)?ppp\s*\$/i.test(name)) {
      set('rate', rateUnitFrom(name))
    } else if (physicalUnitFrom(parens)) {
      set('quantity', physicalUnitFrom(parens)!)
    } else if (/\b(?:current|constant(?: \d{4})?) international \$/i.test(name)) {
      set('currency', 'intl $')
    } else if (titleCurrency || /\b(?:current|constant) lcu\b/i.test(name) || MONEY_TITLE_RE.test(name)) {
      set('currency', name.match(/\bper\s+(barrel|kg|unit|tonne|litre)\b/i) ? `per ${name.match(/\bper\s+(barrel|kg|unit|tonne|litre)\b/i)![1].toLowerCase()}` : '')
      currency = titleCurrency ?? (/\blcu\b/i.test(name) ? 'Rs' : undefined)
    } else if (RATE_TITLE_RE.test(name)) {
      set('rate', rateUnitFrom(name))
    } else if (physicalUnitFrom(name)) {
      set('quantity', physicalUnitFrom(name)!)
    } else if (countNounFrom(name) !== null) {
      set('count', countNounFrom(name)!)
    }
  }

  // Per-unit rates expressed in a physical unit ("Bushels per Acre", "kWh per capita").
  if (kind === 'quantity' && /\b(?:per|\/)\s*(?:acre|hectare|ha|capita|person|day)\b/i.test(name)) {
    set('rate', rateUnitFrom(name) || displayUnit)
  }

  // 3. Source conventions: money tables whose heading states the currency.
  if (!kind && conventionalCurrency(category, name) && (scaleFromUnit(unit) || scaleFromTitle(name) || MONEY_TITLE_RE.test(category))) {
    set('currency')
  }
  if (kind === 'currency' && !currency && displayUnit !== 'intl $') currency = conventionalCurrency(category, name)

  // 4. Fall back on the values themselves.
  if (!kind) {
    const integral = values.length > 0 && values.every((v) => Number.isInteger(v))
    set(integral ? 'count' : 'quantity', integral ? (countNounFrom(`${category} ${name}`) ?? '') : '')
  }

  const resolvedKind = kind as MeasureKind
  const scale: MeasureScale = (resolvedKind === 'percent' || resolvedKind === 'index')
    ? 1
    : scaleFromUnit(unit) ?? scaleFromTitle(name) ?? scaleFromTitle(category) ?? conventionalScale(category, name, resolvedKind, values) ?? 1

  const nonAdditiveKind = resolvedKind === 'percent' || resolvedKind === 'rate' || resolvedKind === 'index'
  const additive = additiveOverride
    ?? (!nonAdditiveKind && !NON_ADDITIVE_RE.test(name) && !displayUnit.includes('/') && !/^per\b/.test(displayUnit))

  return {
    kind: resolvedKind,
    unit: displayUnit,
    ...(resolvedKind === 'currency' && currency ? { currency } : {}),
    scale,
    ...(values.length > 0 ? { sourceDecimals: inferSourceDecimals(values) } : {}),
    additive,
    annualRollup: pickRollup(additive, name, category, Boolean(options.cumulative)),
  }
}

// ---------------------------------------------------------------------------
// Legacy unit label from a measure (kept on `DatasetManifestEntry.unit`)
// ---------------------------------------------------------------------------

const SCALE_LABEL: Record<MeasureScale, string> = { 1: '', 1e3: "'000", 1e6: 'Mn', 1e9: 'Bn' }

/**
 * Compose the legacy `unit` string from a measure so older formatters (which
 * read magnitude words out of the unit) stay consistent with the measure:
 * { currency Rs, scale 1e6 } → "Rs. Mn"; { count persons, 1e3 } → "'000 persons".
 */
export function legacyUnitFromMeasure(measure: MeasureSpec): string {
  if (measure.kind === 'percent') return '%'
  if (measure.kind === 'index') return 'index'
  const parts: string[] = []
  if (measure.currency) parts.push(measure.currency === 'Rs' ? 'Rs.' : 'US$')
  if (SCALE_LABEL[measure.scale]) parts.push(SCALE_LABEL[measure.scale])
  let label = parts.join(' ')
  if (measure.unit) {
    label = measure.unit.startsWith('/') ? `${label}${measure.unit}` : [label, measure.unit].filter(Boolean).join(' ')
  }
  return label.trim()
}

/** Stable key for grouping series that can share one axis / one formatter. */
export function measureSignature(measure: MeasureSpec): string {
  return [measure.kind, measure.currency ?? '', measure.scale, measure.unit].join('|')
}

/** Short human label for a measure, used to disambiguate split groups. */
export function measureShortLabel(measure: MeasureSpec): string {
  if (measure.kind === 'percent') return '%'
  if (measure.kind === 'index') return 'index'
  const legacy = legacyUnitFromMeasure(measure)
  if (legacy) return legacy
  if (measure.kind === 'count') return 'count'
  if (measure.kind === 'rate') return 'rate'
  return measure.kind
}

/**
 * Combine per-series measures into one group measure (callers group by
 * `measureSignature`, so kind/unit/scale/currency already agree): the widest
 * published precision wins, the group is additive only if every member is,
 * and the most common roll-up describes the group (each series was already
 * rolled up with its own rule).
 */
export function mergeMeasures(measures: MeasureSpec[]): MeasureSpec | undefined {
  if (measures.length === 0) return undefined
  const decimals = measures
    .map((m) => m.sourceDecimals)
    .filter((d): d is number => typeof d === 'number')
  const rollupCounts = new Map<AnnualRollup, number>()
  measures.forEach((m) => { if (m.annualRollup) rollupCounts.set(m.annualRollup, (rollupCounts.get(m.annualRollup) ?? 0) + 1) })
  const rollup = Array.from(rollupCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0]
  return {
    ...measures[0],
    ...(decimals.length > 0 ? { sourceDecimals: Math.max(...decimals) } : {}),
    additive: measures.every((m) => m.additive),
    ...(rollup ? { annualRollup: rollup } : {}),
  }
}

// ---------------------------------------------------------------------------
// Time: period keys, frequency and annual roll-up
// ---------------------------------------------------------------------------

type Frequency = 'annual' | 'semiannual' | 'quarterly' | 'monthly'

export interface PeriodKey {
  year: number
  /** 1–12 for sub-annual observations; null for annual ones. */
  month: number | null
}

/**
 * Parse an upstream period label: "2024", "2024-03", "2024-03-01", "2024 Q1",
 * fiscal / survey years "2019/20" or "2019/2020" (→ the starting year, the
 * convention World Bank WDI uses for HIES 2012/13 → 2012).
 */
export function parsePeriodKey(raw: string | number): PeriodKey | null {
  const t = String(raw).trim()
  let m = t.match(/^(\d{4})$/)
  if (m) return { year: Number(m[1]), month: null }
  m = t.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?(?:T.*)?$/)
  if (m) {
    const month = Number(m[2])
    return month >= 1 && month <= 12 ? { year: Number(m[1]), month } : null
  }
  m = t.match(/^(\d{4})\s*[-/ ]?\s*Q([1-4])$/i)
  if (m) return { year: Number(m[1]), month: Number(m[2]) * 3 }
  m = t.match(/^(\d{4})\s*[/–-]\s*(\d{2}|\d{4})$/)
  if (m) {
    const start = Number(m[1])
    const endRaw = m[2]
    const end = endRaw.length === 2 ? Math.floor(start / 100) * 100 + Number(endRaw) + (Number(endRaw) < start % 100 ? 100 : 0) : Number(endRaw)
    return end === start + 1 ? { year: start, month: null } : null
  }
  return null
}

/** Infer observation frequency from the months present across a series. */
function inferFrequency(periods: PeriodKey[]): Frequency {
  const months = new Set(periods.filter((p) => p.month !== null).map((p) => p.month as number))
  if (months.size === 0) return 'annual'
  const list = Array.from(months)
  if (list.every((mo) => mo === 6 || mo === 12)) return 'semiannual'
  if (list.every((mo) => mo % 3 === 0)) return 'quarterly'
  return 'monthly'
}

const PERIODS_PER_YEAR: Record<Frequency, number> = { annual: 1, semiannual: 2, quarterly: 4, monthly: 12 }

/**
 * Detect year-to-date cumulative series (CBSL fiscal tables, "cumulative"
 * tourism earnings): within each well-covered year the values never fall and
 * the first period is a small fraction of the last.
 */
export function isCumulativeWithinYear(points: Array<[PeriodKey, number]>): boolean {
  const byYear = new Map<number, Array<[number, number]>>()
  for (const [p, v] of points) {
    if (p.month === null) return false
    const list = byYear.get(p.year) ?? []
    list.push([p.month, v])
    byYear.set(p.year, list)
  }
  let checked = 0
  for (const list of Array.from(byYear.values())) {
    if (list.length < 6) continue
    list.sort((a, b) => a[0] - b[0])
    const vals = list.map(([, v]) => v)
    if (vals.some((v) => v < 0)) return false
    let rises = 0
    for (let i = 1; i < vals.length; i++) if (vals[i] >= vals[i - 1]) rises++
    if (rises < vals.length - 1) return false
    const first = vals[0]
    const last = vals[vals.length - 1]
    if (!(last > 0) || first / last > 0.35) return false
    checked++
  }
  return checked >= 2
}

export interface AnnualRollupResult {
  values: Record<number, number>
  frequency: Frequency
  /** ISO 8601 (reduced precision): "2024" for annual data, "2026-03" otherwise. */
  latestObservation: string | null
  /** Years dropped because a flow/average year was incomplete. */
  incompleteYears: number[]
  /** Period keys that appeared more than once for the same year/month (last one wins). */
  duplicatePeriods: string[]
}

/** Drop binary floating-point noise (337.99999999999994 → 338) without touching real precision. */
function denoise(value: number): number {
  return Number(value.toPrecision(12))
}

export interface RollupOptions {
  /**
   * The series' December value *is* the annual figure: YTD-cumulative flows
   * ("Earnings from Tourism-cumulative") and year-on-year change series. A
   * `last` roll-up then needs the year's final period; a Jan–Aug YTD value is
   * not "2025".
   */
  requireYearEnd?: boolean
}

/**
 * Collapse a dated series to one value per year.
 *   sum  — flows: requires every period of the year (12 months / 4 quarters);
 *          a partial year is dropped, never shown as a too-small annual total.
 *   mean — rates, percents, indices, prices: average of the year's periods;
 *          requires a complete year so a Jan–Mar mean is not called "2026".
 *   last — stocks: the year's final observation, accepting a partial year
 *          (it is the latest position); with `requireYearEnd`, only years
 *          whose final period was published.
 * Annual-only series pass through unchanged (one value per year).
 */
export function rollupToAnnual(
  entries: Iterable<[string | number, number]>,
  rollup: AnnualRollup,
  options: RollupOptions = {},
): AnnualRollupResult {
  const points: Array<[PeriodKey, number]> = []
  const seen = new Map<string, number>()
  const duplicatePeriods: string[] = []
  for (const [rawKey, rawValue] of Array.from(entries)) {
    const key = parsePeriodKey(rawKey)
    const value = typeof rawValue === 'number' ? rawValue : parseNumericCell(rawValue)
    if (!key || value === null || !Number.isFinite(value)) continue
    const id = `${key.year}-${key.month ?? 'Y'}`
    if (seen.has(id)) {
      duplicatePeriods.push(id)
      points[seen.get(id)!] = [key, value]
      continue
    }
    seen.set(id, points.length)
    points.push([key, value])
  }
  points.sort((a, b) => (a[0].year - b[0].year) || ((a[0].month ?? 12) - (b[0].month ?? 12)))
  const frequency = inferFrequency(points.map(([p]) => p))
  const latest = points[points.length - 1]?.[0]
  const latestObservation = latest
    ? latest.month === null ? String(latest.year) : `${latest.year}-${String(latest.month).padStart(2, '0')}`
    : null

  const values: Record<number, number> = {}
  const incompleteYears: number[] = []
  if (frequency === 'annual') {
    for (const [p, v] of points) if (p.month === null) values[p.year] = v
    return { values, frequency, latestObservation, incompleteYears, duplicatePeriods }
  }

  const perYear = PERIODS_PER_YEAR[frequency]
  const step = 12 / perYear
  const byYear = new Map<number, Array<[number, number]>>()
  for (const [p, v] of points) {
    // A stray annual observation inside a sub-annual series is ignored.
    if (p.month === null) continue
    const list = byYear.get(p.year) ?? []
    list.push([p.month, v])
    byYear.set(p.year, list)
  }
  for (const [year, list] of Array.from(byYear.entries())) {
    const periodsPresent = new Set(list.map(([mo]) => Math.ceil(mo / step)))
    const complete = periodsPresent.size >= perYear
    const hasYearEnd = list.some(([mo]) => mo === 12)
    if (rollup === 'sum') {
      if (!complete) { incompleteYears.push(year); continue }
      values[year] = denoise(list.reduce((acc, [, v]) => acc + v, 0))
    } else if (rollup === 'mean') {
      if (!complete) { incompleteYears.push(year); continue }
      values[year] = denoise(list.reduce((acc, [, v]) => acc + v, 0) / list.length)
    } else {
      if (options.requireYearEnd && !hasYearEnd) { incompleteYears.push(year); continue }
      values[year] = list[list.length - 1][1]
    }
  }
  return { values, frequency, latestObservation, incompleteYears, duplicatePeriods }
}
