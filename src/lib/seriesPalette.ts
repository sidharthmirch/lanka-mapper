/**
 * Categorical colours for plot series (D24, D26–D29, D31).
 *
 * The Okabe–Ito colour-blind-safe set (Okabe & Ito 2008), without its yellow
 * and deep blue (the shell's plate and rail colours, which mean "current" and
 * "navigation") and black (the ink colour). Dark theme: the published values.
 * Light theme: the same hues darkened in linear RGB until each has at least
 * 3:1 contrast with the surface (D29), with staggered lightness so pairs stay
 * apart under colour-vision deficiency. Same index = same hue in both themes.
 * `seriesPalette.test.ts` checks every pair (CIEDE2000) for normal vision and
 * under deuteranope, protanope and tritanope simulation, plus distance from
 * the shell colours, the muted grey and the year marker. Lines are never told
 * apart by hue alone: names sit in the chips, tooltips and end labels (D27).
 *
 * Five hues is the cap: more categorical colours stop being distinguishable
 * (D4), so the plot draws at most this many lines.
 */
export const SERIES_PALETTE_DARK = ['#56b4e9', '#e69f00', '#009e73', '#cc79a7', '#d55e00'] as const
export const SERIES_PALETTE_LIGHT = ['#3a8cb8', '#7a5200', '#007c5a', '#a8638a', '#d55e00'] as const

/** De-emphasised lines (not selected while a selection exists) are grey, not a faded hue (D31, D58). */
export const SERIES_MUTED = { dark: '#56637a', light: '#b3bcc7' } as const

/** The current-year marker: neutral ink, never a series hue or the plate colour (D31). */
export const SERIES_REFERENCE = { dark: '#c2cbd8', light: '#3a4555' } as const

export function seriesPalette(isDark: boolean): readonly string[] {
  return isDark ? SERIES_PALETTE_DARK : SERIES_PALETTE_LIGHT
}

/** At most this many coloured lines are drawn at once. */
export const MAX_SERIES_COLORS = SERIES_PALETTE_DARK.length

/**
 * Colour per series with no repeats. `ordered` is the display order (largest
 * first); `priority` (the selected and pinned regions) gets colours first so
 * they are always coloured, then the rest in order until the hues run out.
 * Names left over get no colour: the caller does not draw them as coloured
 * lines (it states how many were left out).
 */
export function assignSeriesColors(
  ordered: readonly string[],
  palette: readonly string[],
  priority: readonly string[] = [],
): Map<string, string> {
  const cap = palette.length
  const wanted = new Set(priority.filter((n) => ordered.includes(n)).slice(0, cap))
  // The first `cap` names in display order, with any priority name past the cap
  // taking the place of the last non-priority name.
  const drawn = ordered.slice(0, cap)
  for (const name of Array.from(wanted)) {
    if (drawn.includes(name)) continue
    for (let i = drawn.length - 1; i >= 0; i--) {
      if (!wanted.has(drawn[i])) {
        drawn.splice(i, 1)
        break
      }
    }
    drawn.push(name)
  }
  // The selection takes the first (strongest) hues in priority order; the rest
  // follow display order, so with nothing selected colours follow magnitude.
  const lead = priority.filter((n, i) => wanted.has(n) && priority.indexOf(n) === i)
  const rest = ordered.filter((n) => drawn.includes(n) && !wanted.has(n))
  return new Map([...lead, ...rest].map((n, i) => [n, palette[i]]))
}

// ---------------------------------------------------------------------------
// Validation helpers (used by the palette test)
// ---------------------------------------------------------------------------

type Rgb = [number, number, number]

export function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb
}

const toLinear = (c: number) => {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
const toSrgb = (c: number) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055
  return Math.max(0, Math.min(255, v * 255))
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLinear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Machado, Oliveira & Fernandes (2009) full-severity simulation matrices, linear RGB. */
const CVD: Record<'deuteranope' | 'protanope' | 'tritanope', number[][]> = {
  protanope: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranope: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanope: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
}

export type Vision = 'normal' | keyof typeof CVD

export function simulate(hex: string, vision: Vision): Rgb {
  const rgb = hexToRgb(hex)
  if (vision === 'normal') return rgb
  const lin = rgb.map(toLinear)
  const m = CVD[vision]
  return m.map((row) => toSrgb(row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2])) as Rgb
}

function rgbToLab([r, g, b]: Rgb): [number, number, number] {
  const [lr, lg, lb] = [r, g, b].map(toLinear)
  const x = (lr * 0.4124 + lg * 0.3576 + lb * 0.1805) / 0.95047
  const y = lr * 0.2126 + lg * 0.7152 + lb * 0.0722
  const z = (lr * 0.0193 + lg * 0.1192 + lb * 0.9505) / 1.08883
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116)
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))]
}

/** CIEDE2000 colour difference between two sRGB colours. */
export function deltaE2000(a: Rgb, b: Rgb): number {
  const [L1, a1, b1] = rgbToLab(a)
  const [L2, a2, b2] = rgbToLab(b)
  const rad = Math.PI / 180
  const C1 = Math.hypot(a1, b1)
  const C2 = Math.hypot(a2, b2)
  const Cm = (C1 + C2) / 2
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)))
  const a1p = (1 + G) * a1
  const a2p = (1 + G) * a2
  const C1p = Math.hypot(a1p, b1)
  const C2p = Math.hypot(a2p, b2)
  const h = (bb: number, ap: number) => (bb === 0 && ap === 0 ? 0 : (Math.atan2(bb, ap) / rad + 360) % 360)
  const h1p = h(b1, a1p)
  const h2p = h(b2, a2p)
  const dLp = L2 - L1
  const dCp = C2p - C1p
  let dhp = 0
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p
    if (dhp > 180) dhp -= 360
    else if (dhp < -180) dhp += 360
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad)
  const Lpm = (L1 + L2) / 2
  const Cpm = (C1p + C2p) / 2
  let hpm = h1p + h2p
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) > 180) hpm += h1p + h2p < 360 ? 360 : -360
    hpm /= 2
  }
  const T = 1 - 0.17 * Math.cos((hpm - 30) * rad) + 0.24 * Math.cos(2 * hpm * rad) + 0.32 * Math.cos((3 * hpm + 6) * rad) - 0.2 * Math.cos((4 * hpm - 63) * rad)
  const dTheta = 30 * Math.exp(-(((hpm - 275) / 25) ** 2))
  const Rc = 2 * Math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25 ** 7))
  const Sl = 1 + (0.015 * (Lpm - 50) ** 2) / Math.sqrt(20 + (Lpm - 50) ** 2)
  const Sc = 1 + 0.045 * Cpm
  const Sh = 1 + 0.015 * Cpm * T
  const Rt = -Math.sin(2 * dTheta * rad) * Rc
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh))
}

/** Smallest pairwise CIEDE2000 distance of a palette under one kind of vision. */
export function minPairDistance(palette: readonly string[], vision: Vision): { distance: number; pair: [string, string] } {
  let best = { distance: Infinity, pair: ['', ''] as [string, string] }
  for (let i = 0; i < palette.length; i++) {
    for (let j = i + 1; j < palette.length; j++) {
      const d = deltaE2000(simulate(palette[i], vision), simulate(palette[j], vision))
      if (d < best.distance) best = { distance: d, pair: [palette[i], palette[j]] }
    }
  }
  return best
}
