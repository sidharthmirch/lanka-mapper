import { describe, expect, it } from 'vitest'
import { changeColor, changeScaleMax } from './changeTone'
import { contrastRatio } from './seriesPalette'
import { THEME_TOKENS } from './themeTokens'

describe('change colour: grey at zero, red down, green up, full colour at the scale', () => {
  it.each<[number, number, string]>([
    [0, 10, 'var(--ink-3)'],
    [5, 10, 'color-mix(in oklab, var(--up) 50%, var(--ink-3))'],
    [-5, 10, 'color-mix(in oklab, var(--down) 50%, var(--ink-3))'],
    [40, 10, 'color-mix(in oklab, var(--up) 100%, var(--ink-3))'],
    [3, 0, 'var(--ink-3)'],
  ])('%d against %d', (change, max, color) => {
    expect(changeColor(change, max)).toBe(color)
  })

  it('takes the scale from the 90th percentile, so an outlier does not grey the rest', () => {
    expect(changeScaleMax([1, -2, 3, 4, 5, 6, 7, 8, 9, 10, -500])).toBe(10)
  })

  it.each(['light', 'dark'] as const)('both ends read as text on the %s surface', (theme) => {
    const t = THEME_TOKENS[theme]
    for (const c of [t.up, t.down]) expect(contrastRatio(c, t.surface)).toBeGreaterThanOrEqual(4.5)
  })
})
