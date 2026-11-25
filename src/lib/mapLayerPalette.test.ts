import { describe, expect, it } from 'vitest'
import { PLANT_CATEGORIES, plantCategory } from './mapLayerPalette'
import { deltaE2000, minPairDistance, simulate, type Vision } from './seriesPalette'
import { THEME_TOKENS } from './themeTokens'

const colors = PLANT_CATEGORIES.map((c) => c.color)

describe('plant palette (D26–D28, D31)', () => {
  // Every pair stays apart, and no class can be read as the plate or rail colour.
  it.each<[Vision, number]>([['normal', 15], ['deuteranope', 8], ['protanope', 8], ['tritanope', 8]])('%s vision', (vision, min) => {
    expect(minPairDistance(colors, vision).distance).toBeGreaterThanOrEqual(min)
    for (const c of colors) {
      for (const shell of [THEME_TOKENS.light.plate, THEME_TOKENS.light.rail, THEME_TOKENS.dark.rail]) {
        expect(deltaE2000(simulate(c, vision), simulate(shell, vision))).toBeGreaterThanOrEqual(vision === 'normal' ? 12 : 5)
      }
    }
  })
})

describe('segments map to one category', () => {
  it.each([['hydro', 'hydro'], ['dendro', 'biomass'], ['coal', 'fossil'], ['oil', 'fossil'], ['tidal', 'other'], [undefined, 'other']])('%s → %s', (segment, id) => {
    expect(plantCategory(segment).id).toBe(id)
  })
})
