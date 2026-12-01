/** The one source of shell colour: `globals.css` reads CSS custom properties (`themeTokenCss`, inlined by the root layout); the MUI theme and Leaflet styles read the hex directly; palette tests check contrast against them. */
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
    ground: '#f4f0e8',
    surface: '#fdfbf6',
    fill: '#ebe5d9',
    ink: '#1f1d19',
    ink2: '#463f35',
    ink3: '#625a4c',
    rule: '#dbd3c4',
    ruleStrong: '#85796a',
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
    sea: '#dfe2de',
    boundary: '#ffffff',
    noData: '#f0ece4',
    noDataHatch: '#b8b0a2',
    noDataStroke: '#8f8676',
    baseFill: '#e9e4d9',
    baseStroke: '#8f8676',
    shadow: '0 1px 2px rgba(34, 32, 28, 0.14), 0 4px 12px rgba(34, 32, 28, 0.10)',
  },
  dark: {
    ground: '#0f1311',
    surface: '#161b18',
    fill: '#222a25',
    ink: '#ece6db',
    ink2: '#c5c8ba',
    ink3: '#9da491',
    rule: '#2b332c',
    ruleStrong: '#6c7667',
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
    sea: '#11171a',
    boundary: '#0f1311',
    noData: '#1c221e',
    noDataHatch: '#4d4e4a',
    noDataStroke: '#676963',
    baseFill: '#202722',
    baseStroke: '#676963',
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
