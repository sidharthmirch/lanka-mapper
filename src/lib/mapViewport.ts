export type MapViewportPlacement = 'auto' | 'left' | 'center' | 'right'
export type ResolvedMapViewportPlacement = Exclude<MapViewportPlacement, 'auto'>

/** An overlay's box in map-container pixels. */
export interface OverlayRect {
  left: number
  top: number
  right: number
  bottom: number
}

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
   * Overlays as rendered, in container pixels. When present the island is
   * fitted into the largest free rectangle between them; without them the
   * insets fall back to width-ratio estimates.
   */
  obstacles?: OverlayRect[]
  /** Height / width of the fitted bounds in projected pixels. */
  aspect?: number
}

export interface MapSafeInsets {
  top: number
  right: number
  bottom: number
  left: number
}

const MAP_EDGE = 20
const OVERLAY_GAP = 12
/** Sri Lanka's fit bounds are about 1.66 times taller than wide in Web Mercator. */
const ISLAND_ASPECT = 1.66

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

/**
 * The largest rectangle clear of every overlay, scored by how large the island
 * would be drawn in it (its aspect decides whether width or height binds), then
 * by area. Candidate edges are the canvas edges and each overlay's edges plus a
 * gap, so a tall legend can be stepped around (island beside it) or under
 * (island below it), whichever leaves the bigger island.
 */
export function largestFreeFrame(
  width: number,
  height: number,
  obstacles: readonly OverlayRect[],
  aspect = ISLAND_ASPECT,
): MapSafeInsets {
  const obs = obstacles.filter((o) => o.right > Math.max(0, o.left) && o.bottom > Math.max(0, o.top) && o.left < width && o.top < height)
  const lefts = [MAP_EDGE, ...obs.map((o) => o.right + OVERLAY_GAP)]
  const rights = [width - MAP_EDGE, ...obs.map((o) => o.left - OVERLAY_GAP)]
  const tops = [MAP_EDGE, ...obs.map((o) => o.bottom + OVERLAY_GAP)]
  const bottoms = [height - MAP_EDGE, ...obs.map((o) => o.top - OVERLAY_GAP)]
  let best: { l: number; r: number; t: number; b: number; size: number; area: number } | null = null
  for (const l of lefts) {
    for (const r of rights) {
      if (r - l <= 0) continue
      for (const t of tops) {
        for (const b of bottoms) {
          if (b - t <= 0) continue
          if (obs.some((o) => o.left < r && o.right > l && o.top < b && o.bottom > t)) continue
          const size = Math.min(r - l, (b - t) / aspect)
          const area = (r - l) * (b - t)
          if (!best || size > best.size + 0.5 || (Math.abs(size - best.size) <= 0.5 && area > best.area)) {
            best = { l, r, t, b, size, area }
          }
        }
      }
    }
  }
  if (!best) return { top: MAP_EDGE, right: MAP_EDGE, bottom: MAP_EDGE, left: MAP_EDGE }
  return {
    left: Math.round(best.l),
    top: Math.round(best.t),
    right: Math.round(width - best.r),
    bottom: Math.round(height - best.b),
  }
}

/** Width-ratio estimates, used before the overlays have been measured. */
function estimatedInsets(viewport: MapSafeViewport): MapSafeInsets {
  const timeline = viewport.timelineVisible
    ? Math.min(viewport.mode === 'mobile' ? 220 : 154, Math.round(viewport.height * (viewport.mode === 'mobile' ? 0.36 : 0.24)))
    : 0
  // On handsets the collapsed rail floats over the sea beside the island's
  // narrow north; reserving its width down the whole canvas shrank the island.
  const rail = viewport.railVisible && viewport.mode !== 'mobile' ? 72 : 0
  const ranking = viewport.rankingsVisible && viewport.mode !== 'mobile'
    ? Math.min(336, Math.round(viewport.width * 0.28))
    : 0
  const legend = viewport.legendVisible && viewport.mode !== 'mobile'
    ? Math.min(256, Math.round(viewport.width * 0.3))
    : 0
  const selection = viewport.selectionVisible && viewport.mode !== 'mobile'
    ? Math.min(288, Math.round(viewport.width * 0.34))
    : 0
  return {
    top: MAP_EDGE,
    right: MAP_EDGE + Math.max(rail, legend, selection),
    bottom: MAP_EDGE + timeline,
    left: MAP_EDGE + ranking,
  }
}

/** Convert overlays + user framing into Leaflet's padded fit insets. */
export function calculateMapSafeInsets(
  placement: MapViewportPlacement,
  viewport: MapSafeViewport,
): MapSafeInsets {
  const resolved = resolveMapViewportPlacement(placement, viewport)
  let { top, right, bottom, left } = viewport.obstacles
    ? largestFreeFrame(viewport.width, viewport.height, viewport.obstacles, viewport.aspect)
    : estimatedInsets(viewport)

  // An explicit side must outweigh the overlay on the side it moves toward;
  // Auto only steps around the overlays.
  const placementOffset = Math.round(viewport.width * (viewport.mode === 'mobile' ? 0.18 : 0.32))
  if (placement !== 'auto') {
    if (resolved === 'right') left += placementOffset
    if (resolved === 'left') right += placementOffset
  }

  // Center is a true canvas-centre request, and on handsets there is no stable
  // side: mirror the larger side reserve so an overlay cannot nudge it off centre.
  if (resolved === 'center' || (viewport.mode === 'mobile' && placement === 'auto')) {
    const symmetric = Math.max(left, right)
    left = symmetric
    right = symmetric
  }

  // Never pad the island out of existence. Estimates keep 40% of each axis; a
  // measured frame already clears the overlays, so it only keeps 25%.
  const keep = viewport.obstacles ? 0.75 : 0.6
  const squeeze = (a: number, b: number, total: number): [number, number] => {
    const max = total * keep
    if (a + b <= max) return [a, b]
    const k = max / (a + b)
    return [Math.round(a * k), Math.round(b * k)]
  }
  ;[left, right] = squeeze(left, right, viewport.width)
  ;[top, bottom] = squeeze(top, bottom, viewport.height)

  return { top, right, bottom, left }
}
