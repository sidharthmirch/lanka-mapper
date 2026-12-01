import { describe, expect, it } from 'vitest'
import { hiddenArea, placeCard, type Box } from './mapPanes'

const MAP: Box = { left: 0, top: 0, right: 1000, bottom: 700 }
const CARD = { width: 240, height: 120 }
const OPTS = { gap: 10, tipInset: 20 }
// Top Regions on the left, the legend top-right, the time card along the bottom.
const RANKINGS: Box = { left: 12, top: 12, right: 312, bottom: 500 }
const LEGEND: Box = { left: 760, top: 12, right: 988, bottom: 260 }
const TIME_CARD: Box = { left: 200, top: 600, right: 800, bottom: 690 }

describe('placeCard', () => {
  it.each([
    ['open map: above its point, centred', { x: 500, y: 400 }, [], 'top', 0],
    ['beside Top Regions: slides right along the top', { x: 340, y: 300 }, [RANKINGS], 'top', 92],
    ['near the map top: opens below', { x: 500, y: 60 }, [], 'bottom', 0],
    ['top-right under the legend edge: opens left of the point', { x: 750, y: 100 }, [LEGEND], 'left', 0],
    ['just right of a tall panel near the top: opens to the right', { x: 320, y: 60 }, [RANKINGS], 'right', 0],
    ['above the time card: still above', { x: 500, y: 590 }, [TIME_CARD], 'top', 0],
  ])('%s', (_name, point, panels, side, slide) => {
    const placed = placeCard(CARD, point, panels as Box[], MAP, OPTS)
    expect(placed.side).toBe(side)
    expect(placed.slide).toBe(slide)
    expect(hiddenArea(placed.box, panels as Box[], MAP)).toBe(0)
  })
})
