/**
 * Map pane order, bottom to top. The hovered region's lift sits above every layer drawn on the
 * island and below the interface overlays (markerPane 600, tooltips): it covers the originals
 * of whatever it carries, and copies of those layers ride up with it.
 *
 *   overlayPane 400   the choropleth canvas and the selection outline
 *   430 lines         rivers, basins, grid
 *   434 labels        river and basin names
 *   436 plants        power plants
 *   437 symbols       proportional circles and centroid markers
 *   440 lift          the hovered region with its lines, labels, plants and circle
 */
export const MAP_PANES = {
  lines: { name: 'reference-lines', zIndex: 430 },
  labels: { name: 'reference-labels', zIndex: 434 },
  plants: { name: 'plants', zIndex: 436 },
  symbols: { name: 'region-symbols', zIndex: 437 },
  lift: { name: 'region-lift', zIndex: 440 },
} as const

/** Wait this long after the lift settles on a region before its labels are redrawn on it. */
export const LIFT_LABEL_DELAY_MS = 300
