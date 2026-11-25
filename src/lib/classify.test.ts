import { describe, expect, it } from 'vitest'
import type { MeasureSpec } from '@/types'
import { formatValue } from './formatDataValue'
import {
  classCounts,
  classIndexFor,
  classLabels,
  classify,
  classifySeries,
  naturalBreaks,
  symbolLegendValues,
  symbolRadius,
  type ClassifyOptions,
  type ClassMethod,
} from './classify'

// Literacy rate by district, 2012 (%): roughly symmetric, no outliers.
const literacy = [95.5, 96.6, 93.8, 91.5, 87.9, 83.2, 96.5, 90.1, 87.6, 95, 98.5, 92.4, 96.7, 91.1, 80.2, 88.6, 88.5, 93.9, 90.2, 93.4, 88.1, 83.2, 89.6, 89.2, 94.5]
// Population density by district, 2012 (persons per km² of land): Colombo ~3,400, most under 700.
const density = [3438, 1719, 775, 718, 248, 417, 656, 641, 240, 629, 53, 93, 38, 202, 154, 150, 350, 265, 129, 132, 288, 82, 336, 504, 94]
// Provincial GDP 2011 (Rs Mn): Western ~7× the median province.
const provinceGdp = [644160, 2905160, 375289, 241199, 300043, 652135, 406566, 726996, 292463]

const district = (o: Partial<ClassifyOptions> = {}): ClassifyOptions => ({ level: 'district', ...o })
const province = (o: Partial<ClassifyOptions> = {}): ClassifyOptions => ({ level: 'province', ...o })

describe('method and class count (R2.2, R2.3, R3)', () => {
  it.each<[string, number[], ClassifyOptions, ClassMethod, number]>([
    ['even 25 → equal interval', literacy, district({ sourceDecimals: 1 }), 'equal-interval', 5],
    ['skewed 25 → natural breaks', density, district({ sourceDecimals: 0 }), 'natural-breaks', 5],
    ['skewed 9 provinces → natural breaks, k 4', provinceGdp, province(), 'natural-breaks', 4],
    ['quantile is refused at province level', provinceGdp, province({ method: 'quantile' }), 'natural-breaks', 4],
    ['quantile on request at district level', density, district({ method: 'quantile' }), 'quantile', 5],
    ['a declared threshold makes manual breaks', literacy, district({ threshold: 90, sourceDecimals: 1 }), 'manual', 5],
    ['k never exceeds the level maximum', density, district({ k: 9 }), 'natural-breaks', 6],
    ['k drops rather than leave a class empty in one year', literacy, district({ k: 6 }), 'equal-interval', 5],
    ['k ≤ floor(n/2): 7 units', literacy.slice(0, 7), district(), 'equal-interval', 3],
    ['k ≤ floor(n/2): 5 units', literacy.slice(0, 5), district(), 'equal-interval', 2],
    ['k ≤ floor(n/2): 3 units', literacy.slice(0, 3), district(), 'equal-interval', 1],
  ])('%s', (_label, values, opts, method, k) => {
    const c = classify(values, opts)!
    expect(c.method).toBe(method)
    expect(c.k).toBe(k)
    expect(c.breaks).toHaveLength(k - 1)
    expect(c.k).toBeLessThanOrEqual(Math.floor(values.length / 2))
    // Per-year breaks never leave a displayed class empty.
    expect(classCounts(values, c).every((n) => n > 0)).toBe(true)
    if (opts.threshold !== undefined) expect(c.breaks).toContain(opts.threshold)
  })
})

describe('nice breaks (R4.1, R4.2)', () => {
  it.each<[string, number[], ClassifyOptions]>([
    ['density', density, district({ sourceDecimals: 0 })],
    ['literacy', literacy, district({ sourceDecimals: 1 })],
    ['provincial GDP', provinceGdp, province({ sourceDecimals: 0 })],
    // A narrow range: coarse steps would merge classes, so a finer step is used, never finer than 0.1.
    ['narrow range', [100.1, 100.2, 100.2, 100.4, 100.5, 100.7, 100.8, 100.9, 101.0, 101.3], district({ sourceDecimals: 1 })],
  ])('%s', (_label, values, opts) => {
    const c = classify(values, opts)!
    expect(c.min).toBe(Math.min(...values))
    expect(c.max).toBe(Math.max(...values))
    expect(c.step).toBeDefined()
    expect(c.step!).toBeGreaterThanOrEqual(10 ** -(opts.sourceDecimals ?? 0) - 1e-12)
    expect([1, 2, 5]).toContain(Number((c.step! / 10 ** Math.floor(Math.log10(c.step!))).toFixed(6)))
    for (const b of c.breaks) {
      expect(Math.abs(b / c.step! - Math.round(b / c.step!))).toBeLessThan(1e-9)
      expect(b).toBeGreaterThan(c.min)
      expect(b).toBeLessThanOrEqual(c.max)
    }
    expect(classCounts(values, c).every((n) => n > 0)).toBe(true)
  })
})

describe('pooled classes for time series (R5)', () => {
  // A strong trend: every district grows from ~10–34 to ~60–84.
  const byYear: Record<number, number[]> = {
    2000: Array.from({ length: 25 }, (_, i) => 10 + i),
    2010: Array.from({ length: 25 }, (_, i) => 35 + i),
    2020: Array.from({ length: 25 }, (_, i) => 60 + i),
  }

  it('computes one set of breaks for every year, allowing empty classes in a year', () => {
    const pooled = classifySeries(byYear, district({ sourceDecimals: 0 }))!
    expect(pooled.pooled).toBe(true)
    expect(pooled.min).toBe(10)
    expect(pooled.max).toBe(84)
    // Year order and input shape do not matter: the classification is a function of the pooled values.
    expect(classifySeries({ 2020: byYear[2020], 2000: byYear[2000], 2010: byYear[2010] }, district({ sourceDecimals: 0 }))).toEqual(pooled)
    expect(classifySeries(Object.values(byYear).flat(), district({ sourceDecimals: 0, units: 25 }))).toEqual(pooled)
    // The same value is the same class in 2000 and 2020; 2000 leaves the top classes empty.
    expect(classCounts(byYear[2000], pooled).slice(-1)[0]).toBe(0)
    expect(classCounts(byYear[2000], pooled).reduce((a, b) => a + b, 0)).toBe(25)
    // Per-year classing would instead put 2000's maximum in its top class.
    const perYear = classify(byYear[2000], district({ sourceDecimals: 0 }))!
    expect(classIndexFor(34, perYear)).toBe(perYear.k - 1)
    expect(classIndexFor(34, pooled)).toBeLessThan(pooled.k - 1)
  })
})

describe('labels agree with assignment (R4.3)', () => {
  const pct: MeasureSpec = { kind: 'percent', unit: '%', scale: 1, sourceDecimals: 1, additive: false }
  const persons: MeasureSpec = { kind: 'rate', unit: 'persons per km²', scale: 1, sourceDecimals: 0, additive: false }

  it.each<[string, number[], ClassifyOptions, MeasureSpec]>([
    ['literacy', literacy, district({ sourceDecimals: 1 }), pct],
    ['density', density, district({ sourceDecimals: 0 }), persons],
    ['diverging', [-3.2, -1.1, -0.4, 0, 0.3, 1.2, 2.5, 4.8, 6.1, 9], district({ midpoint: 0, sourceDecimals: 1 }), pct],
  ])('%s', (_label, values, opts, measure) => {
    const c = classify(values, opts)!
    const labels = classLabels(c, (v) => formatValue(v, measure, 'legend'))
    expect(labels).toHaveLength(c.k)
    expect(new Set(labels.map((l) => l.text)).size).toBe(c.k)
    expect(labels[0].lower).toBe(c.min)
    expect(labels[c.k - 1].upper).toBe(c.max)
    labels.slice(1).forEach((l, i) => expect(l.lower).toBe(labels[i].upper))
    // Many values, including every break and both ends.
    const probes = [...values, ...c.breaks, c.min, c.max]
    for (let i = 0; i <= 1000; i++) probes.push(c.min + ((c.max - c.min) * i) / 1000)
    for (const v of probes) {
      const inLabel = labels.findIndex((l) => v >= l.lower && (l.upperInclusive ? v <= l.upper : v < l.upper))
      expect(classIndexFor(v, c)).toBe(inLabel)
    }
    expect(classIndexFor(null, c)).toBeNull()
  })
})

describe('diverging classes (R3.4, R6.2)', () => {
  const change = [-3.2, -1.1, -0.4, 0, 0.3, 1.2, 2.5, 4.8, 6.1, 9, 7.5, 3.3]
  it.each<[string, ClassifyOptions, Array<'below' | 'neutral' | 'above'>]>([
    ['even k: the midpoint is a break', district({ midpoint: 0, k: 4, sourceDecimals: 1 }), ['below', 'below', 'above', 'above']],
    ['odd k with a neutral class straddling it', district({ midpoint: 0, k: 5, neutralClass: true, sourceDecimals: 1 }), ['below', 'below', 'neutral', 'above', 'above']],
  ])('%s', (_label, opts, sides) => {
    const c = classify(change, opts)!
    expect(c.midpoint).toBe(0)
    expect(c.sides).toEqual(sides)
    if (!opts.neutralClass) expect(c.breaks).toContain(0)
  })
})

describe('proportional symbols (R8)', () => {
  it.each<[number | null, number, number]>([
    // [value, maxValue, expected radius with rMax 30]
    [2324349, 2324349, 30],
    [581087.25, 2324349, 15],
    [0, 2324349, 0],
    [-5, 2324349, 0],
    [null, 2324349, 0],
  ])('radius(%s of %s)', (value, max, r) => {
    expect(symbolRadius(value, max, 30)).toBeCloseTo(r, 6)
  })

  it('area, not radius, is proportional to value', () => {
    for (const v of [1, 10, 1234, 50000]) {
      const area = (x: number) => Math.PI * symbolRadius(x, 100000, 40) ** 2
      expect(area(2 * v) / area(v)).toBeCloseTo(2, 2)
    }
  })

  it.each<[number, number[]]>([
    [2324349, [2000000, 500000, 100000]],
    [8.7, [5, 1, 0.25]],
    [0, []],
  ])('legend values for max %s', (max, expected) => {
    expect(symbolLegendValues(max)).toEqual(expected)
  })
})

describe('naturalBreaks', () => {
  it.each<[number[], number, number[]]>([
    [[1, 2, 3, 10, 11, 12, 50, 51], 3, [6.5, 31]],
    [[1, 1, 1, 2, 9, 9, 9], 2, [5.5]],
    [[5, 5, 5], 3, []],
  ])('%j into %i clusters', (values, k, breaks) => {
    expect(naturalBreaks(values, k)).toEqual(breaks)
  })
})
