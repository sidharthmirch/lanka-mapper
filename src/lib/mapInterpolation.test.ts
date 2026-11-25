import { describe, expect, it } from 'vitest'
import { buildMapDataInterpolated } from './mapInterpolation'

describe('buildMapDataInterpolated', () => {
  it('interpolates each district between the two endpoint years', () => {
    const series = {
      Colombo: { 2020: 100, 2021: 200 },
      Galle: { 2020: 0, 2021: 80 },
    }

    expect(buildMapDataInterpolated(series, 2020, 2021, 0.5, 'district')).toEqual([
      { name: 'Colombo', district: 'Colombo', value: 150 },
      { name: 'Galle', district: 'Galle', value: 40 },
    ])
  })

  // Province rows are painted onto district polygons; originalName is how
  // coloring, tooltips and rankings find the province again.
  it('expands each province onto its districts and skips unknown provinces', () => {
    const series = {
      'Western Province': { 2020: 100, 2021: 200 },
      'Not A Province': { 2020: 10, 2021: 20 },
    }

    expect(buildMapDataInterpolated(series, 2020, 2021, 0.5, 'province')).toEqual(
      ['Colombo', 'Gampaha', 'Kalutara'].map((district) => ({
        name: district,
        district,
        value: 150,
        originalName: 'Western Province',
      })),
    )
  })

  // A real 0 is a value. Playback must keep it painted, or regions blink out
  // of the map whenever a segment starts or ends at zero.
  it.each([
    ['district', 'Colombo', 1],
    ['province', 'Western Province', 3],
  ] as const)('keeps zero-valued %s rows during playback', (level, name, rowCount) => {
    const rows = buildMapDataInterpolated({ [name]: { 2020: 0, 2021: 0 } }, 2020, 2021, 0.5, level)

    expect(rows.map((row) => row.value)).toEqual(Array(rowCount).fill(0))
  })

  // A year the source did not report is "no data", not 0: playback must not
  // fade a region toward zero, nor paint it before its first observation.
  it.each([
    ['observed both years', { 1971: 100, 1981: 300 }, 0.5, 200],
    ['first reported at y1, mid-segment', { 1981: 300 }, 0.5, undefined],
    ['first reported at y1, at y1', { 1981: 300 }, 1, 300],
    ['last reported at y0, at y0', { 1971: 100 }, 0, 100],
    ['last reported at y0, mid-segment', { 1971: 100 }, 0.25, undefined],
  ] as const)('%s', (_label, values, t, expected) => {
    const rows = buildMapDataInterpolated({ Gampaha: values }, 1971, 1981, t, 'district')

    expect(rows.find((row) => row.name === 'Gampaha')?.value).toBe(expected)
  })
})
