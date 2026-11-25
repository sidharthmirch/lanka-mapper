import { describe, expect, it } from 'vitest'
import type { DatasetManifestEntry } from '@/types'
import {
  applyCatalogQuality,
  valueQuality,
  withholdRows,
  withholdSeries,
  type QualityEntry,
} from './qualityRegister'

const entry = (e: Partial<QualityEntry> & Pick<QualityEntry, 'datasetId' | 'action'>): QualityEntry => ({
  kind: 'spike', evidence: '46,622 GWh in 2001 vs about 460 in neighbouring years', reviewedAt: '2026-11-25', ...e,
})

const REGISTER: QualityEntry[] = [
  entry({ datasetId: 'elec', region: 'Southern Province', year: 2001, action: 'withhold' }),
  entry({ datasetId: 'fees', region: 'Western Province', year: 2011, action: 'flag', evidence: 'Rs 7,359 Mn in 2011 vs about Rs 89 Mn' }),
  entry({ datasetId: 'roads', year: 2006, untilYear: 2021, action: 'withhold', kind: 'placeholder-zero', evidence: '0 km everywhere from 2006' }),
  entry({ datasetId: 'dead', action: 'purge', kind: 'dead-series', evidence: 'every value is 0' }),
  entry({ datasetId: 'gdp', metric: 'Industry', action: 'purge', kind: 'dead-series', evidence: 'every value is 0' }),
]

describe('withhold → no data', () => {
  // One rule: a withheld region-year leaves the series and the year's rows, and
  // says why; other region-years and other datasets are untouched.
  it.each<[string, string, string, number, 'flag' | 'withhold' | null]>([
    ['the withheld value', 'elec', 'Southern', 2001, 'withhold'],
    ['the same region another year', 'elec', 'Southern Province', 2002, null],
    ['a range withheld for every region', 'roads', 'Uva Province', 2015, 'withhold'],
    ['before the range', 'roads', 'Uva Province', 2005, null],
    ['a flagged value stays', 'fees', 'Western Province', 2011, 'flag'],
  ])('%s', (_label, datasetId, region, year, action) => {
    expect(valueQuality(datasetId, 'Value', region, year, REGISTER)?.action ?? null).toBe(action)
    const series = withholdSeries(datasetId, 'Value', [{ name: region, values: { [year]: 1, 1990: 2 } }], REGISTER)
    expect(year in (series[0]?.values ?? {})).toBe(action !== 'withhold')
    const rows = withholdRows(datasetId, 'Value', year, [{ province: region }], (r) => r.province, REGISTER)
    expect(rows.length).toBe(action === 'withhold' ? 0 : 1)
  })

  it('names the reason in plain words', () => {
    expect(valueQuality('elec', null, 'Southern Province', 2001, REGISTER)?.text)
      .toBe('Withheld: upstream value looks wrong (46,622 GWh in 2001 vs about 460 in neighbouring years)')
  })
})

describe('purge removes from the catalog', () => {
  // One rule: purged datasets leave the catalog and are reported; a purged
  // metric leaves its dataset; a year withheld everywhere leaves the time axis.
  const manifest = [
    { id: 'dead', name: 'Class E roads', metrics: ['Value'], defaultMetric: 'Value', years: [2005, 2006] },
    { id: 'gdp', name: 'GDP', metrics: ['Industry', 'Services'], defaultMetric: 'Industry', years: [2006, 2007] },
    { id: 'roads', name: 'Class E roads by province', metrics: ['Value'], defaultMetric: 'Value', years: [2004, 2005, 2006, 2007] },
    { id: 'clean', name: 'Clean', metrics: ['Value'], defaultMetric: 'Value', years: [2001] },
  ] as unknown as DatasetManifestEntry[]
  const { manifest: out, purged } = applyCatalogQuality(manifest, REGISTER)
  const byId = new Map(out.map((m) => [m.id, m]))

  it.each<[string, () => unknown, unknown]>([
    ['a purged dataset is gone', () => byId.has('dead'), false],
    ['and reported', () => purged.map((p) => `${p.datasetId}:${p.metric ?? ''}`), ['dead:', 'gdp:Industry']],
    ['a purged metric is gone', () => byId.get('gdp')?.metrics, ['Services']],
    ['its default moves to a kept metric', () => byId.get('gdp')?.defaultMetric, 'Services'],
    ['withheld years leave the axis', () => byId.get('roads')?.years, [2004, 2005]],
    ['the finding is listed for the Sources tab', () => byId.get('roads')?.presentationChanges?.map((c) => [c.field, c.to]), [['value', 'Treated as no data']]],
    ['a clean dataset is unchanged', () => byId.get('clean'), manifest[3]],
  ])('%s', (_label, read, expected) => {
    expect(read()).toEqual(expected)
  })
})
