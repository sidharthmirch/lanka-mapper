import { describe, expect, it } from 'vitest'
import { GRADIENT_PRESETS } from './uiThemePresets'
import { classColors, DIVERGING, hexToOklab, NO_DATA_STYLE, oklabDistance } from './mapPalette'
import type { ClassSide } from './classify'

const BACKGROUND = { dark: '#0f1311', light: '#f4f0e8' }

describe('class palettes', () => {
  // Rule R6.4: neighbouring classes stay distinguishable, for every preset, k and register.
  it.each(GRADIENT_PRESETS.flatMap((g) => [2, 3, 4, 5, 6].flatMap((k) => [true, false].map((dark) => [g.id, k, dark] as const))))(
    'sequential %s k=%i dark=%s separates adjacent classes',
    (id, k, dark) => {
      const ramp = GRADIENT_PRESETS.find((g) => g.id === id)!.colors
      const colors = classColors({ k }, ramp, dark)
      expect(colors).toHaveLength(k)
      for (let i = 1; i < k; i++) expect(oklabDistance(colors[i - 1], colors[i])).toBeGreaterThan(0.045)
    },
  )

  // Rule R6.1: "more" is the end with the most contrast against the background, in both registers.
  it.each([true, false])('dark=%s puts the top class furthest from the background', (dark) => {
    const colors = classColors({ k: 5 }, GRADIENT_PRESETS[0].colors, dark)
    const bg = dark ? BACKGROUND.dark : BACKGROUND.light
    expect(oklabDistance(colors[4], bg)).toBeGreaterThan(oklabDistance(colors[0], bg))
  })

  // Rule R6.2 / R6.4: diverging arms differ in hue on the blue–yellow axis, symmetric in step, and the
  // classes either side of the midpoint are tinted (not the neutral).
  it.each<[ClassSide[], boolean]>([
    [['below', 'below', 'above', 'above'], true],
    [['below', 'below', 'neutral', 'above', 'above'], false],
    [['below', 'above', 'above', 'above'], true],
  ])('diverging %j dark=%s', (sides, dark) => {
    const colors = classColors({ k: sides.length, sides }, GRADIENT_PRESETS[0].colors, dark)
    const neutral = hexToOklab(dark ? DIVERGING.dark.neutral : DIVERGING.light.neutral).b
    sides.forEach((side, i) => {
      const lab = hexToOklab(colors[i])
      if (side === 'below') expect(lab.b).toBeLessThan(neutral - 0.005) // teal: towards blue
      if (side === 'above') expect(lab.b).toBeGreaterThan(neutral + 0.005) // amber: towards yellow
    })
    for (let i = 1; i < colors.length; i++) expect(oklabDistance(colors[i - 1], colors[i])).toBeGreaterThan(0.045)
  })

  // Rule R7.1: no-data never resolves to a palette colour.
  it.each([true, false])('dark=%s no-data fill is not a class colour', (dark) => {
    const nd = dark ? NO_DATA_STYLE.dark.fill : NO_DATA_STYLE.light.fill
    for (const g of GRADIENT_PRESETS) {
      for (const colour of classColors({ k: 5 }, g.colors, dark)) expect(oklabDistance(colour, nd)).toBeGreaterThan(0.02)
    }
  })
})
