export type MapViewportPlacement = 'auto' | 'left' | 'center' | 'right'
export type ResolvedMapViewportPlacement = Exclude<MapViewportPlacement, 'auto'>

/** Semantic layout facts used to preserve a usable map canvas around overlays. */
export interface MapSafeViewport {
  width: number
  height: number
  mode: 'mobile' | 'tablet' | 'desktop'
  rankingsVisible: boolean
  legendVisible: boolean
  selectionVisible: boolean
  timelineVisible: boolean
  railVisible: boolean
  /**
   * Pixel footprints of the overlays as rendered, measured from the map
   * container's edges. When present they replace the width-ratio estimates,
   * which over- or under-shot panels whose CSS width differs per breakpoint.
   */
  measured?: Partial<{ rankings: number; right: number; top: number; timeline: number }>
}

export interface MapSafeInsets {
  top: number
  right: number
  bottom: number
  left: number
}

const MAP_EDGE = 20

/**
 * Auto follows the occupied semantic space. Explicit placement never changes
 * as overlays appear or disappear, although every placement still keeps core
 * controls out of the fitted geography.
 */
export function resolveMapViewportPlacement(
  placement: MapViewportPlacement,
  viewport: Pick<MapSafeViewport, 'rankingsVisible' | 'mode'>,
): ResolvedMapViewportPlacement {
  if (placement !== 'auto') return placement
  return viewport.rankingsVisible && viewport.mode !== 'mobile' ? 'right' : 'center'
}

/** Convert semantic overlays + user framing into Leaflet's padded fit insets. */
export function calculateMapSafeInsets(
  placement: MapViewportPlacement,
  viewport: MapSafeViewport,
): MapSafeInsets {
  const resolved = resolveMapViewportPlacement(placement, viewport)
  const measured = viewport.measured ?? {}
  const timeline = viewport.timelineVisible
    ? measured.timeline ?? Math.min(viewport.mode === 'mobile' ? 220 : 154, Math.round(viewport.height * (viewport.mode === 'mobile' ? 0.36 : 0.24)))
    : 0
  // On handsets the collapsed rail floats over the sea beside the island's
  // narrow north; reserving its width down the whole canvas shrank the island.
  const rail = viewport.railVisible && viewport.mode !== 'mobile' ? 72 : 0
  const ranking = viewport.rankingsVisible && viewport.mode !== 'mobile'
    ? measured.rankings ?? Math.min(336, Math.round(viewport.width * 0.28))
    : 0
  // Match the actual desktop panels: 232–256px scale legend and a selected
  // region readout that may reach 18rem. Use the larger occupied side.
  const legend = viewport.legendVisible && viewport.mode !== 'mobile'
    ? Math.min(256, Math.round(viewport.width * 0.3))
    : 0
  const selection = viewport.selectionVisible && viewport.mode !== 'mobile'
    ? Math.min(288, Math.round(viewport.width * 0.34))
    : 0
  // Explicit placement must dominate asymmetric safe insets (for example a
  // 288px selected-region readout on the right), rather than being cancelled
  // by the overlay it is intended to work beside.
  const placementOffset = Math.round(viewport.width * (viewport.mode === 'mobile' ? 0.18 : 0.32))

  let left = MAP_EDGE + ranking
  // On handsets the selection readout floats over the sea above the island; reserving its width would leave no map.
  const measuredRight = viewport.mode === 'mobile' ? undefined : measured.right
  let right = MAP_EDGE + (measuredRight !== undefined ? Math.max(rail, measuredRight) : Math.max(rail, legend, selection))
  // Auto only steps around the overlays. Adding the explicit-placement offset
  // on top of the rankings inset squeezed the island into a sliver of the
  // canvas; the offset is for an analyst who asked for a side.
  if (placement !== 'auto') {
    if (resolved === 'right') left += placementOffset
    if (resolved === 'left') right += placementOffset
  }

  // Center is a true canvas-center request. Mirror any side safety reserve so
  // a legend or collapsed rail cannot quietly nudge it off centre.
  if (resolved === 'center') {
    const symmetric = Math.max(left, right)
    left = symmetric
    right = symmetric
  }

  // On narrow handsets overlays stack above the map, so a centered safe canvas
  // avoids pretending there is a stable horizontal side that does not exist.
  if (viewport.mode === 'mobile' && placement === 'auto') {
    const symmetric = Math.max(left, right)
    left = symmetric
    right = symmetric
  }

  let top = MAP_EDGE + (measured.top ?? 0)
  let bottom = MAP_EDGE + timeline

  // Never pad the island out of existence: keep at least 40% of each axis.
  const squeeze = (a: number, b: number, total: number): [number, number] => {
    const max = total * 0.6
    if (a + b <= max) return [a, b]
    const k = max / (a + b)
    return [Math.round(a * k), Math.round(b * k)]
  }
  ;[left, right] = squeeze(left, right, viewport.width)
  ;[top, bottom] = squeeze(top, bottom, viewport.height)

  return { top, right, bottom, left }
}
