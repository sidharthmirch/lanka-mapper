import { describe, expect, it } from 'vitest'
import type { DatasetManifestEntry, MapData, MeasureSpec } from '@/types'
import { formatValue, measureUnitLabel } from './formatDataValue'
import {
  areaFor,
  decisionKey,
  decisionSignature,
  derivedMeasure,
  displayModeFor,
  householdsFor,
  normalizationOption,
  normalizationOptions,
  normalizeMapRows,
  normalizeSeries,
  populationBasisCoverage,
  populationFor,
  resolveMapDecision,
  type MapDecision,
  type NormalizationId,
} from './normalize'

type Entry = Pick<DatasetManifestEntry, 'id' | 'name' | 'level' | 'unit' | 'defaultMetric' | 'measure'> & { category?: string; years?: number[] }

const count = (unit: string, additive = true): MeasureSpec => ({ kind: 'count', unit, scale: 1, sourceDecimals: 0, additive })

// Real catalog entries (public/data/local/manifest.json, the nuuuwan and LDFLK
// catalogs as resolved by dataService), trimmed to the fields the rules read.
const E: Record<string, Entry> = {
  accommodationsProvince: { id: 'ldflk-datasets-accommodations-by-province', name: 'Accommodations by Province', category: 'Tourism', level: 'province', unit: 'rooms', defaultMetric: 'Value', measure: { kind: 'count', unit: 'rooms', scale: 1, additive: true, annualRollup: 'last' }, years: [2020, 2021, 2022, 2023, 2024] },
  paddyExtent: { id: 'nuuuwan-group-cbsl-agriculture-paddy-paddy-net-extent-harvested-province', name: 'Paddy Net Extent Harvested (Agriculture-Paddy)', category: 'Agriculture', level: 'province', unit: "'000 ha", defaultMetric: 'Value', measure: { kind: 'quantity', unit: 'ha', scale: 1000, sourceDecimals: 1, additive: true } },
  provincialRevenue: { id: 'nuuuwan-group-cbsl-revenue-and-expenditure-of-provincial-councils-total-revenue-province', name: 'Total Revenue', category: 'Provincial Council Revenue', level: 'province', unit: 'Rs. Mn', defaultMetric: 'Value', measure: { kind: 'currency', unit: '', currency: 'Rs', scale: 1e6, sourceDecimals: 0, additive: true } },
  censusPopulation: { id: 'population-by-district-census', name: 'Population by District (Census)', category: 'Population', level: 'district', unit: 'persons', defaultMetric: 'Value', measure: count('persons') },
  midYearPopulation: { id: 'nuuuwan-group-cbsl-population-statistics-mid-year-population-by-province-mid-year-population-province', name: 'Mid Year Population (Population Statistics-Mid-Year Population by Province)', category: 'Population', level: 'province', unit: "'000 persons", defaultMetric: 'Value', measure: { ...count('persons'), scale: 1000 } },
  literacy: { id: 'literacy-rate-by-district', name: 'Literacy Rate by District', category: 'Education', level: 'district', unit: '%', defaultMetric: 'Value', measure: { kind: 'percent', unit: '%', scale: 1, sourceDecimals: 1, additive: false } },
  banks: { id: 'nuuuwan-group-cbsl-banking-sector-all-banks-banking-sector-number-of-banks-district', name: 'Banking Sector - Number of Banks (Banking Sector-All Banks)', level: 'district', unit: '', defaultMetric: 'Value', measure: count('', false) },
  branches: { id: 'nuuuwan-group-cbsl-banking-sector-all-banks-banking-sector-number-of-branches-district', name: 'Banking Sector - Number of Branches (Banking Sector-All Banks)', level: 'district', unit: '', defaultMetric: 'Value', measure: count('') },
  roads: { id: 'nuuuwan-group-cbsl-transport-road-network-road-kilometerage-total-district', name: 'Road Kilometerage - Total (Transport-Road Network)', category: 'Transport', level: 'district', unit: 'km', defaultMetric: 'Value', measure: { kind: 'quantity', unit: 'km', scale: 1, sourceDecimals: 0, additive: true } },
  crime: { id: 'crime-by-district', name: 'Crime by District', category: 'Crime & Safety', level: 'district', unit: 'incidents', defaultMetric: 'Total', measure: count('incidents') },
  vehicles: { id: 'nuuuwan-group-cbsl-transport-motor-vehicles-motor-vehicles-by-land-vehicles-province', name: 'Motor Vehicles by Province-Land Vehicles (Transport-Motor Vehicles)', category: 'Transport', level: 'province', unit: 'vehicles', defaultMetric: 'Value', measure: count('vehicles') },
  teaFactories: { id: 'nuuuwan-group-cbsl-agriculture-tea-no-of-tea-factories-province', name: 'No. of Tea Factories (Agriculture-Tea)', category: 'Agriculture', level: 'province', unit: '', defaultMetric: 'Value', measure: count('') },
  electricity: { id: 'nuuuwan-group-cbsl-industry-and-housing-electricity-sales-electricity-sales-units-total-province', name: 'Electricity Sales - Units - Total (Industry and Housing-Electricity Sales)', category: 'Energy', level: 'province', unit: 'GWh', defaultMetric: 'Value', measure: { kind: 'quantity', unit: 'GWh', scale: 1, sourceDecimals: 2, additive: true } },
  slbfe: { id: 'ldflk-datasets-slbfe-registration-by-district', name: 'SLBFE Registration by District', level: 'district', unit: 'registrations', defaultMetric: 'Value', measure: count('registrations') },
  electricityAccounts: { id: 'nuuuwan-group-cbsl-industry-and-housing-electricity-sales-electricity-sales-no-of-consumer-accounts-total-province', name: 'Electricity Sales - No. of Consumer Accounts - Total (Industry and Housing-Electricity Sales)', category: 'Energy', level: 'province', unit: '', defaultMetric: 'Value', measure: count('') },
  houseBreaking: { id: 'crime-by-district', name: 'Crime by District', category: 'Crime & Safety', level: 'district', unit: 'incidents', defaultMetric: 'H.B. & Theft', measure: count('incidents') },
  councilSpending: { id: 'nuuuwan-group-cbsl-revenue-and-expenditure-of-provincial-councils-expenditure-of-provincial-councils-revenue-and-expenditure-of-provincial-councils-expenditures-total-province', name: 'Provincial Council Expenditure - Total', category: 'Provincial Council Finance', level: 'province', unit: 'Rs. Mn', defaultMetric: 'Value', measure: { kind: 'currency', unit: '', currency: 'Rs', scale: 1e6, sourceDecimals: 0, additive: true } },
  householdSpending: { id: 'household-expenditure-by-district', name: 'Household Expenditure by District', category: 'Economy', level: 'district', unit: 'Rs./month', defaultMetric: 'Total', measure: { kind: 'currency', unit: '/month', currency: 'Rs', scale: 1, sourceDecimals: 0, additive: false } },
  // Not in today's catalog (arrivals are national-only, no schools table yet): the shapes they would arrive in.
  touristArrivals: { id: 'tourist-arrivals-by-district', name: 'Tourist Arrivals by District', category: 'Tourism', level: 'district', unit: 'arrivals', defaultMetric: 'Value', measure: count('arrivals') },
  schools: { id: 'schools-by-district', name: 'Schools by District', category: 'Education', level: 'district', unit: 'schools', defaultMetric: 'Value', measure: count('schools') },
  widgets: { id: 'widgets', name: 'Widgets Shipped', level: 'district', unit: '', defaultMetric: 'Value', measure: count('') },
}

describe('populationFor', () => {
  it.each<[string, string, 'district' | 'province', number, ReturnType<typeof populationFor>]>([
    ['census year', 'Colombo', 'district', 2012, { value: 2324349, basisYear: 2012, basis: 'census' }],
    ['census beats the estimate for the same year', 'Colombo', 'district', 2024, { value: 2375415, basisYear: 2024, basis: 'census' }],
    ['upstream spelling', 'Monaragala', 'district', 2012, { value: 451058, basisYear: 2012, basis: 'census' }],
    ['official estimate after the last census (stored in persons)', 'Colombo', 'district', 2025, { value: 2371000, basisYear: 2025, basis: 'estimate' }],
    ['official estimate adjusted to the censuses around it', 'Western Province', 'province', 2015, { value: 5974873, basisYear: 2015, basis: 'estimate-adjusted', bracket: [2012, 2024] }],
    ['census sum beats the estimate', 'Uva', 'province', 2012, { value: 1266463, basisYear: 2012, basis: 'census' }],
    ['census share between two censuses', 'Mannar', 'district', 2010, { value: 99659, basisYear: 2010, basis: 'share-interpolated', bracket: [1981, 2012] }],
    ['straight line between stored years (pre-1981 province)', 'Uva', 'province', 1975, { value: 850880, basisYear: 1975, basis: 'interpolated', bracket: [1971, 1981] }],
    ['nearest year within 10 years', 'Jaffna', 'district', 2005, { value: 583882, basisYear: 2012, basis: 'nearest' }],
    ['after the last estimate', 'Colombo', 'district', 2030, { value: 2371000, basisYear: 2025, basis: 'nearest' }],
    ['more than 10 years from any count', 'Jaffna', 'district', 2001, null],
    ['before the district existed, beyond 10 years', 'Gampaha', 'district', 1965, null],
    ['unknown region', 'Atlantis', 'district', 2012, null],
  ])('%s', (_label, region, level, year, expected) => {
    expect(populationFor(region, level, year)).toEqual(expected)
  })
})

describe('householdsFor', () => {
  // One rule: census counts are exact; other years are population × households per resident, interpolated
  // between the censuses around them or carried from the last; provinces sum their districts when all have one.
  it.each<[string, string, 'district' | 'province', number, ReturnType<typeof householdsFor>]>([
    ['census count (DCS Table 2.16)', 'Colombo', 'district', 2012, { value: 572475, basisYear: 2012, basis: 'census' }],
    ['between two censuses', 'Colombo', 'district', 2018, { value: 630889, basisYear: 2018, basis: 'ratio-interpolated', bracket: [2012, 2024] }],
    ['after the last census', 'Colombo', 'district', 2025, { value: 660592, basisYear: 2025, basis: 'ratio-carried', bracket: [2024, 2024] }],
    ['a province is the sum of its districts', 'Western', 'province', 2024, { value: 1703420, basisYear: 2024, basis: 'census' }],
    ['2001 was not counted in the North: the province ratio fills it', 'Northern Province', 'province', 2001, { value: 258688, basisYear: 2001, basis: 'ratio-interpolated', bracket: [1981, 2012] }],
    ['the 1981 Jaffna count includes Kilinochchi: nothing before 2012 (never borrowed backwards)', 'Jaffna', 'district', 2005, null],
    ['before the first household census', 'Colombo', 'district', 1975, null],
    ['after the last stored year, the nearest within 10 years', 'Colombo', 'district', 2027, { value: 660592, basisYear: 2025, basis: 'nearest' }],
    ['more than 10 years from any figure', 'Jaffna', 'district', 2001, null],
    ['unknown region', 'Atlantis', 'district', 2012, null],
  ])('%s', (_label, region, level, year, expected) => {
    expect(householdsFor(region, level, year)).toEqual(expected)
  })
})

describe('populationBasisCoverage', () => {
  // One rule: each region-year is counted once under its basis ('none' when there is no denominator).
  it.each<[string, 'district' | 'province', number[], ReturnType<typeof populationBasisCoverage>]>([
    ['a census year', 'district', [2012], { census: 1 }],
    ['the 2001 census skipped 7 districts', 'district', [2001], { census: 18 / 25, 'share-interpolated': 5 / 25, none: 2 / 25 }],
    ['census and estimate years mixed', 'province', [2024, 2025], { census: 0.5, estimate: 0.5 }],
    ['no years', 'district', [], {}],
  ])('%s', (_label, level, years, expected) => {
    const got = populationBasisCoverage(level, years)
    expect(Object.keys(got).sort()).toEqual(Object.keys(expected).sort())
    for (const [k, v] of Object.entries(expected)) expect(got[k as keyof typeof got]).toBeCloseTo(v as number, 10)
  })
})

describe('areaFor', () => {
  it.each<[string, 'district' | 'province', ReturnType<typeof areaFor>]>([
    // Geojson (generalised, lagoons included) deviates > 1%: the official land area is stored.
    ['Jaffna', 'district', { km2: 929, basis: 'official' }],
    ['Galle', 'district', { km2: 1621.7, basis: 'geodesic' }],
    ['Western', 'province', { km2: 3593, basis: 'official' }],
    ['Atlantis', 'district', null],
  ])('%s (%s)', (region, level, expected) => {
    expect(areaFor(region, level)).toEqual(expected)
  })
})

describe('normalization options and default display', () => {
  it.each<[string, Entry, 'district' | 'province' | 'national', NormalizationId[], string, string | undefined]>([
    ['tourism capacity is a facility', E.accommodationsProvince, 'province', ['per-10k', 'per-100k'], 'normalized-choropleth', 'per 10,000 residents'],
    ['visitor flows name their numerator', E.touristArrivals, 'district', ['per-1000', 'per-100k'], 'normalized-choropleth', 'arrivals per 1,000 residents'],
    ['schools', E.schools, 'district', ['per-100k', 'per-10k', 'per-100km2'], 'normalized-choropleth', 'per 100,000 residents'],
    ['bank branches', E.branches, 'district', ['per-100k', 'per-10k', 'per-100km2'], 'normalized-choropleth', 'per 100,000 residents'],
    ['paddy extent', E.paddyExtent, 'province', ['pct-area', 'per-km2'], 'normalized-choropleth', '% of land area'],
    ['provincial revenue', E.provincialRevenue, 'province', ['per-capita'], 'normalized-choropleth', 'per resident'],
    ['census population', E.censusPopulation, 'district', ['per-km2', 'per-household'], 'normalized-choropleth', 'per km² of land'],
    ['mid-year population', E.midYearPopulation, 'province', ['per-km2', 'per-household'], 'normalized-choropleth', 'per km² of land'],
    ['road length', E.roads, 'district', ['per-100km2', 'per-km2'], 'normalized-choropleth', 'per 100 km² of land'],
    ['crime', E.crime, 'district', ['per-100k', 'per-1000'], 'normalized-choropleth', 'per 100,000 residents'],
    ['vehicles', E.vehicles, 'province', ['per-1000', 'per-100-households'], 'normalized-choropleth', 'per 1,000 residents'],
    ['tea factories', E.teaFactories, 'province', ['per-100km2'], 'normalized-choropleth', 'per 100 km² of land'],
    ['electricity used', E.electricity, 'province', ['per-capita', 'per-household'], 'normalized-choropleth', 'per resident'],
    ['electricity accounts: households first', E.electricityAccounts, 'province', ['per-100-households', 'per-1000'], 'normalized-choropleth', 'per 100 households'],
    ['house-breaking: households are at risk', E.houseBreaking, 'district', ['per-1000-households', 'per-100k', 'per-1000'], 'normalized-choropleth', 'per 1,000 households'],
    ['a provincial council budget: per resident only', E.councilSpending, 'province', ['per-capita'], 'normalized-choropleth', 'per resident'],
    ['an average per household is already comparable', E.householdSpending, 'district', [], 'choropleth', undefined],
    ['migrant worker registrations', E.slbfe, 'district', ['per-1000', 'pct-population'], 'normalized-choropleth', 'per 1,000 residents'],
    ['a percent is already a rate', E.literacy, 'district', [], 'choropleth', undefined],
    ['a non-additive count', E.banks, 'district', [], 'symbols', undefined],
    ['a total with no known denominator', E.widgets, 'district', [], 'symbols', undefined],
    ['no population for these years', { ...E.crime, years: [1850, 1860] }, 'district', ['per-100k', 'per-1000'], 'symbols', undefined],
    ['national level', E.provincialRevenue, 'national', ['per-capita'], 'symbols', undefined],
  ])('%s', (_label, entry, level, ids, display, defaultLabel) => {
    const measure = entry.measure!
    expect(normalizationOptions(measure, entry, entry.defaultMetric).map((o) => o.id)).toEqual(ids)
    expect(displayModeFor(measure, entry, entry.defaultMetric, level, entry.years)).toBe(display)
    const decision = resolveMapDecision(entry, entry.defaultMetric, level)
    expect(decision.display).toBe(display)
    expect(decision.option?.label).toBe(defaultLabel)
    // R1.1: a raw additive total never fills polygons.
    if (measure.additive) expect(decision.display).not.toBe('choropleth')
    expect(decision.normalization === 'none').toBe(decision.display !== 'normalized-choropleth')
  })
})

describe('curated decisions', () => {
  const entry = E.accommodationsProvince
  const signature = decisionSignature(entry, 'Value')
  const key = decisionKey(entry.id, 'Value')
  const symbols: MapDecision = { display: 'symbols', reason: 'capacity is better read as counts', signature }

  it.each<[string, Record<string, MapDecision>, string, string]>([
    ['a current decision wins', { [key]: symbols }, 'decision', 'symbols'],
    ['a stale signature is ignored', { [key]: { ...symbols, signature: 'deadbeef' } }, 'rules', 'normalized-choropleth'],
    ['a raw choropleth of a total is rejected', { [key]: { display: 'choropleth', reason: 'x', signature } }, 'rules', 'normalized-choropleth'],
    ['a decision for another metric does not apply', { [decisionKey(entry.id, 'Other')]: symbols }, 'rules', 'normalized-choropleth'],
    ['a denominator outside the classification is rejected (rooms are not land)', { [key]: { display: 'normalized-choropleth', normalization: 'per-km2', reason: 'x', signature } }, 'rules', 'normalized-choropleth'],
  ])('%s', (_label, decisions, source, display) => {
    const result = resolveMapDecision(entry, 'Value', 'province', decisions)
    expect(result.source).toBe(source)
    expect(result.display).toBe(display)
  })

  it('signature is stable and changes when the measure changes', () => {
    expect(decisionSignature({ ...entry }, 'Value')).toBe(signature)
    expect(decisionSignature({ ...entry, measure: { ...entry.measure!, additive: false } }, 'Value')).not.toBe(signature)
    expect(decisionSignature({ ...entry, level: 'district' }, 'Value')).not.toBe(signature)
  })
})

describe('normalizeSeries / normalizeMapRows', () => {
  const revenue = E.provincialRevenue.measure!

  it('divides by the same-year denominator and leaves missing denominators as no data', () => {
    // Western Province 2025: 6,104,000 residents (official estimate); Rs 61,040 Mn → Rs 10,000 per resident.
    const result = normalizeSeries({ 'Western Province': { 2025: 61040, 2040: 1000 }, Atlantis: { 2025: 5 } }, 'province', 'per-capita', revenue)
    expect(result.values['Western Province']).toEqual({ 2025: 10000 })
    expect(result.denominators['Western Province'][2025]).toEqual({ kind: 'population', value: 6104000, year: 2025, basis: 'estimate' })
    expect(result.noData).toEqual([{ region: 'Western Province', year: 2040 }, { region: 'Atlantis', year: 2025 }])
    expect(result.values.Atlantis).toEqual({})
  })

  it('divides by households for a household rate', () => {
    // Western Province 2024: 1,703,420 households (census), so as many accounts is 100 per 100 households.
    const result = normalizeSeries({ 'Western Province': { 2024: 1703420 } }, 'province', 'per-100-households', E.electricityAccounts.measure!)
    expect(result.values['Western Province'][2024]).toBeCloseTo(100, 10)
    expect(result.denominators['Western Province'][2024]).toEqual({ kind: 'households', value: 1703420, year: 2024, basis: 'census' })
  })

  it('gives every district row of a province the province rate', () => {
    const rows: MapData[] = ['Colombo', 'Gampaha', 'Kalutara'].map((d) => ({ name: d, district: d, value: 61040, originalName: 'Western' }))
    const { rows: out, noData } = normalizeMapRows(rows, 'province', 2025, 'per-capita', revenue)
    expect(out.map((r) => r.value)).toEqual([10000, 10000, 10000])
    expect(out.every((r) => r.rawValue === 61040)).toBe(true)
    expect(noData).toEqual([])
  })
})

describe('derivedMeasure renders through formatValue', () => {
  const persons = E.censusPopulation.measure!
  it.each<[string, MeasureSpec, Parameters<typeof derivedMeasure>[1], number, string, string, string]>([
    ['money per resident', E.provincialRevenue.measure!, 'per-capita', 10000, 'Rs 10,000/person', '10K', 'Rs/person'],
    ['per 1,000 residents', E.vehicles.measure!, 'per-1000', 123.44, '123.4 per 1,000 residents', '123.4', 'per 1,000 residents'],
    ['flows keep their numerator', E.touristArrivals.measure!, normalizationOption('per-1000', 'arrivals'), 45.2, '45.2 arrivals per 1,000 residents', '45.2', 'arrivals per 1,000 residents'],
    ['share of residents', persons, 'pct-population', 52.31, '52.3%', '52.3', '%'],
    ['population density', persons, 'per-km2', 1662.7, '1,663 persons per km²', '1.7K', 'persons per km²'],
    ['share of land', E.paddyExtent.measure!, 'pct-area', 11.43, '11.4%', '11.4', '%'],
    ['road density', E.roads.measure!, 'per-100km2', 50.71, '50.7 km per 100 km²', '50.7', 'km per 100 km²'],
    ['electricity per resident', E.electricity.measure!, 'per-capita', 272.4, '272 kWh per person', '272', 'kWh per person'],
    ['electricity per household', E.electricity.measure!, 'per-household', 1014.6, '1,015 kWh per household', '1K', 'kWh per household'],
    ['money per household', E.provincialRevenue.measure!, 'per-household', 45210, 'Rs 45,210/household', '45K', 'Rs/household'],
    ['persons per household (household size)', persons, 'per-household', 3.594, '3.59 persons per household', '3.59', 'persons per household'],
    ['accounts per 100 households', E.electricityAccounts.measure!, 'per-100-households', 98.73, '98.7 per 100 households', '98.7', 'per 100 households'],
  ])('%s', (_label, measure, option, value, tooltip, legend, caption) => {
    const m = derivedMeasure(measure, option)
    expect(m.additive).toBe(false)
    expect(formatValue(value, m, 'tooltip')).toBe(tooltip)
    expect(formatValue(value, m, 'legend')).toBe(legend)
    expect(measureUnitLabel(m, 'legend')).toBe(caption)
  })
})
