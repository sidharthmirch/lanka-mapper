import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { canonicalNuuuwanOrder, seriesFrequency } from '../lib/nuuuwan.mjs'

const s = (sub, data) => ({ source_id: 'cbsl', category: 'BOP', sub_category: sub, scale: 'Millions', cleaned_data: data })
const annual = s('Overall Balance', { 1994: 1, 1995: 2 })
const quarterly = s('Overall Balance', { '1994-03': 0.2, '1994-06': 0.3 })
const monthly = s('Overall Balance', { '1994-01': 0.1 })
const capital = s('Capital Account', { 2020: 5 })

describe('nuuuwan snapshot order', () => {
  it('classifies a series by its period keys', () => {
    const cases = [
      [{ 2020: 1, 2021: 2 }, 'A'],
      [{ '2020-03': 1, '2020-12': 2 }, 'Q'],
      [{ '2020-01': 1, '2020-02': 2 }, 'M'],
    ]
    for (const [data, expected] of cases) assert.equal(seriesFrequency({ cleaned_data: data }), expected, JSON.stringify(data))
  })

  it('gives every upstream ordering of the same rows one order', () => {
    const expected = [capital, annual, quarterly, monthly]
    const orderings = [
      [annual, quarterly, monthly, capital],
      [monthly, capital, quarterly, annual],
      [quarterly, annual, capital, monthly],
    ]
    for (const rows of orderings) assert.deepEqual(canonicalNuuuwanOrder(rows), expected)
  })
})
