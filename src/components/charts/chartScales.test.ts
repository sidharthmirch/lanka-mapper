import { describe, expect, it } from 'vitest'
import { seriesPath } from './chartScales'

describe('a plotted line breaks where a value is missing and never bridges the gap (D17)', () => {
  const years = [2000, 2001, 2002, 2003, 2004]
  it.each<[string, Record<number, number | null>, number]>([
    ['every year observed: one stroke', { 2000: 1, 2001: 2, 2002: 3, 2003: 4, 2004: 5 }, 1],
    ['one missing year: two strokes', { 2000: 1, 2001: 2, 2003: 4, 2004: 5 }, 2],
    ['null and NaN are gaps, not zero', { 2000: 1, 2001: null, 2002: 3, 2003: Number.NaN, 2004: 5 }, 3],
    ['nothing observed: no path', {}, 0],
  ])('%s', (_label, values, strokes) => {
    const d = seriesPath(years, (y) => values[y], (y) => y, (v) => v)
    expect(d.split('M').length - 1).toBe(strokes)
  })
})
