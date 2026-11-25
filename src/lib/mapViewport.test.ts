import { describe, expect, it } from 'vitest'
import {
  calculateMapSafeInsets,
  largestFreeFrame,
  resolveMapViewportPlacement,
  type MapSafeViewport,
  type OverlayRect,
} from './mapViewport'

describe('map viewport placement', () => {
  const desktop: MapSafeViewport = {
    width: 1200,
    height: 760,
    mode: 'desktop',
    rankingsVisible: true,
    legendVisible: true,
    selectionVisible: false,
    timelineVisible: true,
    railVisible: false,
  }

  it('biases Auto to the right of a visible left rankings panel', () => {
    expect(resolveMapViewportPlacement('auto', desktop)).toBe('right')
    const insets = calculateMapSafeInsets('auto', desktop)
    expect(insets.left).toBeGreaterThan(insets.right)
  })

  it.each<[string, Partial<MapSafeViewport>]>([
    ['rankings are hidden', { rankingsVisible: false }],
    ['on mobile, where overlays stack above the map', { mode: 'mobile', width: 390, height: 844 }],
  ])('centers Auto when %s', (_, overrides) => {
    const viewport = { ...desktop, ...overrides }
    expect(resolveMapViewportPlacement('auto', viewport)).toBe('center')
    const insets = calculateMapSafeInsets('auto', viewport)
    expect(insets.left).toBe(insets.right)
  })

  it('keeps explicit placements stable regardless of rankings visibility', () => {
    const hidden = { ...desktop, rankingsVisible: false }
    expect(resolveMapViewportPlacement('left', hidden)).toBe('left')

    // Placement must outweigh the overlay on the side it moves toward.
    const left = calculateMapSafeInsets('left', desktop)
    expect(left.right).toBeGreaterThan(left.left)
    const right = calculateMapSafeInsets('right', hidden)
    expect(right.left).toBeGreaterThan(right.right)
  })

  it('reserves room for the timeline card and the right-side selection readout', () => {
    const base = calculateMapSafeInsets('right', desktop)
    expect(base.bottom).toBeGreaterThan(
      calculateMapSafeInsets('right', { ...desktop, timelineVisible: false }).bottom,
    )
    expect(calculateMapSafeInsets('right', { ...desktop, selectionVisible: true }).right).toBeGreaterThan(
      base.right,
    )
  })
})

describe('the island is fitted into the free area between measured overlays', () => {
  const rankings: OverlayRect = { left: 12, top: 12, right: 312, bottom: 520 }
  const timeline: OverlayRect = { left: 12, top: 470, right: 700, bottom: 588 }
  const shortLegend: OverlayRect = { left: 640, top: 12, right: 872, bottom: 170 }
  const tallLegend: OverlayRect = { left: 640, top: 12, right: 872, bottom: 330 }
  const overlap = (a: OverlayRect, b: OverlayRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

  // [case, canvas, overlays, expected side the legend is avoided on]
  it.each<[string, [number, number], OverlayRect[]]>([
    ['beside rankings, legend short', [884, 600], [rankings, shortLegend, timeline]],
    ['beside rankings, legend tall (the 1280×720 case)', [884, 600], [rankings, tallLegend, timeline]],
    ['wide canvas, tall legend', [1100, 760], [rankings, { ...tallLegend, left: 856, right: 1088 }, { ...timeline, top: 630, bottom: 748 }]],
    ['phone: rankings over the north, legend chip above the timeline', [375, 640], [
      { left: 12, top: 12, right: 260, bottom: 60 },
      { left: 12, top: 470, right: 200, bottom: 506 },
      { left: 12, top: 518, right: 363, bottom: 628 },
    ]],
  ])('%s: the frame clears every overlay', (_label, [width, height], overlays) => {
    const insets = largestFreeFrame(width, height, overlays)
    const frame = { left: insets.left, top: insets.top, right: width - insets.right, bottom: height - insets.bottom }
    expect(frame.right).toBeGreaterThan(frame.left)
    expect(frame.bottom).toBeGreaterThan(frame.top)
    for (const o of overlays) expect(overlap(frame, o), JSON.stringify(o)).toBe(false)
  })

  it('picks the placement that draws the island larger', () => {
    // Under a tall legend the band beside it is too narrow; below it is too short: the larger island wins.
    const besideOrBelow = largestFreeFrame(884, 600, [rankings, tallLegend, timeline])
    const width = 884 - besideOrBelow.left - besideOrBelow.right
    const height = 600 - besideOrBelow.top - besideOrBelow.bottom
    const size = Math.min(width, height / 1.66)
    const beside = Math.min(640 - 12 - 324, (470 - 12 - 20) / 1.66)
    expect(size).toBeGreaterThanOrEqual(beside - 0.5)
  })

  it('auto placement uses the measured frame; centre mirrors it', () => {
    const viewport: MapSafeViewport = {
      width: 884, height: 600, mode: 'desktop', rankingsVisible: true, legendVisible: true,
      selectionVisible: false, timelineVisible: true, railVisible: false, obstacles: [rankings, tallLegend, timeline],
    }
    expect(calculateMapSafeInsets('auto', viewport)).toEqual(largestFreeFrame(884, 600, viewport.obstacles!))
    const centred = calculateMapSafeInsets('auto', { ...viewport, rankingsVisible: false, obstacles: [tallLegend, timeline] })
    expect(centred.left).toBe(centred.right)
  })
})
