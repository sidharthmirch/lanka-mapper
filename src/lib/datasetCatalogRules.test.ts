import { describe, expect, it } from 'vitest'
import type { DatasetManifestEntry } from '@/types'
import { datasetRecency, datasetYearRange } from './datasetRecency'
import { datasetDomainIds, domainsForQuery } from './datasetDomains'
import { matchesFilters, NO_FILTERS, publisherOf, type DatasetFilters } from './datasetFilters'

const entry = (over: Partial<DatasetManifestEntry>): DatasetManifestEntry => ({
  id: 'x',
  name: 'Something',
  description: '',
  source: 'nuuuwan',
  unit: '',
  level: 'district',
  path: 'x',
  years: [2020, 2021, 2022, 2023, 2024, 2025],
  metrics: ['Value'],
  defaultMetric: 'Value',
  hasGeo: true,
  hasTime: true,
  ...over,
})

describe('a dataset is overdue when its latest observation is older than its usual gap plus a year', () => {
  it.each<[string, Partial<DatasetManifestEntry>, boolean]>([
    ['annual, latest 2024', { years: [2021, 2022, 2023, 2024] }, false],
    ['annual, latest 2023', { years: [2020, 2021, 2022, 2023] }, true],
    ['monthly feed ending 2026-09', { years: [2024, 2025, 2026], latestObservation: '2026-09' }, false],
    ['census pair 2012, 2024', { years: [2012, 2024] }, false],
    ['one census year', { years: [2024], tags: ['census'] }, false],
    ['one-off survey 2013', { years: [2013] }, true],
    ['projection to 2031', { years: [2029, 2030, 2031] }, false],
  ])('%s', (_, over, overdue) => {
    expect(datasetRecency(entry(over), 2026).overdue).toBe(overdue)
  })
})

describe('a dataset joins the domain its name names first', () => {
  it.each<[string, string | undefined, string]>([
    ['Electricity Sales - Revenue - Total', 'Industry and Housing', 'energy'],
    ['Provincial Council Revenue - Licence Fee - Vehicles', 'Provincial Council Revenue', 'public-finance'],
    ['Firewood and Gas for Cooking by District', 'Population', 'energy'],
    ['Water Consumption - Revenue Billed - Total', undefined, 'housing'],
    ['Household Expenditure by District', 'Economy', 'household'],
    ['Tourist Arrivals by Port', 'Tourism', 'tourism'],
    ['Merchandise Imports - Total', undefined, 'trade'],
    ['Road Accident Casualties by District', 'Transport', 'safety'],
    ['Licensed Commercial Banks - Number of Branches', undefined, 'money'],
    ['Staff of the Ministry', undefined, 'other'],
    // "Constant prices" measure output, not prices; a publisher's name is not banking.
    ['National Accounts - GDP at Constant Prices - Base Year 2010', undefined, 'economy'],
    ['Price Indexes Period Averages, Index', undefined, 'prices'],
    ['Prices and Indices-Index of Industrial Production (iip)', undefined, 'economy'],
    ['World Bank Indicators for Sri Lanka (137 Index Series)', undefined, 'other'],
  ])('%s', (name, category, domain) => {
    expect(datasetDomainIds(entry({ name, category }))[0]).toBe(domain)
  })

  it.each<[string, string]>([
    ['Drinking Water Access by District (Census 2024)', 'population'],
    ['Provincial GDP by Sector', 'population'],
    ['Water Consumption - Revenue Billed - Total', 'public-finance'],
  ])('%s does not join %s from a word about source or breakdown', (name, domain) => {
    expect(datasetDomainIds(entry({ name, category: 'Population' }))).not.toContain(domain)
  })
})

describe('publisher is who produced the numbers, not the feed', () => {
  it.each<[DatasetManifestEntry['source'], string | undefined, string, string]>([
    ['nuuuwan', 'CBSL', '', 'cbsl'],
    ['nuuuwan', 'WORLD_BANK', '', 'world-bank'],
    ['nuuuwan', 'SLTDA', '', 'sltda'],
    ['local', 'Dept. of Census & Statistics — Census 2024', '', 'dcs'],
    ['local', 'Sri Lanka Police via Dept. of Census & Statistics', '', 'police'],
    ['local', 'Central Bank of Sri Lanka — ESS 2026', '', 'cbsl'],
    // A Lanka Data Foundation table names whose report it reprints.
    ['ldflk', undefined, 'Tourist Arrivals by Country', 'sltda'],
    ['ldflk', undefined, 'Occupancy Rate by District', 'sltda'],
    ['ldflk', undefined, 'SLBFE Registration by District', 'slbfe'],
    ['ldflk', undefined, 'Refugees by Nationality', 'immigration'],
    ['ldflk', undefined, 'Number of Raids Conducted', 'ldflk'],
  ])('%s / %s / %s', (source, secondarySource, name, id) => {
    expect(publisherOf({ source, secondarySource, name }).id).toBe(id)
  })

  it('names publishers as the source line does', () => {
    expect(publisherOf({ source: 'nuuuwan', secondarySource: 'CBSL' }).label).toBe('Central Bank of Sri Lanka')
    expect(publisherOf({ source: 'local', secondarySource: 'Dept. of Census & Statistics' }).label).toBe('Dept. of Census & Statistics')
    expect(publisherOf({ source: 'ldflk', name: 'Staff of Nowhere' }).label).toBe('Lanka Data Foundation')
  })
})

describe('a query names a topic by its rule or by a word of its label', () => {
  it.each<[string, string[]]>([
    ['inflation', ['prices']],
    ['exports', ['trade']],
    ['electricity', ['energy']],
    ['jobs', ['labour']],
    ['district', []],
    ['the', []],
    ['an', []],
  ])('%s', (query, ids) => {
    expect(domainsForQuery(query).map((d) => d.id)).toEqual(ids)
  })
})

describe('a year range says when it runs past the current year', () => {
  it.each<[number[], string]>([
    [[2009, 2010, 2014], '2009–2014'],
    [[2012], '2012'],
    [[1963, 2000, 2031], '1963–2031, projections after 2026'],
    [[2026], '2026'],
  ])('%j', (years, label) => {
    expect(datasetYearRange({ years }, 2026)).toBe(label)
  })
})

describe('filters keep a dataset only when every active filter matches', () => {
  const cbslPower = entry({ name: 'Electricity Sales - Units', secondarySource: 'CBSL', level: 'province', years: [2019, 2020, 2021] })
  it.each<[string, Partial<DatasetFilters>, boolean]>([
    ['no filters', {}, true],
    ['recent from 2025 drops data ending 2021', { recentFrom: 2025 }, false],
    ['recent from 2021 keeps it', { recentFrom: 2021 }, true],
    ['publisher matches', { publishers: ['cbsl'] }, true],
    ['publisher differs', { publishers: ['dcs'] }, false],
    ['either of two domains', { domains: ['housing', 'energy'] }, true],
    ['level differs', { levels: ['district'] }, false],
    ['district or province', { levels: ['district', 'province'] }, true],
  ])('%s', (_, filters, kept) => {
    expect(matchesFilters(cbslPower, { ...NO_FILTERS, ...filters })).toBe(kept)
  })
})
