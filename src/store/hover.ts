/**
 * The region under the pointer in any view (map, rankings, table, plot), so
 * the other visible views can echo it (D65–D67). Transient: never persisted
 * and never mirrored to the URL; a click still commits the selection.
 * Highlight is by outline, weight or opacity only, never by recolouring a
 * classed fill (D64, R9.5).
 */
import { create } from 'zustand'

export type HoverSource = 'map' | 'rankings' | 'table' | 'plot'

export interface HoverState {
  region: string | null
  source: HoverSource | null
}

export type HoverAction =
  | { type: 'enter'; region: string; source: HoverSource }
  | { type: 'leave'; region: string; source: HoverSource }
  | { type: 'clear' }

export const NO_HOVER: HoverState = { region: null, source: null }

/**
 * Enter replaces the hovered region. Leave clears it only when it still names
 * what the view hovered, so moving from one mark to the next (enter B fires
 * before leave A) never blanks the highlight.
 */
export function hoverReducer(state: HoverState, action: HoverAction): HoverState {
  switch (action.type) {
    case 'enter':
      if (state.source === action.source && state.region === action.region) return state
      return { region: action.region, source: action.source }
    case 'leave':
      if (state.source !== action.source || state.region?.toLowerCase() !== action.region.toLowerCase()) return state
      return NO_HOVER
    case 'clear':
      return state.region === null ? state : NO_HOVER
    default:
      return state
  }
}

/** Whether a view should echo the hover: case-insensitive name match. */
export function isHovered(state: HoverState, region: string | null | undefined): boolean {
  return Boolean(region && state.region && state.region.toLowerCase() === region.toLowerCase())
}

interface HoverStore extends HoverState {
  dispatch: (action: HoverAction) => void
}

export const useHoverStore = create<HoverStore>((set, get) => ({
  ...NO_HOVER,
  dispatch: (action) => {
    const { region, source } = get()
    const next = hoverReducer({ region, source }, action)
    if (next.region !== region || next.source !== source) set(next)
  },
}))

/** Stable action helpers for event handlers. */
export const hoverEnter = (region: string, source: HoverSource) => useHoverStore.getState().dispatch({ type: 'enter', region, source })
export const hoverLeave = (region: string, source: HoverSource) => useHoverStore.getState().dispatch({ type: 'leave', region, source })
export const hoverClear = () => useHoverStore.getState().dispatch({ type: 'clear' })

/** The hovered region name (lowercased) or null; components re-render only when it changes. */
export function useHoveredRegion(): string | null {
  return useHoverStore((s) => (s.region ? s.region.toLowerCase() : null))
}

/** Hovered region from a view other than `self` (a view's own hover styling is local). */
export function useHoveredElsewhere(self: HoverSource): string | null {
  return useHoverStore((s) => (s.region && s.source !== self ? s.region.toLowerCase() : null))
}
