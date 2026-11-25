import { describe, expect, it } from 'vitest'
import { orderSeriesByMagnitude } from './seriesOrder'

describe('orderSeriesByMagnitude', () => {
  it('orders by the latest-year value, largest first, without sorting the caller array', () => {
    const data = {
      Small: { 2020: 5, 2021: 8 },
      Big: { 2020: 100, 2021: 200 },
      Mid: { 2020: 50, 2021: 60 },
    }
    const names = Object.keys(data)

    expect(orderSeriesByMagnitude(data, names)).toEqual(['Big', 'Mid', 'Small'])
    expect(names).toEqual(['Small', 'Big', 'Mid'])
  })

  it('falls back to a series own latest value when it has no point in the global latest year', () => {
    const data = { A: { 2019: 10 }, B: { 2021: 5 } }

    expect(orderSeriesByMagnitude(data, ['B', 'A'])).toEqual(['A', 'B'])
  })

  it('breaks ties by name so legend order is stable across renders', () => {
    const data = { Bravo: { 2021: 10 }, Alpha: { 2021: 10 } }

    expect(orderSeriesByMagnitude(data, ['Bravo', 'Alpha'])).toEqual(['Alpha', 'Bravo'])
  })
})
