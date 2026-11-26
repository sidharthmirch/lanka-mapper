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

describe('lens in the URL', () => {
  // One rule: a chosen lens round-trips on the Plots tab only; automatic (null) and unknown values never appear.
  it.each<[string, string | null, 'plots' | 'map', string | undefined]>([
    ['a chosen lens on Plots', 'heatmap', 'plots', 'heatmap'],
    ['automatic is omitted', null, 'plots', undefined],
    ['not written off the Plots tab', 'heatmap', 'map', undefined],
  ])('%s', (_label, lens, tab, expected) => {
    const search = buildUrlSearch({ ...slice, tab, norm: 'auto', lens: lens as never })
    expect(readUrlState(search).lens).toBe(expected)
  })

  it('drops an unknown lens', () => {
    expect(readUrlState('?dataset=x&tab=plots&lens=pie').lens).toBeUndefined()
  })
})

describe('base year in the URL', () => {
  // One rule: a chosen base round-trips; the previous-observation default never appears; a malformed one is dropped.
  it.each<[string, number | null, number | undefined]>([
    ['a chosen year', 1871, 1871],
    ['previous observation is the default', null, undefined],
  ])('%s', (_label, base, expected) => {
    const search = buildUrlSearch({ ...slice, norm: 'auto', base })
    expect(readUrlState(search).base).toBe(expected)
  })

  it('drops a malformed base', () => {
    expect(readUrlState('?dataset=x&base=abc').base).toBeUndefined()
  })
})
