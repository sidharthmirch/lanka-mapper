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

/** Reference line layers: drawn thin and non-interactive under the plants, above the fill. */
export const REFERENCE_LAYER_STYLE = {
  light: { river: '#2e6f9e', grid: '#7d5a1c', basin: '#2c7a6e' },
  dark: { river: '#5fa8d3', grid: '#c99a55', basin: '#6fc2b4' },
} as const
