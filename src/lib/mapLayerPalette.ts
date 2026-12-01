import { THEME_TOKENS } from './themeTokens'

/**
 * Power-plant categories and their colours (D24, D26–D28, D31). Okabe–Ito hues
 * without its yellow and deep blue (the shell's plate and rail colours), and
 * Tableau 10's grey for "other". Oil and coal share the fossil class: seven hues
 * would stop being distinguishable (D4); the tooltip names the exact segment.
 * `mapLayerPalette.test.ts` checks every pair under normal and simulated vision.
 */
export const PLANT_CATEGORIES = [
  { id: 'hydro', label: 'Hydro', color: '#56b4e9', segments: ['hydro'] },
  { id: 'solar', label: 'Solar', color: '#e69f00', segments: ['solar'] },
  { id: 'wind', label: 'Wind', color: '#009e73', segments: ['wind'] },
  { id: 'biomass', label: 'Biomass', color: '#cc79a7', segments: ['biomass', 'dendro'] },
  { id: 'fossil', label: 'Oil and coal', color: '#d55e00', segments: ['oil', 'coal'] },
  { id: 'other', label: 'Other', color: '#bab0ac', segments: [] as string[] },
] as const

export type PlantCategory = (typeof PLANT_CATEGORIES)[number]

export function plantCategory(segment: string | undefined): PlantCategory {
  return PLANT_CATEGORIES.find((c) => (c.segments as readonly string[]).includes(segment ?? '')) ?? PLANT_CATEGORIES[PLANT_CATEGORIES.length - 1]
}

/**
 * Plant circles sit on the shaded regions, and some plant hues share a family with a class
 * (biomass with RdPu, wind with Greens). A halo in the page colour plus an ink keyline keeps
 * every plant apart from every class: on a pale class the keyline contrasts, on a dark one the halo.
 */
export const PLANT_RIM = {
  light: { halo: THEME_TOKENS.light.surface, keyline: THEME_TOKENS.light.ink },
  dark: { halo: THEME_TOKENS.dark.ground, keyline: THEME_TOKENS.dark.ink },
} as const

/** Reference line layers: drawn thin and non-interactive under the plants, above the fill. */
export const REFERENCE_LAYER_STYLE = {
  light: { river: '#2e6f9e', grid: '#7d5a1c', basin: '#2c7a6e' },
  dark: { river: '#5fa8d3', grid: '#c99a55', basin: '#6fc2b4' },
} as const

/** Name labels for rivers and basins: the line hue, darkened (lightened at night) to read as text on any class colour. */
export const REFERENCE_LABEL_INK = {
  light: { river: '#1f5f8b', basin: '#24685e' },
  dark: { river: '#8cc4e6', basin: '#8fd3c7' },
} as const

/** The label inks as CSS custom properties, inlined beside the theme tokens. */
export function referenceLabelCss(): string {
  const vars = (t: { river: string; basin: string }) => `--river-label:${t.river};--basin-label:${t.basin};`
  return `:root{${vars(REFERENCE_LABEL_INK.light)}}:root[data-theme='dark']{${vars(REFERENCE_LABEL_INK.dark)}}`
}

/** Parts of each reference line layer the reader can switch on and off independently. */
export const REFERENCE_PARTS = {
  river: [
    { id: 'river:1', label: 'Main rivers' },
    { id: 'river:2', label: 'Tributaries' },
    { id: 'river:3', label: 'Streams', hint: 'Appear as you zoom in' },
  ],
  basin: [
    { id: 'basin:large', label: 'Largest 12 basins' },
    { id: 'basin:medium', label: 'Next 18 basins' },
    { id: 'basin:small', label: 'Smaller basins' },
  ],
  grid: [
    { id: 'grid:220', label: '220 kV lines' },
    { id: 'grid:132', label: '132 kV lines' },
    { id: 'grid:lower', label: 'Lower or unknown voltage' },
  ],
} as const

export type ReferencePart = (typeof REFERENCE_PARTS)[keyof typeof REFERENCE_PARTS][number]['id']
export const ALL_REFERENCE_PARTS: ReferencePart[] = Object.values(REFERENCE_PARTS).flatMap((parts) => parts.map((p) => p.id))

/** River tier 1 (main stem), 2 (tributary) or 3 (stream). */
export function riverPart(tier: 1 | 2 | 3): ReferencePart {
  return `river:${tier}`
}

/** A basin's part by its rank by area: the 12 largest, the next 18, or the rest. */
export function basinPart(rank: number): ReferencePart {
  return rank <= 12 ? 'basin:large' : rank <= 30 ? 'basin:medium' : 'basin:small'
}

/** A grid line's part by voltage; a line with no recorded voltage counts as lower. */
export function gridPart(kv: number | null | undefined): ReferencePart {
  return (kv ?? 0) >= 220 ? 'grid:220' : (kv ?? 0) >= 132 ? 'grid:132' : 'grid:lower'
}
