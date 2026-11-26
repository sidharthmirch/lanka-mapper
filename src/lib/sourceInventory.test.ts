import { describe, expect, it } from 'vitest'
import {
  countNotPulledByReason,
  fetchSourceDetail,
  filterEntries,
  parseSourceView,
  findPulledEntry,
  getSourceDetail,
  groupNotPulledByReason,
  isInventoryReason,
  sourceIdForDataset,
  withheldForDataset,
  type NotPulledEntry,
  type SourceDetail,
  type SourceInventorySummary,
  type SourceView,
} from './sourceInventory'
import { buildUrlSearch, readUrlState } from '@/hooks/useUrlSync'

const SUMMARY: SourceInventorySummary = {
  version: 1,
  generatedFrom: {},
  localDatasetSources: { 'poverty-by-district': 'cbsl-ess', 'crime-by-district': 'data-gov-lk' },
  sources: [
    { id: 'cbsl-ess', detail: 'data/source-inventory/cbsl-ess.json' },
    { id: 'data-gov-lk', detail: 'data/source-inventory/data-gov-lk.json' },
  ] as SourceInventorySummary['sources'],
}

const np = (id: string, title: string, reason: NotPulledEntry['reason']): NotPulledEntry => ({ id, title, reason, explanation: 'x', upstream: { id } })

const DETAIL: SourceDetail = {
  sourceId: 'cbsl-ess',
  pulled: [
    { id: 'table-3.21', title: 'Table 3.21', upstream: { id: 'ess_2026_table3.21_e.xlsx' }, appearsIn: ['denominator'] },
    { id: 'poverty-by-district', title: 'Poverty', datasetId: 'poverty-by-district', upstream: { id: 'ess_2025_table2.13_e.xlsx' }, appearsIn: ['map', 'plots', 'table'] },
  ],
  withheld: [
    { id: 'q1', title: 'Poverty', datasetId: 'poverty-by-district', action: 'withhold', kind: 'spike', reason: 'failed-quality-audit', explanation: 'x' },
    { id: 'q2', title: 'Other', datasetId: 'other', action: 'note', kind: 'level-shift', reason: 'quality-note', explanation: 'x' },
  ],
  notPulled: [
    np('t-3.22', 'Table 3.22 Population Density', 'not-yet-reviewed'),
    np('pdf', 'ESS editions 2009-2020', 'unparseable-format'),
    np('t-1.1', 'Table 1.1 GDP', 'not-yet-reviewed'),
    np('dup', 'Mid-year PDF', 'duplicate-of'),
  ],
}

describe('dataset → inventory source', () => {
  // One rule: LDFLK and nuuuwan ids name their source; curated ids are looked up; unknown ids have none.
  it.each<[string, string | null]>([
    ['ldflk-datasets-accommodations-by-district', 'ldflk'],
    ['nuuuwan-group-cbsl-transport-motor-vehicles-national', 'nuuuwan'],
    ['poverty-by-district', 'cbsl-ess'],
    ['crime-by-district', 'data-gov-lk'],
    ['not-a-dataset', null],
  ])('%s', (datasetId, expected) => {
    expect(sourceIdForDataset(datasetId, SUMMARY)).toBe(expected)
  })
})

describe('not pulled, grouped by reason', () => {
  // One rule: groups follow the vocabulary order (decided reasons first, not-yet-reviewed last),
  // entries within a group sort by title, and the counts agree with the groups.
  it('orders groups and entries', () => {
    const groups = groupNotPulledByReason(DETAIL)
    expect(groups.map((g) => [g.reason, g.entries.map((e) => e.id)])).toEqual([
      ['unparseable-format', ['pdf']],
      ['duplicate-of', ['dup']],
      ['not-yet-reviewed', ['t-1.1', 't-3.22']],
    ])
    expect(countNotPulledByReason(DETAIL.notPulled)).toEqual({ 'unparseable-format': 1, 'duplicate-of': 1, 'not-yet-reviewed': 2 })
    expect(groups.every((g) => g.label && g.definition)).toBe(true)
  })
})

describe('lookups in a source detail', () => {
  it.each<[string, string | undefined, string[]]>([
    ['a pulled dataset with a withheld value', 'poverty-by-district', ['q1']],
    ['a dataset this source did not pull', 'other', ['q2']],
    ['an unknown dataset', undefined, []],
  ])('%s', (_label, datasetId, withheldIds) => {
    const id = datasetId ?? 'nope'
    expect(findPulledEntry(DETAIL, id)?.id).toBe(id === 'poverty-by-district' ? 'poverty-by-district' : undefined)
    expect(withheldForDataset(DETAIL, id).map((w) => w.id)).toEqual(withheldIds)
  })
})

describe('reason vocabulary', () => {
  it.each<[unknown, boolean]>([
    ['not-yet-reviewed', true],
    ['national-only', true],
    ['because', false],
    ['toString', false],
    [undefined, false],
  ])('%s', (value, expected) => {
    expect(isInventoryReason(value)).toBe(expected)
  })
})

describe('loading a detail file', () => {
  // One rule: a detail is fetched once from <basePath>/<detail> and then served from the cache.
  it('fetches once and caches', async () => {
    const urls: string[] = []
    const fetchImpl = (async (url: string) => {
      urls.push(url)
      return { ok: true, status: 200, json: async () => DETAIL } as Response
    }) as unknown as typeof fetch
    expect(getSourceDetail('cbsl-ess')).toBeUndefined()
    await fetchSourceDetail('cbsl-ess', { basePath: '/base', fetchImpl, summary: SUMMARY })
    await fetchSourceDetail('cbsl-ess', { basePath: '/base', fetchImpl, summary: SUMMARY })
    expect(urls).toEqual(['/base/data/source-inventory/cbsl-ess.json'])
    expect(getSourceDetail('cbsl-ess')?.pulled.length).toBe(2)
    await expect(fetchSourceDetail('unknown', { fetchImpl, summary: SUMMARY })).rejects.toThrow(/unknown source/)
  })
})

describe('filtering entries', () => {
  // One rule: every word must match somewhere in title, explanation, upstream id, hints or series.
  const rows = [
    { ...np('a', 'Table 3.24 Crude Birth Rates by District', 'not-yet-reviewed'), hints: ['title names districts or provinces'] },
    { ...np('b', 'Table 1.1 GDP', 'not-yet-reviewed'), explanation: 'Listed on the chapter page.' },
    { ...np('c', 'Tourist arrivals', 'no-usable-values'), upstream: { id: 'all.json cbsl / Tourism', series: ['Total Tourist Arrivals'] } },
  ]
  it.each<[string, string[]]>([
    ['', ['a', 'b', 'c']],
    ['district', ['a']],
    ['BIRTH district', ['a']],
    ['chapter page', ['b']],
    ['cbsl tourism', ['c']],
    ['district gdp', []],
  ])('%j', (query, ids) => {
    expect(filterEntries(rows, query).map((e) => e.id)).toEqual(ids)
  })
})

describe('source view from the URL', () => {
  // One rule: a known source opens (with a known section); anything else is dropped.
  it.each<[string | null, string | null, SourceView | null]>([
    ['cbsl-ess', null, { id: 'cbsl-ess' }],
    ['cbsl-ess', 'not-pulled', { id: 'cbsl-ess', section: 'not-pulled' }],
    [' data-gov-lk ', 'withheld', { id: 'data-gov-lk', section: 'withheld' }],
    ['cbsl-ess', 'bogus', { id: 'cbsl-ess' }],
    ['nope', 'pulled', null],
    [null, 'pulled', null],
  ])('%j %j', (source, section, expected) => {
    expect(parseSourceView(source, section, SUMMARY)).toEqual(expected)
  })

  it.each<[string, string | null]>([
    ['?tab=sources&source=nuuuwan&section=pulled', 'nuuuwan#pulled'],
    ['?tab=sources&source=ldflk', 'ldflk#'],
    ['?tab=map&source=ldflk', null],
  ])('round-trips %s', (search, expected) => {
    const url = readUrlState(search)
    const key = url.source ? `${url.source.id}#${url.source.section ?? ''}` : null
    expect(key).toBe(expected)
    const written = buildUrlSearch({ dataset: null, metric: null, defaultMetric: null, year: 2020, region: null, tab: url.tab ?? 'map', norm: 'auto', source: url.source })
    expect(written).toBe(expected ? search : '')
  })
})
