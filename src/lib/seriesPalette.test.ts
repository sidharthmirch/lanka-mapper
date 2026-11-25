import { describe, expect, it } from 'vitest'
import {
  assignSeriesColors,
  contrastRatio,
  deltaE2000,
  hexToRgb,
  minPairDistance,
  SERIES_MUTED,
  SERIES_PALETTE_DARK,
  SERIES_PALETTE_LIGHT,
  SERIES_REFERENCE,
  simulate,
  type Vision,
} from './seriesPalette'
import { THEME_TOKENS } from './themeTokens'

// Plate and rail carry meaning in every view, so a line must not be confused with them under any
// vision. Link and warning colours are text roles marked by form (underline, icon), so they only
// need to differ for normal vision.
const shell = (t: (typeof THEME_TOKENS)['light']) => [t.plate, t.rail]
const textRoles = (t: (typeof THEME_TOKENS)['light']) => [t.link, t.warn]
const THEMES = [
  { name: 'dark', palette: SERIES_PALETTE_DARK, surface: THEME_TOKENS.dark.surface, shell: shell(THEME_TOKENS.dark), text: textRoles(THEME_TOKENS.dark), muted: SERIES_MUTED.dark, ref: SERIES_REFERENCE.dark },
  { name: 'light', palette: SERIES_PALETTE_LIGHT, surface: THEME_TOKENS.light.surface, shell: shell(THEME_TOKENS.light), text: textRoles(THEME_TOKENS.light), muted: SERIES_MUTED.light, ref: SERIES_REFERENCE.light },
] as const

describe('series palette is distinguishable and readable (D26–D29, D31; R6.4)', () => {
  const VISIONS: Vision[] = ['normal', 'deuteranope', 'protanope', 'tritanope']
  it.each(THEMES.flatMap((t) => VISIONS.map((v) => [t.name, v, t] as const)))('%s theme, %s vision', (_name, vision, theme) => {
    // Every pair of hues stays apart (full-severity simulation is the worst case;
    // names on chips, tooltips and end labels carry the rest, D27); a hue never
    // collapses into a shell colour, the muted grey or the year marker.
    expect(minPairDistance(theme.palette, vision).distance).toBeGreaterThanOrEqual(vision === 'normal' ? 12 : 7.5)
    for (const c of theme.palette) {
      for (const s of theme.shell) expect(deltaE2000(simulate(c, vision), simulate(s, vision))).toBeGreaterThanOrEqual(vision === 'normal' ? 12 : 5)
      if (vision === 'normal') for (const s of theme.text) expect(deltaE2000(hexToRgb(c), hexToRgb(s))).toBeGreaterThanOrEqual(10)
      expect(deltaE2000(simulate(c, vision), simulate(theme.muted, vision))).toBeGreaterThanOrEqual(8)
      expect(deltaE2000(simulate(c, vision), simulate(theme.ref, vision))).toBeGreaterThanOrEqual(8)
    }
    if (vision === 'normal') {
      for (const c of [...theme.palette, theme.ref]) expect(contrastRatio(c, theme.surface)).toBeGreaterThanOrEqual(3)
    }
  })

  it('simulation is sane: grey stays grey', () => {
    expect(deltaE2000(simulate('#808080', 'tritanope'), hexToRgb('#808080'))).toBeLessThan(1)
  })
})

describe('series colours never repeat; selected series are always coloured, in the strongest hues (D4, D57)', () => {
  const palette = ['a', 'b', 'c']
  it.each<[string, string[], string[], Record<string, string>]>([
    ['fewer series than hues', ['X', 'Y'], [], { X: 'a', Y: 'b' }],
    ['more series than hues: the rest go uncoloured', ['A', 'B', 'C', 'D', 'E'], [], { A: 'a', B: 'b', C: 'c' }],
    ['a selected series past the cap takes the first hue and the last slot', ['A', 'B', 'C', 'D', 'E'], ['E'], { E: 'a', A: 'b', B: 'c' }],
    ['two priority series, in priority order', ['A', 'B', 'C', 'D', 'E'], ['D', 'B'], { D: 'a', B: 'b', A: 'c' }],
    ['a priority name not in the plot is ignored', ['A', 'B'], ['Z'], { A: 'a', B: 'b' }],
  ])('%s', (_label, ordered, priority, expected) => {
    const colors = assignSeriesColors(ordered, palette, priority)
    expect(Object.fromEntries(colors)).toEqual(expected)
    expect(new Set(colors.values()).size).toBe(colors.size)
  })
})
