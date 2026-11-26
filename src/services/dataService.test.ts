import fs from 'node:fs'
import path from 'node:path'
import axios from 'axios'
import { beforeAll, describe, expect, it } from 'vitest'
import type { DatasetManifestEntry } from '@/types'
import {
  fetchDatasetCatalog,
  fetchDatasetSeries,
  fetchDistrictData,
  fetchProvinceData,
  normalizeDistrict,
  normalizeProvince,
  seriesRowsFromTable,
} from './dataService'

const geojsonNames = (file: string): string[] =>
  JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public/data', file), 'utf8'))
    .features.map((f: { properties: { name: string } }) => f.properties.name)

const DISTRICTS = geojsonNames('sri-lanka-districts.geojson')
const PROVINCES = geojsonNames('sri-lanka-provinces.geojson')

describe('region names join the choropleth geojson', () => {
  it('maps every geojson district and province name to itself', () => {
    expect(DISTRICTS).toHaveLength(25)
    expect(PROVINCES).toHaveLength(9)
    DISTRICTS.forEach((name) => expect(normalizeDistrict(name)).toBe(name))
    PROVINCES.forEach((name) => expect(normalizeProvince(name)).toBe(name))
  })

  it.each([
    // [upstream spelling, where it was seen]
    ['Mullative', 'SLBFE 2020'],
    ['Amparai', 'SLBFE 2020'],
    ['Puttalum', 'SLBFE 2020'],
    ['Rathnapura', 'LDFLK accommodations 2024'],
    ['Monaragala', 'LDFLK, CBSL, SLBFE'],
    ['Vavunia', 'data.gov.lk'],
    ['Kurunagala', 'data.gov.lk'],
    ['Polannaruwa', 'data.gov.lk'],
    ['Mulllativu', 'data.gov.lk crime'],
    ['BATTICOLOA', 'CBSL banking'],
    ['MANNER', 'CBSL banking'],
    ['MULATIVU', 'CBSL banking'],
    ['Nuwara - Eliya', 'data.gov.lk'],
    ['Colombo District', 'generic suffix'],
    ['Colombo Mt. Laviniya, Nugegoda', 'data.gov.lk crime police divisions'],
  ])('district %j (%s) resolves to a geojson district', (raw) => {
    expect(DISTRICTS).toContain(normalizeDistrict(raw))
  })

  it.each([['Nothern'], ['North-Western'], ['north central'], ['Sabaragamuwa Province'], ['uva']])(
    'province %j resolves to a geojson province',
    (raw) => {
      expect(PROVINCES).toContain(normalizeProvince(raw))
    },
  )

  it('passes unknown names through so a miss stays visible', () => {
    expect(normalizeDistrict('Narnia')).toBe('Narnia')
    expect(normalizeProvince('Atlantis')).toBe('Atlantis')
  })
})

// ---------------------------------------------------------------------------
// Parsing behaviour through the public API, against an in-memory upstream.
// ---------------------------------------------------------------------------

const months = (year: number, values: number[]) =>
  Object.fromEntries(values.map((v, i) => [`${year}-${String(i + 1).padStart(2, '0')}`, v]))

const UPSTREAM: Record<string, unknown> = {
  'https://api.github.com/repos/LDFLK/datasets/git/trees/main?recursive=1': {
    tree: [
      { path: 'data/statistics/2019/datasets/Occupancy Rates by District/data.json', type: 'blob' },
      { path: 'data/statistics/2020/datasets/Occupancy Rate by District/data.json', type: 'blob' },
      { path: 'data/statistics/2023/datasets/SLBFE Registration by District vs Manpower Level vs Gender/data.json', type: 'blob' },
      { path: 'data/statistics/2024/datasets/SLBFE Registration by District/data.json', type: 'blob' },
    ],
  },
  'https://raw.githubusercontent.com/LDFLK/datasets/main/data/statistics/2019/datasets/Occupancy Rates by District/data.json': {
    columns: ['District', 'Occupancy Rate'],
    rows: [['Colombo', 68.5], ['Mannar', 6.3]],
  },
  'https://raw.githubusercontent.com/LDFLK/datasets/main/data/statistics/2020/datasets/Occupancy Rate by District/data.json': {
    columns: ['District', 'Occupancy Rate'],
    rows: [
      ['Colombo', '15.9'],
      ['Mannar', 0], // COVID year: published zero, must be painted, not dropped
      ['Jaffna', '-'], // not published
      ['Western Province', 18.2], // province subtotal inside a district table
      ['Sri Lanka', 16.1], // national total
    ],
  },
  'https://raw.githubusercontent.com/LDFLK/datasets/main/data/statistics/2023/datasets/SLBFE Registration by District vs Manpower Level vs Gender/data.json': {
    columns: ['District', 'Professional Female', 'Skilled Female', 'Skilled Male'],
    // "Professional Female" is an unpublished all-zero column in 2023.
    rows: [['Amparai', 0, '2,271', 8138], ['Monaragala', 0, 1200, 900], ['Total', 0, 3471, 9038]],
  },
  'https://raw.githubusercontent.com/LDFLK/datasets/main/data/statistics/2024/datasets/SLBFE Registration by District/data.json': {
    columns: ['District', 'Female', 'Male'],
    rows: [['Ampara', 2529, 14990], ['Monaragala', 1400, 1529]],
  },
  'https://raw.githubusercontent.com/nuuuwan/lanka_data_timeseries/data/all.json': [
    // Monthly flow: 2024 complete, 2025 partial.
    { source_id: 'cbsl', category: 'Tourism-Tourist Arrivals', sub_category: 'Total Tourist Arrivals', scale: 'Numbers', cleaned_data: { ...months(2024, Array(12).fill(100)), ...months(2025, [90, 90]) } },
    { source_id: 'cbsl', category: 'Tourism-Tourist Arrivals', sub_category: 'Tourist Arrivals - Y-o-Y Change', scale: 'NULL', cleaned_data: { ...months(2024, [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 38.1]) } },
    // District series named by a misspelt trailing district.
    { source_id: 'cbsl', category: 'Banking Sector-All Banks', sub_category: 'Banking Sector- Number of Branches BATTICOLOA', scale: 'Unit', cleaned_data: { 2020: 95 } },
    { source_id: 'cbsl', category: 'Banking Sector-All Banks', sub_category: 'Banking Sector- Number of Branches COLOMBO', scale: 'Unit', cleaned_data: { 2020: 715 } },
    { source_id: 'cbsl', category: 'Banking Sector-All Banks', sub_category: 'Banking Sector- Demand Deposits', scale: 'Millions', cleaned_data: { 2020: 500 } },
    { source_id: 'cbsl', category: 'Banking Sector-All Banks', sub_category: 'Banking Sector- Savings Deposits', scale: 'Millions', cleaned_data: { 2020: 900 } },
    // Province in the middle of the title; "Colombo City" is not a province.
    { source_id: 'cbsl', category: 'Transport-Road Network', sub_category: 'Road Kilometerage-Western-Class A', scale: ' ', cleaned_data: { 2021: 353 } },
    { source_id: 'cbsl', category: 'Transport-Road Network', sub_category: 'Road Kilometerage-North-Western-Class A', scale: ' ', cleaned_data: { 2021: 410 } },
    { source_id: 'cbsl', category: 'Transport-Road Network', sub_category: 'Road Kilometerage-All Island-Class A', scale: ' ', cleaned_data: { 2021: 4200 } },
    { source_id: 'cbsl', category: 'Transport-Road Network', sub_category: 'Road Network-Expressways', scale: ' ', cleaned_data: { 2021: 300 } },
    // The only series in its national category: a headline indicator.
    { source_id: 'cbsl', category: 'Agriculture-Paddy', sub_category: 'Paddy Production', scale: 'Numbers', cleaned_data: { 2020: 5100000, 2021: 5150000 } },
    // Population published in '000 with a blank scale.
    { source_id: 'cbsl', category: 'Population Statistics-Mid-Year Population by Province', sub_category: 'Mid Year Population-Uva', scale: ' ', cleaned_data: { 2021: 1400 } },
    { source_id: 'cbsl', category: 'Population Statistics-Mid-Year Population by Province', sub_category: 'Mid Year Population-sabaragamuwa', scale: ' ', cleaned_data: { 2021: 2088 } },
  ],
  '/data/local/manifest.json': [
    {
      id: 'gdp', name: 'Provincial GDP', description: '', source: 'local', unit: 'Rs. Mn', level: 'province', path: 'local:gdp',
      years: [2010, 2011], metrics: ['Total'], defaultMetric: 'Total', hasGeo: true, hasTime: true,
      measure: { kind: 'currency', unit: '', currency: 'Rs', scale: 1e6, sourceDecimals: 0, additive: true, annualRollup: 'sum' },
    },
  ],
  '/data/local/gdp.json': {
    level: 'province', unit: 'Rs. Mn', metrics: ['Total'],
    valuesByLocation: { Western: { 2010: { Total: 2512908 }, 2011: { Total: 2905160 } }, Nothern: { 2011: { Total: 241199 } } },
  },
}

let catalog: DatasetManifestEntry[] = []
const byName = (re: RegExp) => catalog.filter((e) => re.test(`${e.originalName ?? ''} ${e.name}`))

beforeAll(async () => {
  axios.defaults.adapter = async (config) => {
    const url = decodeURIComponent(String(config.url))
    if (!(url in UPSTREAM)) throw Object.assign(new Error(`404 ${url}`), { response: { status: 404 } })
    return { data: structuredClone(UPSTREAM[url]), status: 200, statusText: 'OK', headers: {}, config }
  }
  catalog = await fetchDatasetCatalog({ forceRefresh: true })
})

describe('LDFLK tables', () => {
  it('merges renamed folders into one dataset spanning every year', () => {
    const occupancy = byName(/occupancy/i)
    expect(occupancy).toHaveLength(1)
    expect(occupancy[0].years).toEqual([2019, 2020])
    expect(occupancy[0].measure).toMatchObject({ kind: 'percent', additive: false })
  })

  it('paints published zeros, drops unpublished cells, and never paints totals or province subtotals', async () => {
    const [occupancy] = byName(/occupancy/i)
    const rows = await fetchDistrictData(2020, occupancy.path, occupancy.defaultMetric)
    expect(Object.fromEntries(rows.map((r) => [r.name, r.value]))).toEqual({ Colombo: 15.9, Mannar: 0 })
  })

  it('totals every published count column for the synthetic Value, resolving misspelt districts', async () => {
    const [slbfe] = byName(/slbfe/i)
    expect(slbfe.years).toEqual([2023, 2024])
    const rows2023 = await fetchDistrictData(2023, slbfe.path, slbfe.defaultMetric)
    expect(Object.fromEntries(rows2023.map((r) => [r.name, r.value]))).toEqual({ Ampara: 10409, Moneragala: 2100 })
    const rows2024 = await fetchDistrictData(2024, slbfe.path, slbfe.defaultMetric)
    expect(Object.fromEntries(rows2024.map((r) => [r.name, r.value]))).toEqual({ Ampara: 17519, Moneragala: 2929 })
  })
})

describe('national table rows become named series', () => {
  it.each([
    ['a label column names each row', ['Sex', 'Percentage'], [['Male', 51], ['Female', 49]], undefined, { Male: 51, Female: 49 }],
    ['one all-numeric row: each column is a series', ['Male', 'Female'], [[186674, 128112]], undefined, { Male: 186674, Female: 128112 }],
    ['a numbered first column is not the label', ['Ref. No.', 'Division Activities', '(Rs)'], [[1, 'Recovery by Litigation', 1590000], [2, 'Fines Imposed', 1640000]], undefined, { 'Recovery by Litigation': 1590000, 'Fines Imposed': 1640000 }],
    ['two currencies: keeps the dataset currency', ['Middle East (Rs. Million)', 'Middle East (US$ Million)'], [[1279095, 3916]], 'US$', { 'Middle East (US$ Million)': 3916 }],
    ['two currencies, none declared: keeps rupees', ['Value in Rupees(Mn)', 'Value in USD(Mn)'], [[677360.3, 2067.9]], undefined, { 'Value in Rupees(Mn)': 677360.3 }],
  ] as const)('%s', (_label, columns, rows, currency, expected) => {
    const out = seriesRowsFromTable([...columns], rows.map((r) => [...r]), currency)
    expect(Object.fromEntries(out.map((r) => [r.name, r.value]))).toEqual(expected)
  })
})

describe('nuuuwan series', () => {
  it('sums a monthly flow over complete years only and records the latest observation', async () => {
    const [arrivals] = byName(/tourist arrivals/i).filter((e) => e.measure?.kind === 'count')
    expect(arrivals.latestObservation).toBe('2025-02')
    const series = await fetchDatasetSeries(arrivals.id)
    expect(series.find((s) => s.name === 'Total Tourist Arrivals')?.values).toEqual({ 2024: 1200 })
  })

  it('splits a category that mixes units into one dataset per unit', () => {
    const tourism = byName(/tourist arrivals/i)
    expect(tourism.map((e) => e.measure?.kind).sort()).toEqual(['count', 'percent'])
  })

  it('groups a misspelt district into its district dataset instead of the national one', async () => {
    const [branches] = byName(/number of branches/i).filter((e) => e.level === 'district')
    const rows = await fetchDistrictData(2020, branches.path)
    expect(rows.map((r) => r.name).sort()).toEqual(['Batticaloa', 'Colombo'])
    const [national] = byName(/banking sector/i).filter((e) => e.level === 'national')
    const entities = (await fetchDatasetSeries(national.id)).map((s) => s.name)
    expect(entities).not.toContain('Banking Sector- Number of Branches BATTICOLOA')
  })

  it("makes a category's only series a dataset named after that series", async () => {
    const [paddy] = byName(/paddy/i)
    expect(paddy).toMatchObject({ name: 'Paddy Production', level: 'national' })
    expect((await fetchDatasetSeries(paddy.id)).map((s) => s.name)).toEqual(['Paddy Production'])
  })

  it('finds a province named mid-title and keeps "All Island" out of the province layer', async () => {
    const [roads] = byName(/road kilometerage/i).filter((e) => e.level === 'province')
    expect(roads.measure).toMatchObject({ kind: 'quantity', unit: 'km' })
    const rows = await fetchProvinceData(2021, roads.path)
    expect(Object.fromEntries(rows.map((r) => [r.name, r.value]))).toEqual({ 'Western Province': 353, 'North Western Province': 410 })
  })

  it("describes CBSL population tables in '000 even though the scale field is blank", () => {
    const [population] = byName(/mid year population/i).filter((e) => e.level === 'province')
    expect(population.measure).toMatchObject({ kind: 'count', unit: 'persons', scale: 1e3, sourceDecimals: 0 })
  })
})

describe('curated local datasets', () => {
  it('returns canonical province names for playback, so every province joins its polygon', async () => {
    const [gdp] = catalog.filter((e) => e.id === 'gdp')
    const series = await fetchDatasetSeries(gdp.id)
    expect(series.map((s) => s.name).sort()).toEqual(['Northern Province', 'Western Province'])
    expect(series.find((s) => s.name === 'Northern Province')?.values).toEqual({ 2011: 241199 })
  })

  it('keeps the curated measure from the manifest', () => {
    const [gdp] = catalog.filter((e) => e.id === 'gdp')
    expect(gdp.measure).toMatchObject({ kind: 'currency', currency: 'Rs', scale: 1e6 })
    expect(gdp.unit).toBe('Rs. Mn')
  })
})
