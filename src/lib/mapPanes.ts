/**
 * Map pane order, bottom to top. The hovered region's lift sits above every layer drawn on the
 * island and below the interface overlays (markerPane 600, tooltips): it covers the originals
 * of whatever it carries, and copies of those layers ride up with it.
 *
 *   overlayPane 400   the choropleth canvas and the selection outline
 *   420 bed           the sea-coloured footprint left under a lifted region
 *   430 lines         rivers, basins, grid
 *   434 labels        river and basin names
 *   436 plants        power plants
 *   437 symbols       proportional circles and centroid markers
 *   440 lift          the hovered region with its lines, labels, plants and circle
 */
export const MAP_PANES = {
  bed: { name: 'region-bed', zIndex: 420 },
  lines: { name: 'reference-lines', zIndex: 430 },
  labels: { name: 'reference-labels', zIndex: 434 },
  plants: { name: 'plants', zIndex: 436 },
  symbols: { name: 'region-symbols', zIndex: 437 },
  lift: { name: 'region-lift', zIndex: 440 },
} as const

/**
 * Plant popups and tooltips draw in their own pane, a child of the map container rather than of the
 * map pane, stacked at `--layer-map-tooltip`: above the floating panels (`--layer-map-overlay`), so a
 * card that finds no clear side is never hidden under one. It follows the map pane's pan offset.
 */
export const CARD_PANE = 'map-cards'

/** Wait this long after the lift settles on a region before its labels are redrawn on it. */
export const LIFT_LABEL_DELAY_MS = 300

/** A lifted region narrower than this on screen gets no redrawn names: they would spill off it. */
export const LIFT_LABEL_MIN_PX = 80

/** The rest of the map softens only when the lifted region is at least this large; a smaller one cannot carry the focus. */
export const LIFT_SOFTEN_MIN_PX = 120

/** A rectangle in viewport pixels. */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** Which side of its point a popup or tooltip opens on. */
export type CardSide = 'top' | 'bottom' | 'right' | 'left'

const SIDES: CardSide[] = ['top', 'bottom', 'right', 'left']
const SLIDE_STEP = 4

function overlapArea(a: Box, b: Box): number {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
    * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
}

/** How much of a card is hidden: under a floating panel or outside the map. */
export function hiddenArea(card: Box, panels: readonly Box[], map: Box): number {
  const area = (card.right - card.left) * (card.bottom - card.top)
  return panels.reduce((sum, panel) => sum + overlapArea(card, panel), 0) + area - overlapArea(card, map)
}

/**
 * Where a popup opens so that none of it is under a floating panel or off the map. The map never
 * pans to make room (opening something must not move the camera), so the card moves instead: above
 * its point first, then below, right and left, sliding along that side while its pointer still
 * touches the point (`tipInset` from the card's corner). With no clear place, the least hidden one.
 * `slide` is how far the card's middle sits from the point along that side.
 */
export function placeCard(
  size: { width: number; height: number },
  point: { x: number; y: number },
  panels: readonly Box[],
  map: Box,
  { gap, tipInset }: { gap: number; tipInset: number },
): { side: CardSide; box: Box; slide: number } {
  let best: { side: CardSide; box: Box; slide: number } | null = null
  let bestHidden = Infinity
  for (const side of SIDES) {
    const along = side === 'top' || side === 'bottom' ? size.width : size.height
    const maxSlide = Math.max(0, along / 2 - tipInset)
    const slides = [0]
    for (let s = SLIDE_STEP; s <= maxSlide; s += SLIDE_STEP) slides.push(s, -s)
    for (const slide of slides) {
      let left: number
      let top: number
      if (side === 'top' || side === 'bottom') {
        left = point.x + slide - size.width / 2
        top = side === 'top' ? point.y - gap - size.height : point.y + gap
      } else {
        top = point.y + slide - size.height / 2
        left = side === 'right' ? point.x + gap : point.x - gap - size.width
      }
      const box = { left, top, right: left + size.width, bottom: top + size.height }
      const hidden = hiddenArea(box, panels, map)
      if (hidden < bestHidden) {
        best = { side, box, slide }
        bestHidden = hidden
        if (hidden === 0) return best
      }
    }
  }
  return best!
}
