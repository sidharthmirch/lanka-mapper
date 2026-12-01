/**
 * Region-shading schemes: ColorBrewer sequential schemes (Brewer, Harrower &
 * Penn State), published stops per class count, light to dark. All are marked
 * colour-blind safe by ColorBrewer, and none uses the shell's rail blue or
 * plate yellow, so a data colour never borrows a UI meaning (D24–D26, D28,
 * D31). `mapPalette.test.ts` checks every scheme at every class count in both
 * themes. The rules and the schemes kept or removed are in
 * docs/design/colour.md.
 */
export interface SequentialScheme {
  id: string
  /** Plain name shown in the picker; `id` is the ColorBrewer scheme name. */
  label: string
  /** Published stops by class count (3–9), light to dark. */
  classes: Record<number, readonly string[]>
}

export const GRADIENT_PRESETS: readonly SequentialScheme[] = [
  {
    id: 'RdPu',
    label: 'Pink to purple',
    classes: {
      3: ['#fde0dd', '#fa9fb5', '#c51b8a'],
      4: ['#feebe2', '#fbb4b9', '#f768a1', '#ae017e'],
      5: ['#feebe2', '#fbb4b9', '#f768a1', '#c51b8a', '#7a0177'],
      6: ['#feebe2', '#fcc5c0', '#fa9fb5', '#f768a1', '#c51b8a', '#7a0177'],
      7: ['#feebe2', '#fcc5c0', '#fa9fb5', '#f768a1', '#dd3497', '#ae017e', '#7a0177'],
      8: ['#fff7f3', '#fde0dd', '#fcc5c0', '#fa9fb5', '#f768a1', '#dd3497', '#ae017e', '#7a0177'],
      9: ['#fff7f3', '#fde0dd', '#fcc5c0', '#fa9fb5', '#f768a1', '#dd3497', '#ae017e', '#7a0177', '#49006a'],
    },
  },
  {
    id: 'Greens',
    label: 'Greens',
    classes: {
      3: ['#e5f5e0', '#a1d99b', '#31a354'],
      4: ['#edf8e9', '#bae4b3', '#74c476', '#238b45'],
      5: ['#edf8e9', '#bae4b3', '#74c476', '#31a354', '#006d2c'],
      6: ['#edf8e9', '#c7e9c0', '#a1d99b', '#74c476', '#31a354', '#006d2c'],
      7: ['#edf8e9', '#c7e9c0', '#a1d99b', '#74c476', '#41ab5d', '#238b45', '#005a32'],
      8: ['#f7fcf5', '#e5f5e0', '#c7e9c0', '#a1d99b', '#74c476', '#41ab5d', '#238b45', '#005a32'],
      9: ['#f7fcf5', '#e5f5e0', '#c7e9c0', '#a1d99b', '#74c476', '#41ab5d', '#238b45', '#006d2c', '#00441b'],
    },
  },
]

/** Default in both themes; both run the stops light to dark (darker = more). */
export const DEFAULT_GRADIENT_ID = 'RdPu'

export function isGradientPresetId(id: unknown): boolean {
  return GRADIENT_PRESETS.some((g) => g.id === id)
}

export function getGradientScheme(presetId: string): SequentialScheme {
  return GRADIENT_PRESETS.find((g) => g.id === presetId) ?? GRADIENT_PRESETS[0]
}

/** The six-class stops, light to dark, for swatches. */
export function swatchStops(scheme: SequentialScheme): readonly string[] {
  return scheme.classes[6]
}

const REGION_SHADING_GRADIENT_STOPS = 6

/** Syncs the active scheme, low to high, to `--gradient-0` … `--gradient-5` for the ramp swatches. */
export function applyRegionShadingGradientCssVars(colors: readonly string[]): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  for (let i = 0; i < REGION_SHADING_GRADIENT_STOPS; i++) {
    root.style.setProperty(`--gradient-${i}`, colors[i] ?? colors[colors.length - 1])
  }
}

/** Full horizontal ramp using the active `--gradient-*` (sidebar swatch). */
export const REGION_SHADING_GRADIENT_CSS =
  'linear-gradient(90deg, var(--gradient-0), var(--gradient-1), var(--gradient-2), var(--gradient-3), var(--gradient-4), var(--gradient-5))'
