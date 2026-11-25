import { describe, expect, it } from 'vitest'
import { summarizePlot, summarizeRanking } from './viewSummary'

const fmt = (v: number) => String(Math.round(v))

describe('text equivalents state measure, year, extremes and coverage (D89)', () => {
  it.each<[string, Parameters<typeof summarizeRanking>[0], string]>([
    [
      'a full ranking',
      { measure: 'Crime per 100,000 residents', year: 2012, values: [{ name: 'Colombo', value: 471 }, { name: 'Nuwara Eliya', value: 117 }, { name: 'Kandy', value: 216 }], expected: 3, noun: 'districts', format: fmt },
      'Crime per 100,000 residents, 2012: highest Colombo 471, lowest Nuwara Eliya 117, median 216; 3 of 3 districts.',
    ],
    [
      'missing regions are counted',
      { measure: 'Unemployment, %', year: 2020, values: [{ name: 'Jaffna', value: 6 }, { name: 'Galle', value: 4 }], expected: 25, noun: 'districts', format: fmt },
      'Unemployment, %, 2020: highest Jaffna 6, lowest Galle 4, median 5; 2 of 25 districts.',
    ],
    [
      'ties at the top are named together',
      { measure: 'Banks', year: 2020, values: [{ name: 'A', value: 9 }, { name: 'B', value: 9 }, { name: 'C', value: 1 }], expected: 3, noun: 'districts', format: fmt },
      'Banks, 2020: highest A, B 9, lowest C 1, median 9; 3 of 3 districts.',
    ],
    [
      'no values',
      { measure: 'GDP per resident', year: 1990, values: [], expected: 9, noun: 'provinces', format: fmt },
      'GDP per resident, 1990: no values; 0 of 9 provinces.',
    ],
  ])('ranking: %s', (_label, input, expected) => {
    expect(summarizeRanking(input)).toBe(expected)
  })

  it.each<[string, Parameters<typeof summarizePlot>[0], string]>([
    [
      'direction and endpoints per series',
      { measure: 'Density, persons per km²', window: [1871, 2024], selectedCount: 2, format: fmt, series: [
        { name: 'Colombo', first: { year: 1871, value: 640 }, last: { year: 2024, value: 3510 } },
        { name: 'Mannar', first: { year: 1871, value: 30 }, last: { year: 2024, value: 20 } },
      ] },
      'Density, persons per km², 1871–2024, 2 series: Colombo rose from 640 (1871) to 3510 (2024); Mannar fell from 30 (1871) to 20 (2024).',
    ],
    [
      'series left out past the cap are counted',
      { measure: 'Count', window: [2000, 2010], selectedCount: 8, format: fmt, limit: 1, series: [
        { name: 'A', first: { year: 2000, value: 1 }, last: { year: 2010, value: 1 } },
        { name: 'B', first: { year: 2005, value: 2 }, last: { year: 2005, value: 2 } },
      ] },
      'Count, 2000–2010, 2 of 8 selected series drawn: A held from 1 (2000) to 1 (2010); and 1 more.',
    ],
    [
      'nothing in the window',
      { measure: 'Count', window: [2000, 2001], selectedCount: 1, format: fmt, series: [{ name: 'A', first: null, last: null }] },
      'Count, 2000–2001: no values in this window.',
    ],
  ])('plot: %s', (_label, input, expected) => {
    expect(summarizePlot(input)).toBe(expected)
  })
})
