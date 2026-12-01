import { describe, expect, it } from 'vitest'
import { byDistrictOfProvince } from './regionNames'

describe('byDistrictOfProvince', () => {
  // A province dataset drawn on district polygons: each district shows its
  // province's row; a province without a row leaves its districts empty.
  const byDistrict = byDistrictOfProvince(new Map([['western province', 'W'], ['uva province', 'U']]))
  it.each<[string, string | undefined]>([
    ['colombo', 'W'],
    ['kalutara', 'W'],
    ['moneragala', 'U'],
    ['kandy', undefined],
  ])('%s', (district, expected) => {
    expect(byDistrict.get(district)).toBe(expected)
  })
})
