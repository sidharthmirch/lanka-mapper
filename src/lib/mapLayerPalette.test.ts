import { describe, expect, it } from 'vitest'
import { basinPart, gridPart, PLANT_CATEGORIES, PLANT_RIM, plantCategory } from './mapLayerPalette'
import { classColors } from './mapPalette'
import { GRADIENT_PRESETS } from './uiThemePresets'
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

describe('a plant never melts into the region under it (D28): halo or keyline stands out from every class', () => {
  const schemes = GRADIENT_PRESETS.flatMap((g) => (['light', 'dark'] as const).map((theme) => [g.id, theme] as const))
  it.each(schemes)('%s, %s theme', (id, theme) => {
    const rim = PLANT_RIM[theme]
    const scheme = GRADIENT_PRESETS.find((g) => g.id === id)!
    for (const k of [2, 3, 4, 5, 6]) {
      for (const fill of classColors({ k }, scheme)) {
        expect(Math.max(deltaE2000(simulate(rim.halo, 'normal'), simulate(fill, 'normal')), deltaE2000(simulate(rim.keyline, 'normal'), simulate(fill, 'normal'))), fill).toBeGreaterThanOrEqual(20)
      }
    }
  })
})

describe('every basin and grid line belongs to exactly one switchable part', () => {
  it.each<[string, () => string, string]>([
    ['the 12th largest basin is large', () => basinPart(12), 'basin:large'],
    ['the 13th is medium', () => basinPart(13), 'basin:medium'],
    ['the 30th is medium', () => basinPart(30), 'basin:medium'],
    ['the 31st is small', () => basinPart(31), 'basin:small'],
    ['220 kV', () => gridPart(220), 'grid:220'],
    ['132 kV', () => gridPart(132), 'grid:132'],
    ['33 kV is lower', () => gridPart(33), 'grid:lower'],
    ['no recorded voltage is lower', () => gridPart(null), 'grid:lower'],
  ])('%s', (_label, part, expected) => {
    expect(part()).toBe(expected)
  })
})
