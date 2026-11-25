import { describe, expect, it } from 'vitest'
import { rankingMark, rankingScale } from './rankingScale'

describe('rankings scale is pooled over every year and encodes by measure type (D5, D38, D39, D57; R8.3)', () => {
  it.each<[string, number[], number[], 'count' | 'rate' | 'index' | 'percent', number | undefined, { encoding: string; min: number; max: number; baseline: number | null }]>([
    ['pooled max beats the current year', [10, 50, 400], [10, 50], 'rate', undefined, { encoding: 'bar', min: 0, max: 400, baseline: 0 }],
    ['single-year data uses the current values', [], [3, 9], 'count', undefined, { encoding: 'bar', min: 0, max: 9, baseline: 0 }],
    ['negative values get a zero-centred bar', [-20, 5, 40], [5], 'percent', undefined, { encoding: 'diverging', min: -20, max: 40, baseline: 0 }],
    ['a declared midpoint is the baseline even when all values sit above it', [2, 30], [30], 'percent', 0, { encoding: 'diverging', min: 0, max: 30, baseline: 0 }],
    ['an index is drawn as dots around its base', [90, 120], [110], 'index', undefined, { encoding: 'dot', min: 88.8, max: 121.2, baseline: 100 }],
  ])('%s', (_label, pooled, current, kind, midpoint, expected) => {
    const s = rankingScale(pooled, current, { kind }, midpoint)
    expect(s.encoding).toBe(expected.encoding)
    expect(s.min).toBeCloseTo(expected.min, 6)
    expect(s.max).toBeCloseTo(expected.max, 6)
    expect(s.baseline).toBe(expected.baseline)
  })
})

describe('rankings marks: zero draws nothing, signed bars grow from the baseline (D39)', () => {
  const bar = rankingScale([0, 200], [], { kind: 'rate' })
  const signed = rankingScale([-50, 50], [], { kind: 'percent' })
  const dots = rankingScale([90, 110], [], { kind: 'index' })
  it.each<[string, number, ReturnType<typeof rankingScale>, { left: number; width: number }]>([
    ['zero is no bar, not a sliver', 0, bar, { left: 0, width: 0 }],
    ['half the pooled max is half the track', 100, bar, { left: 0, width: 50 }],
    ['a negative value grows left from zero', -25, signed, { left: 25, width: 25 }],
    ['a positive value grows right from zero', 50, signed, { left: 50, width: 50 }],
    ['an index value is a position with no length', 100, dots, { left: 50, width: 0 }],
  ])('%s', (_label, value, scale, expected) => {
    const mark = rankingMark(value, scale)
    expect(mark.left).toBeCloseTo(expected.left, 6)
    expect(mark.width).toBeCloseTo(expected.width, 6)
  })
})
