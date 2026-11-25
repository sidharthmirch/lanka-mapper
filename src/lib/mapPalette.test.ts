import { describe, expect, it } from 'vitest'
import { GRADIENT_PRESETS, type SequentialScheme } from './uiThemePresets'
import { BRBG, classColors, DIVERGING_NEUTRAL, hexToOklab, NO_DATA_STYLE, oklabDistance } from './mapPalette'
import { contrastRatio, deltaE2000, simulate, type Vision } from './seriesPalette'
import { THEME_TOKENS } from './themeTokens'
import type { ClassSide } from './classify'

const REGISTERS = [true, false] as const
const KS = [2, 3, 4, 5, 6] as const
const CVD: Vision[] = ['deuteranope', 'protanope', 'tritanope']
const tokens = (dark: boolean) => (dark ? THEME_TOKENS.dark : THEME_TOKENS.light)
const scheme = (id: string) => GRADIENT_PRESETS.find((g) => g.id === id) as SequentialScheme
const cases = GRADIENT_PRESETS.flatMap((g) => KS.flatMap((k) => REGISTERS.map((dark) => [g.id, k, dark] as const)))
const colorsFor = (id: string, k: number, dark: boolean) => classColors({ k }, scheme(id), dark)
const dE = (a: string, b: string, v: Vision = 'normal') => deltaE2000(simulate(a, v), simulate(b, v))
const published = (stops: Record<number, readonly string[]>) => new Set(Object.values(stops).flat())

describe('sequential class palettes (D24–D28, R6.1, R6.4)', () => {
  it.each(cases)('%s k=%i dark=%s uses only published ColorBrewer stops', (id, k, dark) => {
    const stops = published(scheme(id).classes)
    for (const c of colorsFor(id, k, dark)) expect(stops.has(c)).toBe(true)
  })

  // Lightness is monotonic: light to dark on the light ground, dark to light on the dark ground.
  it.each(cases)('%s k=%i dark=%s is lightness-ordered', (id, k, dark) => {
    const L = colorsFor(id, k, dark).map((c) => hexToOklab(c).L)
    for (let i = 1; i < k; i++) {
      if (dark) expect(L[i]).toBeGreaterThan(L[i - 1] + 0.04)
      else expect(L[i]).toBeLessThan(L[i - 1] - 0.04)
    }
  })

  it.each(cases)('%s k=%i dark=%s separates adjacent classes for normal and simulated vision', (id, k, dark) => {
    const colors = colorsFor(id, k, dark)
    for (let i = 1; i < k; i++) {
      expect(dE(colors[i - 1], colors[i])).toBeGreaterThanOrEqual(7)
      for (const v of CVD) expect(dE(colors[i - 1], colors[i], v)).toBeGreaterThanOrEqual(5)
    }
  })

  // R7.1 / R6.1: class 1 stands apart from the map ground and the no-data hatch, and the top class
  // is the one furthest from the ground.
  it.each(cases)('%s k=%i dark=%s keeps class 1 off the ground and the no-data fill', (id, k, dark) => {
    const t = tokens(dark)
    const nd = dark ? NO_DATA_STYLE.dark : NO_DATA_STYLE.light
    const colors = colorsFor(id, k, dark)
    for (const bg of [t.sea, t.ground, nd.fill, nd.hatch]) expect(dE(colors[0], bg)).toBeGreaterThanOrEqual(8)
    expect(oklabDistance(colors[k - 1], t.sea)).toBeGreaterThan(oklabDistance(colors[0], t.sea))
  })

  // D31: no class colour can be read as the rail blue or the plate yellow; warning and link colours are
  // text roles marked by form (icon, underline), so they need a smaller margin.
  it.each(GRADIENT_PRESETS.flatMap((g) => REGISTERS.map((dark) => [g.id, dark] as const)))('%s dark=%s keeps clear of shell colours', (id, dark) => {
    const t = tokens(dark)
    for (const k of KS) {
      for (const c of colorsFor(id, k, dark)) {
        for (const shell of [t.rail, t.plate]) expect(dE(c, shell)).toBeGreaterThanOrEqual(12)
        for (const text of [t.warn, t.link]) expect(dE(c, text)).toBeGreaterThanOrEqual(10)
      }
    }
  })
})

describe('diverging class palettes (D24, D28, R6.2)', () => {
  const BRBG_STOPS = published(BRBG)
  it.each<[ClassSide[], boolean]>([
    [['below', 'below', 'above', 'above'], true],
    [['below', 'below', 'neutral', 'above', 'above'], false],
    [['below', 'above', 'above', 'above'], true],
    [['below', 'below', 'below', 'neutral', 'above', 'above'], false],
    [['below', 'above'], false],
  ])('%j dark=%s', (sides, dark) => {
    const colors = classColors({ k: sides.length, sides }, GRADIENT_PRESETS[0], dark)
    for (const c of colors) expect(BRBG_STOPS.has(c)).toBe(true)
    // The arms sit apart on the blue–yellow axis, which survives red–green deficiency.
    const b = (side: ClassSide) => colors.filter((_, i) => sides[i] === side).map((c) => hexToOklab(c).b)
    expect(Math.max(...b('below'))).toBeLessThan(Math.min(...b('above')) - 0.02)
    sides.forEach((side, i) => {
      if (side === 'neutral') expect(colors[i]).toBe(DIVERGING_NEUTRAL)
      else expect(oklabDistance(colors[i], DIVERGING_NEUTRAL)).toBeGreaterThan(0.03)
    })
    // The steps next to the neutral are BrBG's palest by design; the legend's labels carry them (D27).
    for (let i = 1; i < colors.length; i++) {
      for (const v of CVD) expect(dE(colors[i - 1], colors[i], v)).toBeGreaterThanOrEqual(3)
    }
    const t = tokens(dark)
    for (const c of colors) for (const shell of [t.rail, t.plate]) expect(dE(c, shell)).toBeGreaterThanOrEqual(12)
  })

  // Symmetric lightness: the same step from the midpoint is the same lightness on either arm.
  it.each([4, 5, 6])('k=%i steps are symmetric in lightness', (k) => {
    const neutral = k % 2 === 1
    const arm = Math.floor(k / 2)
    const sides: ClassSide[] = [...Array(arm).fill('below'), ...(neutral ? ['neutral'] : []), ...Array(arm).fill('above')]
    const L = classColors({ k, sides }, GRADIENT_PRESETS[0], false).map((c) => hexToOklab(c).L)
    for (let j = 0; j < arm; j++) expect(Math.abs(L[j] - L[k - 1 - j])).toBeLessThan(0.08)
  })
})

describe('shell contrast (D29, WCAG AA)', () => {
  it.each(REGISTERS)('dark=%s text pairs pass', (dark) => {
    const t = tokens(dark)
    const pairs: Array<[string, string, number]> = [
      [t.ink, t.ground, 4.5], [t.ink, t.surface, 4.5], [t.ink, t.fill, 4.5],
      [t.ink2, t.ground, 4.5], [t.ink2, t.surface, 4.5], [t.ink2, t.fill, 4.5],
      [t.ink3, t.ground, 4.5], [t.ink3, t.surface, 4.5], [t.ink3, t.fill, 4.5],
      [t.railInk, t.rail, 4.5], [t.railInk2, t.rail, 4.5], [t.railInk, t.railHover, 4.5], [t.railInk2, t.railHover, 4.5],
      [t.plateInk, t.plate, 4.5],
      [t.warn, t.ground, 4.5], [t.warn, t.surface, 4.5], [t.warn, t.warnFill, 4.5],
      [t.link, t.ground, 4.5], [t.link, t.surface, 4.5],
      [t.ruleStrong, t.surface, 3], [t.focus, t.surface, 3], [t.plateEdge, t.surface, 3],
      [t.ink, t.sea, 4.5],
    ]
    for (const [fg, bg, min] of pairs) expect(contrastRatio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min)
  })
})
