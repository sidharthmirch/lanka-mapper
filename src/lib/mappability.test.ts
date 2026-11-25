import { describe, expect, it } from 'vitest'
import type { DatasetManifestEntry, MeasureSpec } from '@/types'
import { assessDataset, rankByMappability, subSeriesCount, type SuitabilityView } from './mappability'
import { decisionKey, decisionSignature, type MapDecision, type MapDecisions } from './normalize'

const PERCENT: MeasureSpec = { kind: 'percent', unit: '%', scale: 1, additive: false }
const PERSONS: MeasureSpec = { kind: 'count', unit: 'persons', scale: 1, additive: true }
const DISTINCT: MeasureSpec = { kind: 'count', unit: '', scale: 1, additive: false }
const WIDGETS: MeasureSpec = { kind: 'count', unit: 'widgets', scale: 1, additive: true }
const YEARS = (n: number) => Array.from({ length: n }, (_, i) => 2021 - n + 1 + i)

function entry(overrides: Partial<DatasetManifestEntry> = {}): DatasetManifestEntry {
  return {
    id: 'x', name: 'X', description: '', source: 'local', unit: '%', measure: PERCENT,
    level: 'district', path: 'local:x', years: YEARS(10), metrics: ['Value'], defaultMetric: 'Value',
    hasGeo: true, hasTime: true, latestObservation: '2021', fetchedAt: '2022-01-01T00:00:00Z',
    ...overrides,
  }
}

describe('national or non-geographic entries are never mappable', () => {
  it.each<[string, Partial<DatasetManifestEntry>, SuitabilityView]>([
    ['national series', { level: 'national', hasGeo: false }, 'plot'],
    ['national single year', { level: 'national', hasGeo: false, hasTime: false, years: [2020] }, 'table'],
    ['district table without geography', { hasGeo: false, hasTime: false, years: [2020] }, 'table'],
  ])('%s → mappability 0, %s', (_label, overrides, view) => {
    const s = assessDataset(entry(overrides))
    expect(s.mappability).toBe(0)
    expect(s.recommendedView).toBe(view)
  })
})

describe('each rule moves the right score in the right direction', () => {
  type Axis = 'mappability' | 'tabularity' | 'plotability'
  const subSeries = Array.from({ length: 30 }, (_, i) => `Series ${i}`)
  it.each<[string, Axis, Partial<DatasetManifestEntry>, Partial<DatasetManifestEntry>]>([
    ['districts outrank provinces', 'mappability', {}, { level: 'province' }],
    ['a mapped rate outranks symbols', 'mappability', {}, { measure: DISTINCT, unit: '' }],
    ['long series add map-playback value', 'mappability', {}, { years: [2021] }],
    ['many metrics dilute a single map', 'mappability', {}, { metrics: Array.from({ length: 12 }, (_, i) => `M${i}`) }],
    ['stale data is penalised', 'mappability', {}, { latestObservation: '2009' }],
    ['many metrics raise tabularity', 'tabularity', { metrics: ['A', 'B', 'C', 'D', 'E', 'F'] }, {}],
    ['many sub-series raise tabularity', 'tabularity', { searchHints: subSeries }, {}],
    ['a single year raises tabularity', 'tabularity', { years: [2021] }, {}],
    ['long series raise plotability', 'plotability', { years: YEARS(20) }, { years: YEARS(4) }],
  ])('%s', (_rule, axis, higher, lower) => {
    expect(assessDataset(entry(higher))[axis]).toBeGreaterThan(assessDataset(entry(lower))[axis])
  })

  it('counts only real sub-series in searchHints, not regions, totals or the dataset name', () => {
    const hints = ['Colombo', 'Nuwara - Eliya', 'Western Province', 'Total', 'X', 'Raw X', 'Female', 'Male']
    expect(subSeriesCount(entry({ originalName: 'Raw X', searchHints: hints }))).toBe(2)
  })

  it('keeps the staleness penalty mild (at most 10 points)', () => {
    const fresh = assessDataset(entry()).mappability
    const ancient = assessDataset(entry({ latestObservation: '1980' })).mappability
    expect(fresh - ancient).toBeGreaterThan(0)
    expect(fresh - ancient).toBeLessThanOrEqual(10)
  })
})

describe('map.measure follows the resolved map decision', () => {
  const decide = (e: DatasetManifestEntry, d: Omit<MapDecision, 'signature'>, signature = decisionSignature(e)): MapDecisions => ({
    [decisionKey(e.id, 'Value')]: { ...d, signature },
  })
  const persons = entry({ measure: PERSONS, unit: 'persons' })
  const widgets = entry({ measure: WIDGETS, unit: 'widgets' })
  it.each<[string, DatasetManifestEntry, MapDecisions | undefined, number]>([
    ['a published rate (rule table)', entry(), undefined, 1],
    ['a total the rule table normalises', persons, undefined, 1],
    ['a distinct count (rule table: symbols)', entry({ measure: DISTINCT, unit: '' }), undefined, 0.2],
    ['a total with no known denominator (rule table: symbols)', widgets, undefined, 0.2],
    ['a reviewed rate for a total the rules show as symbols', widgets, decide(widgets, { display: 'normalized-choropleth', normalization: 'per-1000', reason: 'r' }), 1],
    ['a reviewed symbols call for a total the rules normalise', persons, decide(persons, { display: 'symbols', reason: 'r' }), 0.2],
    ['a stale decision is ignored', persons, decide(persons, { display: 'symbols', reason: 'r' }, 'stale'), 1],
  ])('%s → %s', (_label, e, decisions, score) => {
    const factor = assessDataset(e, { decisions: decisions ?? {} }).factors.find((f) => f.id === 'map.measure')
    expect(factor?.score).toBe(score)
  })
})

describe('recommended view', () => {
  const manyMetrics = Array.from({ length: 24 }, (_, i) => `Metric ${i}`)
  it.each<[string, Partial<DatasetManifestEntry>, SuitabilityView]>([
    ['district rate over time', {}, 'map'],
    ['single-year district total with many metrics', { years: [2013], hasTime: false, metrics: manyMetrics, measure: WIDGETS, unit: 'widgets', latestObservation: '2013' }, 'table'],
    ['long national series', { level: 'national', hasGeo: false, years: YEARS(20) }, 'plot'],
  ])('%s → %s', (_label, overrides, view) => {
    expect(assessDataset(entry(overrides)).recommendedView).toBe(view)
  })

  it('explains every score through its factors', () => {
    const s = assessDataset(entry())
    const points = (axis: string) => s.factors.filter((f) => f.id.startsWith(`${axis}.`)).reduce((sum, f) => sum + f.weight * f.score, 0)
    expect(Math.round(points('map'))).toBe(s.mappability)
    expect(Math.round(points('table'))).toBe(s.tabularity)
    expect(Math.round(points('plot'))).toBe(s.plotability)
  })
})

describe('rankByMappability', () => {
  it('orders by mappability, deterministically breaking ties by id', () => {
    const ranked = rankByMappability([
      entry({ id: 'national', level: 'national', hasGeo: false }),
      entry({ id: 'b-province', level: 'province' }),
      entry({ id: 'z-district' }),
      entry({ id: 'a-district' }),
    ])
    expect(ranked.map((r) => r.entry.id)).toEqual(['a-district', 'z-district', 'b-province', 'national'])
  })
})
