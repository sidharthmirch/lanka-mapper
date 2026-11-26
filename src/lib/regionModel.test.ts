import { describe, expect, it } from 'vitest'
import { buildRegionModel } from './regionModel'

const districts = [
  { name: 'Gampaha', district: 'Gampaha', value: 2294640 },
  { name: 'Colombo', district: 'Colombo', value: 2309810 },
  { name: 'Kandy', district: 'Kandy', value: 1369900 },
  { name: 'Matale', district: 'Matale', value: 1369900 },
]

describe('buildRegionModel', () => {
  it('ranks highest first, shares ties, and finds each region’s previous observation', () => {
    const model = buildRegionModel({
      data: districts,
      level: 'district',
      year: 2012,
      additive: true,
      seriesData: { Colombo: { 1981: 1699200, 2001: 2251300, 2012: 2309810 }, Gampaha: { 2012: 2294640 } },
    })!

    expect(model.rows.map((r) => [r.name, r.rank])).toEqual([
      ['Colombo', 1],
      ['Gampaha', 2],
      ['Kandy', 3],
      ['Matale', 3],
    ])
    expect(model.byName.get('colombo')?.previous).toEqual({ year: 2001, value: 2251300 })
    expect(model.byName.get('gampaha')?.previous).toBeNull()
    expect(model.total).toBe(7344250)
    expect(model.byName.get('colombo')?.share).toBeCloseTo(0.3145, 4)
    expect(model.provinceMeans.get('Central Province')).toBe(1369900)
  })

  it('gives no total or share for a non-additive measure', () => {
    const model = buildRegionModel({ data: districts, level: 'district', year: 2012, additive: false })!

    expect(model.total).toBeNull()
    expect(model.rows.every((r) => r.share === null)).toBe(true)
  })

  it('collapses a province dataset painted onto districts back to one row per province', () => {
    const data = ['Colombo', 'Gampaha', 'Kalutara'].map((d) => ({ name: d, district: d, value: 5, originalName: 'Western Province' }))
      .concat([{ name: 'Kandy', district: 'Kandy', value: 9, originalName: 'Central Province' }])
    const model = buildRegionModel({ data, level: 'province', year: 2011, additive: true })!

    expect(model.rows.map((r) => r.name)).toEqual(['Central Province', 'Western Province'])
    expect(model.expectedCount).toBe(9)
  })
})

describe('change is measured from a chosen base year where the data allows it', () => {
  const rows = [{ name: 'Colombo', district: 'Colombo', value: 2375 }, { name: 'Kandy', district: 'Kandy', value: 1461 }]
  const seriesData = { Colombo: { 1871: 98, 2012: 2324, 2024: 2375 }, Kandy: { 2012: 1375, 2024: 1461 } }
  it.each<[string, number | null, Record<string, { year: number; value: number } | null>]>([
    ['no base: each region\'s previous observation', null, { Colombo: { year: 2012, value: 2324 }, Kandy: { year: 2012, value: 1375 } }],
    ['a base year: every region from that year, none for a region without it', 1871, { Colombo: { year: 1871, value: 98 }, Kandy: null }],
    ['a base no region has: falls back to the previous observation', 1901, { Colombo: { year: 2012, value: 2324 }, Kandy: { year: 2012, value: 1375 } }],
    ['a base not before the year: falls back', 2024, { Colombo: { year: 2012, value: 2324 }, Kandy: { year: 2012, value: 1375 } }],
  ])('%s', (_label, baseYear, expected) => {
    const model = buildRegionModel({ data: rows, level: 'district', year: 2024, additive: true, seriesData, baseYear })!
    expect(Object.fromEntries(model.rows.map((r) => [r.name, r.previous]))).toEqual(expected)
  })
})
