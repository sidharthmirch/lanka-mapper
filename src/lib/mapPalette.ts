/**
 * Class colours for the choropleth (digest R6, R7; D24–D28). Every colour is a
 * published ColorBrewer stop; nothing is interpolated or hand-mixed.
 *
 * - Sequential: for k classes, the scheme's published (k+1)-class set without
 *   its palest stop, so the lowest class stays clear of the map ground and the
 *   no-data hatch. Light theme: light to dark. Dark theme: the same stops dark
 *   to light, so "more" is still the end with the most contrast (R6.1).
 * - Diverging (only with a declared midpoint): ColorBrewer BrBG, teal below and
 *   brown above, the published neutral in the middle. Unequal arms take the
 *   symmetric set for the longer arm, so the same shade means the same distance
 *   from the midpoint on either side. It separates on the blue–yellow axis, so
 *   it survives deuteranopia and protanopia (never red ↔ green).
 * - No data is never a palette colour (hatched neutral; see NO_DATA_STYLE).
 */
import type { ClassSide } from './classify'
import { THEME_TOKENS } from './themeTokens'
import type { SequentialScheme } from './uiThemePresets'

interface Lab { L: number; a: number; b: number }

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

export function hexToOklab(hex: string): Lab {
  const [r, g, b] = hexToRgb(hex).map(toLinear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  }
}

/** OKLab distance between two colours (≈ 0.02 is a just-noticeable difference). */
export function oklabDistance(x: string, y: string): number {
  const p = hexToOklab(x)
  const q = hexToOklab(y)
  return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b)
}

/** k sequential class colours, lowest first, from published stops. */
function sequentialClassColors(scheme: SequentialScheme, k: number, dark: boolean): string[] {
  if (k <= 1) return [scheme.classes[3][1]]
  const published = scheme.classes[k + 1]
  const stops = published ? published.slice(1) : [...scheme.classes[Math.min(k, 9)]]
  return dark ? [...stops].reverse() : [...stops]
}

/** ColorBrewer BrBG by class count (3–11), brown to teal, as published. */
export const BRBG: Record<number, readonly string[]> = {
  3: ['#d8b365', '#f5f5f5', '#5ab4ac'],
  4: ['#a6611a', '#dfc27d', '#80cdc1', '#018571'],
  5: ['#a6611a', '#dfc27d', '#f5f5f5', '#80cdc1', '#018571'],
  6: ['#8c510a', '#d8b365', '#f6e8c3', '#c7eae5', '#5ab4ac', '#01665e'],
  7: ['#8c510a', '#d8b365', '#f6e8c3', '#f5f5f5', '#c7eae5', '#5ab4ac', '#01665e'],
  8: ['#8c510a', '#bf812d', '#dfc27d', '#f6e8c3', '#c7eae5', '#80cdc1', '#35978f', '#01665e'],
  9: ['#8c510a', '#bf812d', '#dfc27d', '#f6e8c3', '#f5f5f5', '#c7eae5', '#80cdc1', '#35978f', '#01665e'],
  10: ['#543005', '#8c510a', '#bf812d', '#dfc27d', '#f6e8c3', '#c7eae5', '#80cdc1', '#35978f', '#01665e', '#003c30'],
  11: ['#543005', '#8c510a', '#bf812d', '#dfc27d', '#f6e8c3', '#f5f5f5', '#c7eae5', '#80cdc1', '#35978f', '#01665e', '#003c30'],
}

export const DIVERGING_NEUTRAL = '#f5f5f5'

/** Diverging class colours from the classes' sides of the midpoint (teal below, brown above). */
function divergingClassColors(sides: readonly ClassSide[]): string[] {
  const below = sides.filter((s) => s === 'below').length
  const above = sides.filter((s) => s === 'above').length
  const arm = Math.min(5, Math.max(below, above, 1))
  const n = 2 * arm + (sides.includes('neutral') ? 1 : 0)
  // Teal first: below the midpoint is the teal arm.
  const full = n >= 3 ? [...BRBG[n]].reverse() : [BRBG[3][2], BRBG[3][0]]
  return sides.map((side, i) => {
    if (side === 'neutral') return DIVERGING_NEUTRAL
    if (side === 'below') {
      const j = below - i // classes run low → high; the one next to the midpoint is j = 1
      return full[arm - j]
    }
    const j = i - (sides.length - above) + 1
    return full[full.length - arm + j - 1]
  })
}

/** Class colours for a classification: diverging when it has sides, else sequential. */
export function classColors(
  c: { k: number; sides?: readonly ClassSide[] },
  scheme: SequentialScheme,
  dark: boolean,
): string[] {
  return c.sides && c.sides.length === c.k ? divergingClassColors(c.sides) : sequentialClassColors(scheme, c.k, dark)
}

const T = THEME_TOKENS

/** No-data fill + hatch + stroke. Never a palette colour. */
export const NO_DATA_STYLE = {
  dark: { fill: T.dark.noData, hatch: T.dark.noDataHatch, stroke: T.dark.noDataStroke },
  light: { fill: T.light.noData, hatch: T.light.noDataHatch, stroke: T.light.noDataStroke },
} as const

/** Neutral base polygons under proportional symbols (R1.2). */
export const NEUTRAL_BASE = {
  dark: { fill: T.dark.baseFill, stroke: T.dark.baseStroke },
  light: { fill: T.light.baseFill, stroke: T.light.baseStroke },
} as const

/** Proportional symbol fill + outline (R8.4). */
export const SYMBOL_STYLE = {
  dark: { fill: '#f768a1', stroke: '#fcc5c0', opacity: 0.62 },
  light: { fill: '#c51b8a', stroke: '#7a0177', opacity: 0.55 },
  /** Totals overlaid on a rate choropleth: neutral so they do not read as another class. */
  overlayDark: { fill: T.dark.ink, stroke: T.dark.ground, opacity: 0.5 },
  overlayLight: { fill: T.light.ink, stroke: T.light.surface, opacity: 0.42 },
} as const

/** CSS background for a hatched no-data swatch (legend). */
export function noDataSwatchCss(dark: boolean): string {
  const s = dark ? NO_DATA_STYLE.dark : NO_DATA_STYLE.light
  return `repeating-linear-gradient(135deg, ${s.hatch} 0 1.5px, ${s.fill} 1.5px 5px)`
}
