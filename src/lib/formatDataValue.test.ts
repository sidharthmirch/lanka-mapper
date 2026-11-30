import { describe, expect, it } from 'vitest'
import type { MeasureSpec } from '@/types'
import {
  formatRank,
  formatRelativeChange,
  formatShare,
  formatValue,
  isAdditiveMeasure,
  measureFromUnit,
  measureUnitLabel,
  niceTicks,
  resolveMeasure,
  type FormatContext,
  type FormatOptions,
} from './formatDataValue'

const NBSP = ' '
const MINUS = '−'
const sp = (s: string) => s.replace(/ /g, NBSP)

const persons: MeasureSpec = { kind: 'count', unit: 'persons', scale: 1, additive: true }
const personsK: MeasureSpec = { kind: 'count', unit: 'persons', scale: 1e3, additive: true }
const pct: MeasureSpec = { kind: 'percent', unit: '%', scale: 1, additive: false }
const rsMn: MeasureSpec = { kind: 'currency', unit: '', currency: 'Rs', scale: 1e6, additive: true }
const rsMonth: MeasureSpec = { kind: 'currency', unit: '/month', currency: 'Rs', scale: 1, additive: false }
const tonnes: MeasureSpec = { kind: 'quantity', unit: 'tonnes', scale: 1, additive: true, sourceDecimals: 2 }
const ratio: MeasureSpec = { kind: 'rate', unit: '', scale: 1, additive: false }

const censusDomain = [2309810, 2294640, 91950]

describe('formatValue precision contract', () => {
  it.each<[number, MeasureSpec, FormatContext, FormatOptions, string]>([
    // One census value, one rendering per context.
    [2309810, persons, 'headline', {}, sp('2,309,810 persons')],
    [2309810, persons, 'tooltip', {}, sp('2,309,810 persons')],
    [2309810, persons, 'table', { domain: censusDomain }, '2,309,810'],
    [2309810, persons, 'inline', {}, sp('2.31M persons')],
    // Rounding up to the next unit takes its suffix: never "1,000K".
    [999700, persons, 'inline', {}, sp('1M persons')],
    [2309810, persons, 'legend', { domain: censusDomain }, '2.3M'],
    [91950, persons, 'legend', { domain: censusDomain }, '92K'],
    // Counts never show fractional people, even for a derived mean.
    [810549.6, persons, 'headline', { derived: true }, sp('810,550 persons')],
    // Axis ticks share one suffix and take decimals from the step.
    [1500000, persons, 'axis', { step: 500000, domain: [0, 2500000] }, '1.5M'],
    [1000000, persons, 'axis', { step: 500000, domain: [0, 2500000] }, '1M'],
    [0, persons, 'axis', { step: 500000, domain: [0, 2500000] }, '0'],
    // Percent columns share decimals; the unit lives in the header.
    [97, pct, 'table', { domain: [92.1, 97, 88.4] }, '97.0'],
    [92.1, pct, 'tooltip', { domain: [92.1, 97, 88.4] }, '92.1%'],
    // Changes in a percent are percentage points.
    [1.2, pct, 'delta', {}, sp('+1.2 pp')],
    [-0.6, pct, 'delta', {}, sp(`${MINUS}0.6 pp`)],
    [58510, persons, 'delta', {}, '+58,510'],
    [0, persons, 'delta', {}, '0'],
    // Stored scale is kept in full precision and folded into K/M/B/T when compact.
    [2905160, rsMn, 'tooltip', {}, sp('Rs 2,905,160 Mn')],
    [2905160, rsMn, 'table', {}, '2,905,160'],
    [2905160, rsMn, 'inline', {}, sp('Rs 2.91T')],
    [1190.9, personsK, 'table', {}, '1,190.9'],
    [1190.9, personsK, 'inline', {}, sp('1.19M persons')],
    [63030, rsMonth, 'tooltip', {}, sp('Rs 63,030/month')],
    // Published decimals win over float noise; tiny values never read as zero.
    [12.5, tonnes, 'table', {}, '12.50'],
    [0.0004, ratio, 'table', { domain: [0.0004, 0.12] }, '0.0004'],
    [-3.25, ratio, 'table', {}, `${MINUS}3.25`],
    [Number.NaN, persons, 'tooltip', {}, '–'],
    [null as unknown as number, pct, 'table', {}, '–'],
  ])('%s as %s in %s → %s', (value, measure, context, options, expected) => {
    expect(formatValue(value, measure, context, options)).toBe(expected)
  })
})

describe('measureUnitLabel', () => {
  it.each<[MeasureSpec, FormatContext, string]>([
    [persons, 'table', 'persons'],
    [personsK, 'table', "persons ('000)"],
    [personsK, 'axis', 'persons'],
    [rsMn, 'table', 'Rs Mn'],
    [rsMn, 'legend', 'Rs'],
    [rsMonth, 'table', 'Rs/month'],
    [pct, 'axis', '%'],
  ])('%o in %s → %s', (measure, context, expected) => {
    expect(measureUnitLabel(measure, context)).toBe(expected)
  })
})

describe('measureFromUnit derives a spec from legacy unit strings', () => {
  it.each<[string, string, Pick<MeasureSpec, 'kind' | 'scale' | 'additive'> & { currency?: string }]>([
    ['persons', 'Population by District', { kind: 'count', scale: 1, additive: true }],
    ["'000", 'Population', { kind: 'count', scale: 1e3, additive: true }],
    ['%', 'Literacy Rate', { kind: 'percent', scale: 1, additive: false }],
    ['Rs. Mn', 'Provincial GDP', { kind: 'currency', scale: 1e6, additive: true, currency: 'Rs' }],
    ['US$ Bn', 'Exports', { kind: 'currency', scale: 1e9, additive: true, currency: 'US$' }],
    ['Rs./month', 'Household Expenditure', { kind: 'currency', scale: 1, additive: false, currency: 'Rs' }],
    ['', 'Unemployment Rate by District', { kind: 'rate', scale: 1, additive: false }],
    ['', 'Consumer Price Index', { kind: 'index', scale: 1, additive: false }],
    ['tonnes', 'Paddy production', { kind: 'quantity', scale: 1, additive: true }],
    ['', 'Some Upstream Series', { kind: 'quantity', scale: 1, additive: true }],
  ])('%s / %s', (unit, label, expected) => {
    expect(measureFromUnit(unit, label)).toMatchObject(expected)
  })

  it('prefers the data layer measure over the legacy unit', () => {
    const entry = {
      name: 'Labour force',
      unit: 'persons',
      defaultMetric: 'Participants',
      measure: personsK,
      metricUnits: { Rate: '%' },
      metricMeasures: { Share: pct },
    }
    expect(resolveMeasure(entry, 'Participants')).toBe(personsK)
    expect(resolveMeasure(entry, 'Share')).toBe(pct)
    expect(resolveMeasure(entry, 'Rate')).toMatchObject({ kind: 'percent' })
    expect(resolveMeasure({ ...entry, measure: undefined }, 'Participants')).toMatchObject({ kind: 'count', scale: 1 })
  })

  it.each<[{ sourceDecimals: number } | undefined, number | undefined, number | undefined]>([
    [undefined, undefined, undefined],
    [{ sourceDecimals: 2 }, undefined, 2], // a table read states what the catalog could not
    [{ sourceDecimals: 4 }, 3, 4],
    [{ sourceDecimals: 1 }, 3, 3], // never narrows
  ])('learned precision %o on a measure stating %s decimals gives %s', (learned, stated, expected) => {
    const entry = { name: 'Rooms', unit: 'rooms', defaultMetric: 'Value', measure: { ...persons, sourceDecimals: stated } }
    expect(resolveMeasure(entry, 'Value', learned).sourceDecimals).toBe(expected)
  })
})

describe('isAdditiveMeasure', () => {
  it.each<[string | null, string | undefined, boolean]>([
    ['persons', undefined, true],
    ['Rs. Mn', undefined, true],
    [null, undefined, true],
    ['value', undefined, true],
    ['%', undefined, false],
    ['persons per sq km', undefined, false],
    ['price index', undefined, false],
    ['°C', undefined, false],
    ['', 'Unemployment Rate by District', false],
    ['', 'Population by District', true],
  ])('%s / %s → %s', (unit, label, expected) => {
    expect(isAdditiveMeasure(unit, label)).toBe(expected)
  })
})

describe('derived readouts', () => {
  it.each<[string, string]>([
    [formatRank(1, 25), '#1 of 25'],
    [formatRank(22, 25), '#22 of 25'],
    [formatShare(0.114), '11.4%'],
    [formatShare(0.0004), '0.04%'],
    [formatRelativeChange(0.02197), '+2.20%'],
    [formatRelativeChange(1.85), '+185%'],
    [formatRelativeChange(-0.5), `${MINUS}50.00%`],
  ])('%s', (actual, expected) => {
    expect(actual).toBe(expected)
  })

  it('niceTicks covers the data with round steps', () => {
    expect(niceTicks(0, 2309810, 5, true)).toEqual({
      ticks: [0, 500000, 1000000, 1500000, 2000000, 2500000],
      step: 500000,
    })
    expect(niceTicks(88.4, 97, 5).ticks).toEqual([88, 90, 92, 94, 96, 98])
  })
})
