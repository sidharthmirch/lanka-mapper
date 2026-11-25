import { describe, expect, it } from 'vitest'
import { buildUrlSearch, readUrlState } from './useUrlSync'

const slice = { dataset: 'crime-by-district', metric: null, defaultMetric: 'Value', year: 2012, region: null, tab: 'map' as const }

describe('norm in the URL', () => {
  // One rule: a chosen "Show as" survives a round trip, 'auto' never appears, and an unknown value is dropped.
  it.each<[string, string, string | undefined]>([
    ['a rate', 'per-1000', 'per-1000'],
    ['total', 'total', 'total'],
    ['auto is the default', 'auto', undefined],
  ])('%s', (_label, norm, expected) => {
    const search = buildUrlSearch({ ...slice, norm: norm as never })
    expect(search.includes('norm=')).toBe(expected !== undefined)
    expect(readUrlState(search).norm).toBe(expected)
  })

  it('drops an unknown norm', () => {
    expect(readUrlState('?dataset=x&norm=per-7').norm).toBeUndefined()
  })
})
