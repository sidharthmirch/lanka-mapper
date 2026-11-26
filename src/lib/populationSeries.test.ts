import { describe, expect, it } from 'vitest'
import { adjustRun, buildPopulationSeries, shareInterpolate, type PopulationInputs } from './populationSeries'

describe('adjustRun', () => {
  // One rule: estimates meet the next census, scaled linearly from 1 at their own census; census years are not returned.
  it.each<[string, Parameters<typeof adjustRun>, Record<number, { value: number; basis: string }>]>([
    ['no later census: as published', [{ census: 2024, source: 's', values: { 2025: 1000 } }, null], { 2025: { value: 1000, basis: 'estimate' } }],
    [
      'closes on its own estimate for the census year',
      [{ census: 2012, source: 's', values: { 2018: 1000, 2024: 1100 } }, { year: 2024, value: 990 }],
      { 2018: { value: 950, basis: 'estimate-adjusted' } }, // factor 1 + (0.9 - 1) * 6/12
    ],
    [
      'extrapolates one step when the run stops early',
      [{ census: 2001, source: 's', values: { 2010: 1000, 2011: 1100 } }, { year: 2012, value: 1210 }],
      { 2010: { value: 1000, basis: 'estimate-adjusted' }, 2011: { value: 1100, basis: 'estimate-adjusted' } }, // 1100²/1000 = 1210: factor 1
    ],
  ])('%s', (_label, args, expected) => {
    const got = adjustRun(...args)
    expect(Object.fromEntries(Object.entries(got).map(([y, p]) => [y, { value: p.value, basis: p.basis }]))).toEqual(expected)
  })
})

describe('shareInterpolate', () => {
  const parent = { 2000: 1000, 2010: 2000 }
  // One rule: unknown members split what known members leave of the control total, by interpolated share.
  it.each<[string, number, Parameters<typeof shareInterpolate>[2], Record<string, number>]>([
    ['shares interpolated, sum is the control', 1600, [{ id: 'a', anchors: { 2000: 500, 2010: 500 } }, { id: 'b', anchors: { 2000: 500, 2010: 1500 } }], { a: 600, b: 1000 }],
    ['a known member is kept, the rest is split', 1600, [{ id: 'a', anchors: { 2000: 500, 2010: 500 }, known: 700 }, { id: 'b', anchors: { 2000: 500, 2010: 1500 } }], { b: 900 }],
  ])('%s', (_label, control, members, expected) => {
    const got = shareInterpolate(2005, control, members, (y) => parent[y as 2000 | 2010])
    expect(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.value]))).toEqual(expected)
    const known = members.reduce((s, m) => s + (m.known ?? 0), 0)
    expect(Object.values(got).reduce((s, v) => s + v.value, known)).toBe(control)
  })

  it('refuses a member with no census on one side', () => {
    expect(() => shareInterpolate(2015, 100, [{ id: 'a', anchors: { 2000: 1, 2010: 1 } }], () => 1)).toThrow(/no census on both sides/)
  })
})

describe('buildPopulationSeries', () => {
  // Two provinces: P = a + b, Q = c + (d1, d2), where d1 and d2 were one unit before 2010.
  const input: PopulationInputs = {
    from: 1990,
    to: 2010,
    districts: ['a', 'b', 'c', 'd1', 'd2'],
    provinces: ['P', 'Q'],
    districtToProvince: { a: 'P', b: 'P', c: 'Q', d1: 'Q', d2: 'Q' },
    census: {
      district: { a: { 1990: 100, 2010: 150 }, b: { 1990: 200, 2000: 240, 2010: 250 }, c: { 1990: 400, 2010: 500 }, d1: { 2010: 300 }, d2: { 2010: 100 } },
      province: { P: { 1990: 300, 2010: 400 }, Q: { 1990: 700, 2010: 900 } },
      national: { 1990: 1000, 2000: 1150, 2010: 1300 },
    },
    estimates: {
      district: {
        c: [
          { census: 1990, source: 'first', values: { 1995: 450, 2010: 500 } },
          { census: 1990, source: 'second', values: { 1995: 999, 1996: 455, 2010: 500 } },
        ],
      },
      province: { Q: [{ census: 2000, source: 'prov', values: { 2005: 820, 2006: 840, 2007: 860, 2008: 880, 2009: 900 } }] },
      national: [
        { census: 1990, source: 'nat', values: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [1991 + i, 1000 + 15 * (i + 1)])) },
        { census: 2000, source: 'nat', values: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [2001 + i, 1150 + 15 * (i + 1)])) },
      ],
    },
    composites: [{ id: 'd', members: ['d1', 'd2'], before: 2010, anchors: { 1990: 300, 2010: 400 } }],
  }
  const out = buildPopulationSeries(input)

  it.each<[string, () => unknown, unknown]>([
    ['census years are exact', () => [out.district.a[1990], out.district.b[2000]], [{ value: 100, basis: 'census' }, { value: 240, basis: 'census' }]],
    ['census beats an estimate for the same year', () => out.district.c[2010], { value: 500, basis: 'census' }],
    ['the first estimate run wins where runs overlap', () => [out.district.c[1995].source, out.district.c[1996].source], ['first', 'second']],
    ['a province estimate is adjusted to the next census', () => [out.province.Q[2005].basis, out.province.Q[2005].bracket], ['estimate-adjusted', [2000, 2010]]],
    ['no values for districts before they existed on their own', () => [Object.keys(out.district.d1), Object.keys(out.district.d2)], [['2010'], ['2010']]],
    ['gap years are share-interpolated between censuses', () => [out.district.a[2005].basis, out.district.a[2005].bracket], ['share-interpolated', [1990, 2010]]],
  ])('%s', (_label, get, expected) => {
    expect(get()).toEqual(expected)
  })

  it('districts add up to their province, provinces to the national total where both are interpolated', () => {
    let nationalChecks = 0
    for (let y = 1990; y <= 2010; y += 1) {
      expect(Math.abs(out.district.a[y].value + out.district.b[y].value - out.province.P[y].value)).toBeLessThanOrEqual(1)
      if (out.province.P[y].basis === 'share-interpolated' && out.province.Q[y].basis === 'share-interpolated') {
        expect(Math.abs(out.province.P[y].value + out.province.Q[y].value - out.national[y].value)).toBeLessThanOrEqual(1)
        nationalChecks += 1
      }
    }
    expect(nationalChecks).toBeGreaterThan(0)
  })
})
