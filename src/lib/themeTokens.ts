/**
 * The one source of colour for the shell. `globals.css` reads these as CSS
 * custom properties (emitted by `themeTokenCss`, inlined by the root layout),
 * the MUI theme and Leaflet path styles read the hex values directly, and the
 * palette tests check contrast against them.
 */
export type ThemeName = 'light' | 'dark'

export interface ThemeTokens {
  /** Page ground behind every panel. */
  ground: string
  /** Panels, cards, menus. */
  surface: string
  /** Hover and pressed fill, table header band, quiet wells. */
  fill: string
  ink: string
  ink2: string
  ink3: string
  /** Hairline rules between rows and around panels. */
  rule: string
  /** Control borders (inputs, outline buttons): 3:1 against ground. */
  ruleStrong: string
  rail: string
  railHover: string
  railRule: string
  railInk: string
  railInk2: string
  /** Signal plate: whatever is current or selected. */
  plate: string
  plateInk: string
  /** Rim on a plate where the plate alone is too close to the ground. */
  plateEdge: string
  /** Warnings, suspect values, errors. Nothing else. */
  warn: string
  warnFill: string
  /** Ends of the diverging change scale (increase, decrease); the middle is ink3. Text-safe on surface. */
  up: string
  down: string
  link: string
  focus: string
  /** Map background (sea); muted so the thematic fill leads. */
  sea: string
  /** Region boundary stroke on the map. */
  boundary: string
  noData: string
  noDataHatch: string
  noDataStroke: string
  /** Polygons under proportional symbols. */
  baseFill: string
  baseStroke: string
  /** Shadow for an overlay floating over the map, and for menus. */
  shadow: string
}

export const THEME_TOKENS: Record<ThemeName, ThemeTokens> = {
  light: {
    ground: '#f3f5f8',
    surface: '#ffffff',
    fill: '#e8ecf1',
    ink: '#111a27',
    ink2: '#3a4555',
    ink3: '#556070',
    rule: '#d3d9e0',
    ruleStrong: '#7d8796',
    rail: '#0b3a7e',
    railHover: '#174a93',
    railRule: '#3d63a0',
    railInk: '#ffffff',
    railInk2: '#c7d5ec',
    plate: '#ffcd00',
    plateInk: '#0b0f14',
    plateEdge: '#8a6c00',
    warn: '#b3261e',
    warnFill: '#fbeae8',
    up: '#17753a',
    down: '#c22b4c',
    link: '#0b4fb3',
    focus: '#0b4fb3',
    sea: '#dde3ea',
    boundary: '#ffffff',
    noData: '#eef1f4',
    noDataHatch: '#aeb7c2',
    noDataStroke: '#8b95a2',
    baseFill: '#e6eaef',
    baseStroke: '#8b95a2',
    shadow: '0 1px 2px rgba(17, 26, 39, 0.14), 0 4px 12px rgba(17, 26, 39, 0.10)',
  },
  dark: {
    ground: '#0c1320',
    surface: '#131d2e',
    fill: '#1c2940',
    ink: '#f1f4f8',
    ink2: '#c2cbd8',
    ink3: '#98a4b5',
    rule: '#29374d',
    ruleStrong: '#62728b',
    rail: '#16305c',
    railHover: '#21417a',
    railRule: '#34507f',
    railInk: '#ffffff',
    railInk2: '#bccbe6',
    plate: '#ffcd00',
    plateInk: '#0b0f14',
    plateEdge: '#ffcd00',
    warn: '#ff8f84',
    warnFill: '#3a1d22',
    up: '#5ccf8a',
    down: '#ff8aa4',
    link: '#8fb5ff',
    focus: '#8fb5ff',
    sea: '#16202f',
    boundary: '#0c1320',
    noData: '#1d2738',
    noDataHatch: '#46546b',
    noDataStroke: '#5d6b82',
    baseFill: '#1f2a3c',
    baseStroke: '#5d6b82',
    shadow: '0 1px 2px rgba(0, 0, 0, 0.45), 0 4px 14px rgba(0, 0, 0, 0.35)',
  },
}

/** Selection on the map: a plate-yellow outline over a thin dark companion stroke. */
export const MAP_SELECTION = { outline: '#ffcd00', companion: '#0b0f14', outlineWeight: 3, companionWeight: 5.5 } as const

const kebab = (key: string) => key.replace(/([a-z])([A-Z0-9])/g, '$1-$2').toLowerCase()

function declarations(t: ThemeTokens): string {
  return Object.entries(t).map(([k, v]) => `--${kebab(k)}:${v};`).join('')
}

/** `:root` carries the light board; `[data-theme='dark']` the night board. */
export function themeTokenCss(): string {
  return `:root{${declarations(THEME_TOKENS.light)}color-scheme:light;}`
    + `:root[data-theme='dark']{${declarations(THEME_TOKENS.dark)}color-scheme:dark;}`
}

export function themeTokens(dark: boolean): ThemeTokens {
  return dark ? THEME_TOKENS.dark : THEME_TOKENS.light
}
