import { describe, expect, it } from 'vitest'
import type { DatasetManifestEntry, MeasureSpec } from '@/types'
import { createComparisonStore, MAX_COMPARISON_SLOTS } from '@/store/comparison'
import {
  aggregateToProvince,
  buildComparisonTable,
  checkCompatibility,
  pairwiseAssociation,
  resolveYear,
  type ComparisonSeries,
} from './comparison'
import { DISTRICTS } from './regions'

const PERCENT: MeasureSpec = { kind: 'percent', unit: '%', scale: 1, additive: false }
const PERSONS: MeasureSpec = { kind: 'count', unit: 'persons', scale: 1, additive: true }

function entry(id: string, overrides: Partial<DatasetManifestEntry> = {}): DatasetManifestEntry {
  return {
    id, name: id, description: '', source: 'local', unit: 'persons', measure: PERSONS,
    level: 'district', path: `local:${id}`, years: [2019, 2020, 2021], metrics: ['Value'], defaultMetric: 'Value',
    hasGeo: true, hasTime: true, ...overrides,
  }
}

describe('checkCompatibility', () => {
  const districtCount = entry('district-count')
  const districtRate = entry('district-rate', { measure: PERCENT, unit: '%' })
  const provinceCount = entry('province-count', { level: 'province' })
  const national = entry('national', { level: 'national', hasGeo: false })
  const laterYears = entry('later', { years: [2023, 2024] })

  it.each<[string, DatasetManifestEntry[], boolean, string | null, number[], string[]]>([
    ['same level, shared years', [districtCount, districtRate], true, 'district', [2019, 2020, 2021], []],
    ['additive districts sum up to provinces', [districtCount, provinceCount], true, 'province', [2019, 2020, 2021], ['level-aggregated']],
    ['non-additive districts cannot meet provinces', [districtRate, provinceCount], false, null, [2019, 2020, 2021], ['level-mismatch']],
    ['national data cannot be mapped', [districtCount, national], false, 'district', [2019, 2020, 2021], ['not-geographic']],
    ['no shared year falls back, flagged not fatal', [districtCount, laterYears], true, 'district', [], ['no-common-years']],
    ['nothing to compare', [], false, null, [], ['empty']],
  ])('%s', (_label, entries, ok, level, years, codes) => {
    const result = checkCompatibility(entries)
    expect(result.ok).toBe(ok)
    expect(result.commonLevel).toBe(level)
    expect(result.commonYears).toEqual(years)
    expect(result.issues.map((i) => i.code)).toEqual(codes)
  })
})

describe('resolveYear snaps to the nearest available year', () => {
  it.each<[number | 'linked' | undefined, number | null, number[], number | null]>([
    [2020, 2024, [2018, 2020, 2022], 2020], // fixed year wins over linked
    ['linked', 2021, [2018, 2020, 2022], 2020], // tie → earlier
    [undefined, 2023, [2018, 2020, 2022], 2022], // unset follows linked
    ['linked', 1990, [2022, 2018, 2020], 2018], // unsorted input, before range
    ['linked', null, [2018, 2022], 2022], // no target → latest
    [2020, 2020, [], null],
  ])('slot %j, linked %j, available %j → %j', (slotYear, linked, years, expected) => {
    expect(resolveYear(slotYear, linked, years)).toBe(expected)
  })
})

describe('buildComparisonTable', () => {
  const series = (id: string, measure: MeasureSpec, valuesByRegion: Record<string, number | null>): ComparisonSeries => ({
    slot: { id, datasetId: id }, entry: entry(id, { measure }), measure, level: 'district', valuesByRegion, year: 2020,
  })
  const everyDistrict = (v: number) => Object.fromEntries(DISTRICTS.filter((d) => d !== 'Nuwara Eliya').map((d) => [d, v]))

  it('joins on canonical names, leaves gaps null, ranks with ties, and totals only complete additive columns', () => {
    const counts = series('counts', PERSONS, { ...everyDistrict(1), Colombo: 50, Gampaha: 50, 'Nuwara - Eliya': 30, 'Sri Lanka': 999 })
    const rates = series('rates', PERCENT, { Colombo: 12.5, Kandy: 40, Jaffna: null })
    const table = buildComparisonTable([counts, rates])

    expect(table.regions).toHaveLength(25)
    const row = (region: string) => table.rows.find((r) => r.region === region)!
    expect(row('Colombo')).toEqual({ region: 'Colombo', values: [50, 12.5], ranks: [1, 2] })
    expect(row('Gampaha')).toEqual({ region: 'Gampaha', values: [50, null], ranks: [1, null] })
    expect(row('Nuwara Eliya').values[0]).toBe(30) // misspelt upstream label resolves
    expect(row('Nuwara Eliya').ranks[0]).toBe(3) // competition rank after the tie at 1
    expect(row('Jaffna').values[1]).toBeNull()
    expect(table.totals).toEqual([50 + 50 + 30 + 22, null]) // 'Sri Lanka' is not a district; rates never summed
    expect(buildComparisonTable([series('gappy', PERSONS, { Colombo: 1 })]).totals).toEqual([null])
    expect(buildComparisonTable([series('complete-rates', PERCENT, Object.fromEntries(DISTRICTS.map((d) => [d, 10])))]).totals).toEqual([null])
  })
})

describe('aggregateToProvince', () => {
  it.each<[string, MeasureSpec, boolean]>([
    ['sums an additive count', PERSONS, true],
    ['refuses to sum a percentage', PERCENT, false],
  ])('%s', (_label, measure, ok) => {
    const values = { ...Object.fromEntries(DISTRICTS.map((d) => [d, 1])), Mannar: null }
    const result = aggregateToProvince(values, measure)
    expect(result.ok).toBe(ok)
    if (result.ok) {
      expect(result.valuesByProvince['Western Province']).toBe(3)
      expect(result.valuesByProvince['Uva Province']).toBe(2)
      expect(result.valuesByProvince['Northern Province']).toBeNull()
      expect(result.incomplete).toEqual(['Northern Province'])
    } else {
      expect(result.valuesByProvince).toBeNull()
      expect(result.reason).toMatch(/not additive/)
    }
  })
})

describe('pairwiseAssociation', () => {
  const regions = ['A', 'B', 'C', 'D', 'E', 'F']
  const of = (values: number[]) => Object.fromEntries(regions.map((r, i) => [r, values[i]]))
  it.each<[string, Record<string, number | null>, Record<string, number | null>, { n: number; pearson: number | null; spearman: number | null } | null]>([
    ['linear', of([1, 2, 3, 4, 5, 6]), of([2, 4, 6, 8, 10, 12]), { n: 6, pearson: 1, spearman: 1 }],
    ['monotonic but not linear', of([1, 2, 3, 4, 5, 6]), of([1, 4, 9, 16, 25, 1000]), { n: 6, pearson: 0.67, spearman: 1 }],
    ['constant series', of([1, 2, 3, 4, 5, 6]), of([7, 7, 7, 7, 7, 7]), { n: 6, pearson: null, spearman: null }],
    ['fewer than five pairs', of([1, 2, 3, 4, 5, 6]), { A: 1, B: 2, C: 3, D: 4, E: null }, null],
  ])('%s', (_label, a, b, expected) => {
    const result = pairwiseAssociation(a, b)
    if (expected === null) return expect(result).toBeNull()
    expect(result?.n).toBe(expected.n)
    for (const key of ['pearson', 'spearman'] as const) {
      if (expected[key] === null) expect(result?.[key]).toBeNull()
      else expect(result?.[key]).toBeCloseTo(expected[key]!, 2)
    }
  })
})

describe('comparison store', () => {
  it('caps slots, keeps ids unique, and reorders, updates and clears', () => {
    const store = createComparisonStore()
    const { addSlot } = store.getState()
    const ids = Array.from({ length: MAX_COMPARISON_SLOTS }, (_, i) => addSlot({ datasetId: `d${i}` }))
    expect(new Set(ids).size).toBe(MAX_COMPARISON_SLOTS)
    expect(addSlot({ datasetId: 'one-too-many' })).toBeNull()
    expect(store.getState().slots).toHaveLength(MAX_COMPARISON_SLOTS)

    store.getState().reorderSlots(0, 3)
    expect(store.getState().slots.map((s) => s.datasetId)).toEqual(['d1', 'd2', 'd3', 'd0'])
    store.getState().updateSlot(ids[0]!, { year: 2020 })
    expect(store.getState().slots[3]).toMatchObject({ id: ids[0], year: 2020 })
    store.getState().removeSlot(ids[1]!)
    expect(store.getState().addSlot({ datasetId: 'refill' })).not.toBeNull()

    store.getState().setLayout('overlay')
    store.getState().clear()
    expect(store.getState()).toMatchObject({ slots: [], layout: 'side-by-side', linkedYear: null, syncViewport: true })
  })
})
