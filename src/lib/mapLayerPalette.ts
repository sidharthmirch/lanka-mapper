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

/** How much of a reference layer is drawn: its main features, more of them, or everything. */
export type ReferenceDetail = 'main' | 'more' | 'all'
export const REFERENCE_DETAILS: readonly ReferenceDetail[] = ['main', 'more', 'all']

/** River tiers drawn: main stems (1), tributaries (2), streams (3, from zoom 9). */
export function riverTiersFor(detail: ReferenceDetail): ReadonlyArray<1 | 2 | 3> {
  return detail === 'main' ? [1] : detail === 'more' ? [1, 2] : [1, 2, 3]
}

/** Basins drawn, by area rank: the 12 largest, the 30 largest, or all. */
export function basinRankCap(detail: ReferenceDetail): number {
  return detail === 'main' ? 12 : detail === 'more' ? 30 : Infinity
}

/** Grid lines drawn by voltage: 220 kV, 132 kV and up, or every line (unknown voltage included). */
export function gridLineShown(kv: number | null | undefined, detail: ReferenceDetail): boolean {
  if (detail === 'all') return true
  return (kv ?? 0) >= (detail === 'main' ? 220 : 132)
}
