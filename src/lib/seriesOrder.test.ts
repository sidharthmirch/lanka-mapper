import { describe, expect, it } from 'vitest'
import { defaultPlotSeries, orderSeriesByMagnitude } from './seriesOrder'

describe('defaultPlotSeries', () => {
  // Per 10,000 residents: the most populous districts are not the highest rates.
  const rates = {
    Colombo: { 2020: 4 },
    Gampaha: { 2020: 5 },
    Mullaitivu: { 2020: 30 },
    Mannar: { 2020: 25 },
    Kilinochchi: { 2020: 20 },
    Vavuniya: { 2020: 15 },
  }
  it.each([
    { focus: [], want: ['Mullaitivu', 'Mannar', 'Kilinochchi', 'Vavuniya'] },
    { focus: ['colombo', null], want: ['Mullaitivu', 'Mannar', 'Kilinochchi', 'Vavuniya', 'Colombo'] },
    { focus: ['Mannar', 'Nowhere'], want: ['Mullaitivu', 'Mannar', 'Kilinochchi', 'Vavuniya'] },
  ])('opens on the four largest drawn values, then the focus regions ($focus)', ({ focus, want }) => {
    expect(defaultPlotSeries(rates, focus)).toEqual(want)
  })
})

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
