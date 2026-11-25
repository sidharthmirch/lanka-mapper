import { describe, expect, it } from 'vitest'
import { timelineLabelIndices } from './timelineLabels'

/** Left/right pixel extent of each label as the slider draws it (ends anchored, interior centred). */
function extents(indices: Set<number>, count: number, width: number): Array<[number, number]> {
  const per = width / (count - 1)
  return Array.from(indices).sort((a, b) => a - b).map((i) => {
    const x = i * per
    if (i === 0) return [0, 30]
    if (i === count - 1) return [width - 30, width]
    return [x - 15, x + 15]
  })
}

describe('timelineLabelIndices', () => {
  // 15 census years from 1871 to 2024 on rails from a 320px phone to a desktop card.
  it.each([180, 240, 320, 480, 700])('never overlaps labels on a %ipx rail', (width) => {
    const labels = timelineLabelIndices(15, width)
    const spans = extents(labels, 15, width)
    for (let k = 1; k < spans.length; k++) {
      expect(spans[k][0] - spans[k - 1][1], `rail ${width}px`).toBeGreaterThanOrEqual(10)
    }
    expect(labels.has(0)).toBe(true)
  })

  it('labels both ends and some interior years when there is room', () => {
    const labels = timelineLabelIndices(15, 700)
    expect(labels.has(14)).toBe(true)
    expect(labels.size).toBeGreaterThan(4)
  })
})
