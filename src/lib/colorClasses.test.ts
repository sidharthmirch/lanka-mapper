import { describe, expect, it } from 'vitest'
import { classOf, resolveClassing } from './colorClasses'

// Provincial GDP 2011 (Rs Mn): Western is ~7× the median province.
const provinceGdp = [644160, 2905160, 375289, 241199, 300043, 652135, 406566, 726996, 292463]
// Census 2012 by district: spread, largest ~3× the median.
const districtPopulation = [
  2324349, 2304833, 1221948, 1375382, 484531, 711644, 1063334, 814048, 599903, 583882, 99570, 172115, 92238,
  113510, 526567, 649402, 379541, 1618465, 762396, 860575, 406088, 815405, 451058, 1088007, 840648,
]

describe('resolveClassing', () => {
  it.each([
    ['skewed provincial GDP', provinceGdp, 'auto', 'quantile'],
    ['evenly spread district population', districtPopulation, 'auto', 'linear'],
    ['an explicit override to linear', provinceGdp, 'linear', 'linear'],
    ['an explicit override to quantile', districtPopulation, 'quantile', 'quantile'],
  ] as const)('%s → %s', (_label, values, mode, expected) => {
    expect(resolveClassing(values, mode).mode).toBe(expected)
  })

  it('puts every value in a non-empty class, in order, with Western alone at the top', () => {
    const classing = resolveClassing(provinceGdp, 'auto')
    expect(classing.classes.every((c) => c.count > 0)).toBe(true)
    expect(classing.classes.reduce((n, c) => n + c.count, 0)).toBe(provinceGdp.length)
    for (let i = 1; i < classing.classes.length; i++) {
      expect(classing.classes[i].min).toBeGreaterThan(classing.classes[i - 1].max)
    }
    expect(classOf(2905160, classing.breaks)).toBe(classing.classes.length - 1)
    // The other eight provinces spread over several classes instead of one.
    const others = new Set(provinceGdp.filter((v) => v !== 2905160).map((v) => classOf(v, classing.breaks)))
    expect(others.size).toBeGreaterThanOrEqual(4)
  })
})
