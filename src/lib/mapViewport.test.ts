import { describe, expect, it } from 'vitest'
import {
  calculateMapSafeInsets,
  resolveMapViewportPlacement,
  type MapSafeViewport,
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
