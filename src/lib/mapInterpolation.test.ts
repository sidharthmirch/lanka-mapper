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

  // The static year path drops value <= 0. Playback must not, or regions blink
  // out of the map whenever a segment starts or ends at zero.
  it.each([
    ['district', 'Colombo', 1],
    ['province', 'Western Province', 3],
  ] as const)('keeps zero-valued %s rows during playback', (level, name, rowCount) => {
    const rows = buildMapDataInterpolated({ [name]: { 2020: 0, 2021: 0 } }, 2020, 2021, 0.5, level)

    expect(rows.map((row) => row.value)).toEqual(Array(rowCount).fill(0))
  })
})
