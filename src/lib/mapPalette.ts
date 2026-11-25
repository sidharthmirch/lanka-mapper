/**
 * Class colours for the choropleth (digest R6, R7).
 *
 * - Sequential: k colours sampled in OKLab from the active gradient preset.
 *   The presets are authored dim → luminous for the dark desk; in the light
 *   register the ramp is reversed so "more" is always the end with the most
 *   contrast against the background. The dimmest end is skipped a little so
 *   the lowest class never sinks into the map background.
 * - Diverging (only with a declared midpoint): teal below, amber above,
 *   meeting at a warm neutral. Teal ↔ amber separates on the blue–yellow axis,
 *   so it survives deuteranopia and protanopia (never red ↔ green).
 * - No data is never a palette colour (hatched neutral; see NO_DATA_STYLE).
 */
import type { ClassSide } from './classify'

interface Lab { L: number; a: number; b: number }

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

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

function oklabToHex({ L, a, b }: Lab): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return `#${rgb.map((c) => Math.round(Math.max(0, Math.min(1, toGamma(c))) * 255).toString(16).padStart(2, '0')).join('')}`
}

/** OKLab distance between two colours (≈ 0.02 is a just-noticeable difference). */
export function oklabDistance(x: string, y: string): number {
  const p = hexToOklab(x)
  const q = hexToOklab(y)
  return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b)
}

/** Colour at position t ∈ [0, 1] along a multi-stop ramp, interpolated in OKLab. */
export function sampleRamp(stops: readonly string[], t: number): string {
  if (stops.length === 0) return '#808080'
  if (stops.length === 1) return stops[0]
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  const f = x - i
  const p = hexToOklab(stops[i])
  const q = hexToOklab(stops[i + 1])
  return oklabToHex({ L: p.L + (q.L - p.L) * f, a: p.a + (q.a - p.a) * f, b: p.b + (q.b - p.b) * f })
}

/** Where the lowest class sits on the ramp: off the dimmest stop, so it stays clear of the background. */
const SEQUENTIAL_START = 0.14

/**
 * k sequential class colours, lowest first. `ramp` is a gradient preset as
 * authored (dim → luminous); `dark` keeps it, light reverses it.
 */
export function sequentialClassColors(ramp: readonly string[], k: number, dark: boolean): string[] {
  const stops = dark ? [...ramp] : [...ramp].reverse()
  if (k <= 1) return [sampleRamp(stops, 0.7)]
  return Array.from({ length: k }, (_, i) => sampleRamp(stops, SEQUENTIAL_START + ((1 - SEQUENTIAL_START) * i) / (k - 1)))
}

/** The diverging pair: [below end, neutral, above end] per register. */
export const DIVERGING = {
  dark: { below: '#7ccfc6', neutral: '#3e3f37', above: '#f0b25e' },
  light: { below: '#1d5f5c', neutral: '#e6dfcf', above: '#9c5418' },
} as const

/**
 * Diverging class colours from the classes' sides of the midpoint. Steps
 * outward are equal on both arms (the longer arm sets the step), so the same
 * shade means the same distance from the midpoint on either side.
 */
export function divergingClassColors(sides: readonly ClassSide[], dark: boolean): string[] {
  const p = dark ? DIVERGING.dark : DIVERGING.light
  const below = sides.filter((s) => s === 'below').length
  const above = sides.filter((s) => s === 'above').length
  const arm = Math.max(below, above, 1)
  const hasNeutral = sides.includes('neutral')
  // First step out from the midpoint: tinted, never the bare neutral (that is the neutral class).
  const start = hasNeutral ? 1 / (arm + 1) : 0.28
  const at = (j: number) => (arm === 1 ? 1 : start + ((1 - start) * (j - 1)) / (arm - 1))
  return sides.map((side, i) => {
    if (side === 'neutral') return p.neutral
    if (side === 'below') {
      const j = below - i // classes run low → high; the one next to the midpoint is j = 1
      return sampleRamp([p.neutral, p.below], at(j))
    }
    const j = i - (sides.length - above) + 1
    return sampleRamp([p.neutral, p.above], at(j))
  })
}

/** Class colours for a classification: diverging when it has sides, else sequential. */
export function classColors(
  c: { k: number; sides?: readonly ClassSide[] },
  ramp: readonly string[],
  dark: boolean,
): string[] {
  return c.sides && c.sides.length === c.k ? divergingClassColors(c.sides, dark) : sequentialClassColors(ramp, c.k, dark)
}

/** No-data fill + hatch + stroke (mirrors --no-data / --no-data-stroke). Never a palette colour. */
export const NO_DATA_STYLE = {
  dark: { fill: '#1b211d', hatch: '#3a423b', stroke: '#4a534a' },
  light: { fill: '#ece5d8', hatch: '#c9bfab', stroke: '#b9ae98' },
} as const

/** Neutral base polygons under proportional symbols (R1.2). */
export const NEUTRAL_BASE = {
  dark: { fill: '#232a25', stroke: '#56605a' },
  light: { fill: '#e9e3d6', stroke: '#a89d88' },
} as const

/** Proportional symbol fill + outline (R8.4). */
export const SYMBOL_STYLE = {
  dark: { fill: '#e0a35d', stroke: '#f4d196', opacity: 0.62 },
  light: { fill: '#b45830', stroke: '#6a3f23', opacity: 0.6 },
  /** Totals overlaid on a rate choropleth: neutral so they do not read as another class. */
  overlayDark: { fill: '#d8d2c4', stroke: '#0f1311', opacity: 0.5 },
  overlayLight: { fill: '#3a352d', stroke: '#fdfbf6', opacity: 0.42 },
} as const

/** CSS background for a hatched no-data swatch (legend). */
export function noDataSwatchCss(dark: boolean): string {
  const s = dark ? NO_DATA_STYLE.dark : NO_DATA_STYLE.light
  return `repeating-linear-gradient(135deg, ${s.hatch} 0 1.5px, ${s.fill} 1.5px 5px)`
}
