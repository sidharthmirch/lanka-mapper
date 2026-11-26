import { describe, expect, it } from 'vitest'
import type { MeasureSpec } from '@/types'
import { DISTRICTS } from './regions'
import {
  availableLenses,
  dodgeLabels,
  defaultLens,
  findTotalSeries,
  indexToBase,
  OTHER_BAND,
  parsePlotLens,
  profilePlotData,
  rankedAt,
  rankedMark,
  shortSeriesLabels,
  resolvePlotLens,
  seriesYearMatrix,
  slopePairs,
  smallMultiplePanels,
  stackLayout,
  stripColumns,
  type PlotLensId,
  type SeriesData,
} from './plotLens'
import { plotDecisionFor, type StoredPlotDecision } from './plotDecisions'

const COUNT: MeasureSpec = { kind: 'count', unit: 'persons', scale: 1, additive: true }
const PERCENT: MeasureSpec = { kind: 'percent', unit: '%', scale: 1, additive: false }
const RATE: MeasureSpec = { kind: 'rate', unit: 'per 100,000', scale: 1, additive: false }
const INDEX: MeasureSpec = { kind: 'index', unit: 'index', scale: 1, additive: false }

/** `names` series over `years`, value = f(series index, year index). */
function grid(names: readonly string[], years: readonly number[], f: (i: number, j: number) => number | null = (i, j) => 10 + i + j): SeriesData {
  const out: Record<string, Record<number, number>> = {}
  names.forEach((n, i) => {
    out[n] = {}
    years.forEach((y, j) => {
      const v = f(i, j)
      if (v !== null) out[n][y] = v
    })
  })
  return out
}
const yearsN = (k: number, from = 2000) => Array.from({ length: k }, (_, i) => from + i)
const cats = (k: number) => Array.from({ length: k }, (_, i) => `Item ${i + 1}`)
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

describe('the series are parts of one whole only on evidence (D19)', () => {
  it.each<[string, Parameters<typeof profilePlotData>[0], boolean]>([
    ['all 25 districts tile the island', { seriesData: grid(DISTRICTS, yearsN(3)), level: 'district' }, true],
    ['24 of 25 districts do not', { seriesData: grid(DISTRICTS.slice(1), yearsN(3)), level: 'district' }, false],
    ['twelve months make a year', { seriesData: grid(MONTH_NAMES, yearsN(3)), level: 'national' }, true],
    ['a published total checks the parts', { seriesData: { Marine: { 2000: 70, 2001: 72 }, Inland: { 2000: 30, 2001: 28 }, Total: { 2000: 100, 2001: 100 } }, level: 'national' }, true],
    ['unrelated indicators are not parts', { seriesData: { Doctors: { 2000: 70, 2001: 72 }, Nurses: { 2000: 30, 2001: 28 }, Beds: { 2000: 90, 2001: 91 } }, level: 'national' }, false],
    ['a reviewed decision decides', { seriesData: { Cars: { 2000: 7 }, Buses: { 2000: 3 } }, level: 'national', decision: { partsOfWhole: true, reason: 'exclusive classes' } }, true],
  ])('%s', (_label, input, expected) => {
    expect(profilePlotData(input).partsOfWhole).toBe(expected)
  })
})

describe('a total series is the sum of the others in every year all are observed', () => {
  const years = [2000, 2001, 2002]
  it.each<[string, SeriesData, string | null]>([
    ['exact total', { A: { 2000: 1, 2001: 2, 2002: 3 }, B: { 2000: 1, 2001: 1, 2002: 1 }, T: { 2000: 2, 2001: 3, 2002: 4 } }, 'T'],
    ['within 1.5 % (rounding)', { A: { 2000: 50, 2001: 50 }, B: { 2000: 50, 2001: 51 }, T: { 2000: 101, 2001: 100 } }, 'T'],
    ['one failing year rules it out', { A: { 2000: 1, 2001: 2, 2002: 3 }, B: { 2000: 1, 2001: 1, 2002: 1 }, T: { 2000: 2, 2001: 3, 2002: 9 } }, null],
    ['one matching year is not enough', { A: { 2000: 1 }, B: { 2000: 1 }, T: { 2000: 2 } }, null],
    ['two series cannot have a total', { A: { 2000: 1, 2001: 1 }, T: { 2000: 1, 2001: 1 } }, null],
  ])('%s', (_label, data, expected) => {
    expect(findTotalSeries(data, Object.keys(data), years)).toBe(expected)
  })
})

describe('stacks need an additive, non-negative measure over verified parts (AGENTS.md, D19)', () => {
  const districts = grid(DISTRICTS, yearsN(6))
  const reviewed = { partsOfWhole: true, reason: 'two exclusive groups' }
  it.each<[string, SeriesData, MeasureSpec, boolean, typeof reviewed | null]>([
    ['counts over all districts stack', districts, COUNT, true, null],
    ['rates never stack', districts, RATE, false, null],
    ['percentages never stack', districts, PERCENT, false, null],
    ['non-additive counts never stack', districts, { ...COUNT, additive: false }, false, null],
    ['negative values never stack', grid(DISTRICTS, yearsN(6), (i, j) => (i === 0 && j === 0 ? -5 : 10)), COUNT, false, null],
    ['reviewed parts stack', { Male: { 2000: 510, 2001: 520 }, Female: { 2000: 490, 2001: 480 } }, COUNT, true, reviewed],
    ['counts that sum to 100 are shares in disguise, even when reviewed', { Male: { 2000: 51, 2001: 52 }, Female: { 2000: 49, 2001: 48 } }, COUNT, false, reviewed],
    ['one complete year is not enough', grid(DISTRICTS, yearsN(3), (i, j) => (i === 0 && j > 0 ? null : 5)), COUNT, false, null],
  ])('%s', (_label, data, measure, expected, decision) => {
    const level = Object.keys(data).length === 25 ? 'district' : 'national'
    const lenses = availableLenses(profilePlotData({ seriesData: data, level, decision }), measure)
    expect(lenses.includes('stacked')).toBe(expected)
    expect(lenses.includes('share')).toBe(expected)
  })
})

describe('each lens is offered only when the data has its shape', () => {
  it.each<[string, Parameters<typeof profilePlotData>[0], MeasureSpec, PlotLensId, boolean]>([
    ['line needs two years', { seriesData: grid(cats(3), yearsN(1)), level: 'national' }, COUNT, 'line', false],
    ['ranked needs two series', { seriesData: grid(cats(1), yearsN(5)), level: 'national' }, COUNT, 'ranked', false],
    ['slope needs two years', { seriesData: grid(cats(3), yearsN(2)), level: 'national' }, COUNT, 'slope', true],
    ['spread is for comparable regions', { seriesData: grid(cats(25), yearsN(3)), level: 'national' }, RATE, 'strip', false],
    ['spread needs six regions', { seriesData: grid(DISTRICTS.slice(0, 5), yearsN(3)), level: 'district' }, RATE, 'strip', false],
    ['spread over 25 districts', { seriesData: grid(DISTRICTS, yearsN(3)), level: 'district' }, RATE, 'strip', true],
    ['panels need four series', { seriesData: grid(cats(3), yearsN(10)), level: 'national' }, COUNT, 'small-multiples', false],
    ['panels need three years', { seriesData: grid(cats(8), yearsN(2)), level: 'national' }, COUNT, 'small-multiples', false],
    ['grid needs five years', { seriesData: grid(cats(10), yearsN(4)), level: 'national' }, COUNT, 'heatmap', false],
    ['grid over 10 series × 5 years', { seriesData: grid(cats(10), yearsN(5)), level: 'national' }, COUNT, 'heatmap', true],
    ['percentages are not indexed', { seriesData: grid(cats(3), yearsN(5)), level: 'national' }, PERCENT, 'indexed', false],
    ['negative values are not indexed', { seriesData: grid(cats(3), yearsN(5), () => -1), level: 'national' }, COUNT, 'indexed', false],
    ['index points can be rebased', { seriesData: grid(cats(3), yearsN(5)), level: 'national' }, INDEX, 'indexed', true],
    ['the window limits what is offered', { seriesData: grid(cats(3), yearsN(10)), level: 'national', yearRange: [2003, 2003] }, COUNT, 'line', false],
  ])('%s', (_label, input, measure, lensId, expected) => {
    expect(availableLenses(profilePlotData(input), measure).includes(lensId)).toBe(expected)
  })
})

describe('the default lens follows the shape, and is never a stack (D19, D70)', () => {
  it.each<[string, Parameters<typeof profilePlotData>[0], MeasureSpec, PlotLensId]>([
    ['one year → ranked', { seriesData: grid(DISTRICTS, [2012]), level: 'district' }, COUNT, 'ranked'],
    ['two years, many series → slope', { seriesData: grid(DISTRICTS, [2011, 2012]), level: 'district' }, COUNT, 'slope'],
    ['two years, two series → line', { seriesData: grid(cats(2), [2011, 2012]), level: 'national' }, COUNT, 'line'],
    ['months by year → grid', { seriesData: grid(MONTH_NAMES, yearsN(6)), level: 'national' }, COUNT, 'heatmap'],
    ['25 districts over 3 years → spread', { seriesData: grid(DISTRICTS, yearsN(3)), level: 'district' }, RATE, 'strip'],
    ['200 countries over 4 years → ranked', { seriesData: grid(cats(200), yearsN(4)), level: 'national' }, COUNT, 'ranked'],
    ['25 districts over 15 years → line', { seriesData: grid(DISTRICTS, yearsN(15)), level: 'district' }, COUNT, 'line'],
    ['few series, few years → line', { seriesData: grid(cats(4), yearsN(4)), level: 'national' }, COUNT, 'line'],
  ])('%s', (_label, input, measure, expected) => {
    expect(defaultLens(profilePlotData(input), measure)).toBe(expected)
  })
})

describe('a requested lens is honoured only when offered; the URL param is validated', () => {
  const profile = profilePlotData({ seriesData: grid(DISTRICTS, yearsN(15)), level: 'district' })
  it.each<[string, string | null, MeasureSpec, PlotLensId, boolean]>([
    ['offered lens is kept', 'heatmap', COUNT, 'heatmap', false],
    ['stack under a rate falls back to the default', 'stacked', RATE, 'line', true],
    ['unknown param is dropped, no fallback note', 'pie', COUNT, 'line', false],
    ['no param → default', null, COUNT, 'line', false],
  ])('%s', (_label, raw, measure, lens, fellBack) => {
    const r = resolvePlotLens(parsePlotLens(raw), profile, measure)
    expect([r.lens, r.fellBack]).toEqual([lens, fellBack])
  })
})

describe('a reviewed plot decision lapses when the series count changes', () => {
  const decisions: Record<string, StoredPlotDecision> = { 'ds::Value': { partsOfWhole: true, seriesCount: 16, reason: 'exclusive classes' } }
  it.each<[string, string, number, boolean]>([
    ['matching count applies', 'ds', 16, true],
    ['changed count is stale', 'ds', 17, false],
    ['no decision', 'other', 16, false],
  ])('%s', (_label, id, n, applies) => {
    expect(plotDecisionFor(id, 'Value', n, decisions) !== null).toBe(applies)
  })
})

describe('ranked and slope views keep every series accounted for (D5, D60)', () => {
  const data: SeriesData = { A: { 2000: 5, 2001: 9 }, B: { 2000: 7 }, C: { 2000: 3, 2001: 1 }, D: { 2001: 4 } }
  it.each<[string, () => unknown, unknown]>([
    ['ranked sorts largest first and names the rest', () => {
      const r = rankedAt(data, 2000, 2)
      return [r.rows.map((x) => x.name), r.omitted.names, r.missing]
    }, [['B', 'A'], ['C'], ['D']]],
    ['slope names series missing an endpoint', () => {
      const s = slopePairs(data, 2000, 2001)
      return [s.rows.map((x) => `${x.name}:${x.direction}`), s.omitted.names]
    }, [['A:up', 'C:down'], ['B', 'D']]],
    ['index points are dots, amounts are bars', () => [rankedMark(INDEX), rankedMark(COUNT), rankedMark(RATE)], ['dot', 'bar', 'bar']],
  ])('%s', (_label, run, expected) => {
    expect(run()).toEqual(expected)
  })
})

describe('spread, grid and panels never turn a missing value into zero (D82, D43)', () => {
  const data: SeriesData = { A: { 2000: 1, 2001: 4 }, B: { 2000: 3 }, C: { 2000: 2, 2001: 6 } }
  it.each<[string, () => unknown, unknown]>([
    ['spread: n and median per year', () => stripColumns(data, [2000, 2001]).map((c) => [c.n, c.median]), [[3, 2], [2, 5]]],
    ['grid: null cells, rows by latest value', () => {
      const m = seriesYearMatrix(data, [2000, 2001])
      return [m.rows.map((r) => r.name), m.rows.find((r) => r.name === 'B')?.cells, m.missingCells]
    }, [['C', 'A', 'B'], [3, null], 1]],
    ['grid: months in calendar order', () => seriesYearMatrix({ March: { 1: 9 }, January: { 1: 1 }, February: { 1: 5 } }, [1], 'calendar').rows.map((r) => r.name), ['January', 'February', 'March']],
    ['panels: shared domain across panels', () => smallMultiplePanels(data, ['A', 'B', 'C'], [2000, 2001], 'shared').panels.map((p) => p.domain), [[1, 6], [1, 6], [1, 6]]],
    ['panels: independent domain per panel', () => smallMultiplePanels(data, ['A', 'C'], [2000, 2001], 'independent').panels.map((p) => p.domain), [[2, 6], [1, 4]]],
  ])('%s', (_label, run, expected) => {
    expect(run()).toEqual(expected)
  })
})

describe('indexing rebases every series to 100 at a common positive year (D41)', () => {
  it.each<[string, SeriesData, number | null, number | null, Record<string, Record<number, number>> | null, string[]]>([
    ['first common year is the base', { A: { 2000: 0, 2001: 50, 2002: 100 }, B: { 2000: 2, 2001: 4, 2002: 2 } }, null, 2001, { A: { 2000: 0, 2001: 100, 2002: 200 }, B: { 2000: 50, 2001: 100, 2002: 50 } }, []],
    ['a series sharing no year is dropped and named', { A: { 2000: 1, 2001: 2 }, B: { 2000: 4, 2001: 8 }, C: { 2002: 5 } }, null, 2000, { A: { 2000: 100, 2001: 200 }, B: { 2000: 100, 2001: 200 } }, ['C']],
    ['no common positive year → null', { A: { 2000: 1 }, B: { 2001: 1 } }, null, null, null, []],
    ['a chosen base year wins; a series without it is named', { A: { 2000: 2, 2002: 4 }, B: { 2001: 5, 2002: 10 } }, 2000, 2000, { A: { 2000: 100, 2002: 200 } }, ['B']],
  ])('%s', (_label, data, preferred, base, values, dropped) => {
    const r = indexToBase(data, Object.keys(data), [2000, 2001, 2002], preferred)
    expect(r ? [r.baseYear, r.values, r.omitted.names] : [null, null, []]).toEqual([base, values, dropped])
  })
})

describe('the stack puts picked parts at the bottom, groups the rest, and skips incomplete years (D34, D4)', () => {
  const data: SeriesData = { A: { 2000: 1, 2001: 2, 2002: 3 }, B: { 2000: 2, 2001: 2 }, C: { 2000: 1, 2001: 4, 2002: 1 } }
  it.each<[string, 'absolute' | 'share', unknown]>([
    ['absolute', 'absolute', { years: [2000, 2001], skipped: [2002], keys: ['C', 'A', OTHER_BAND], top2000: 4, top2001: 8 }],
    ['share', 'share', { years: [2000, 2001], skipped: [2002], keys: ['C', 'A', OTHER_BAND], top2000: 1, top2001: 1 }],
  ])('%s', (_label, mode, expected) => {
    const s = stackLayout(data, [2000, 2001, 2002], ['A', 'B', 'C'], ['C', 'A'], mode)
    const top = (y: number) => s.bands[s.bands.length - 1].points.find((p) => p.year === y)?.y1
    expect({ years: s.years, skipped: s.skipped, keys: s.bands.map((b) => b.key), top2000: top(2000), top2001: top(2001) }).toEqual(expected)
  })
})

describe('direct labels keep a minimum gap inside the plot (D37)', () => {
  it.each<[string, number[], number, number, number, number[]]>([
    ['already apart: unchanged', [10, 40, 80], 14, 0, 100, [10, 40, 80]],
    ['a collision pushes the lower label down', [50, 52], 14, 0, 100, [50, 64]],
    ['input order is kept', [52, 50], 14, 0, 100, [64, 50]],
    ['the bottom edge pushes labels back up', [95, 96], 14, 0, 100, [86, 100]],
    ['too many for the room: packed from the top', [5, 5, 5], 14, 0, 20, [0, 14, 28]],
  ])('%s', (_label, positions, gap, lo, hi, expected) => {
    expect(dodgeLabels(positions, gap, lo, hi)).toEqual(expected)
  })
})

describe('direct labels drop the phrase every series shares', () => {
  it.each<[string, string[], string[]]>([
    ['shared prefix with " - "', ['Total Vehicle Population - MOTOR CARS', 'Total Vehicle Population - BUSES'], ['MOTOR CARS', 'BUSES']],
    ['shared prefix with "-"', ['Labour Statistics-Employment-Services', 'Labour Statistics-Employment-Industry'], ['Services', 'Industry']],
    ['no separator: unchanged', ['Colombo', 'Colombo East'], ['Colombo', 'Colombo East']],
    ['one series: unchanged', ['Total Fish Production - All'], ['Total Fish Production - All']],
  ])('%s', (_label, names, expected) => {
    const m = shortSeriesLabels(names)
    expect(names.map((n) => m.get(n))).toEqual(expected)
  })
})
