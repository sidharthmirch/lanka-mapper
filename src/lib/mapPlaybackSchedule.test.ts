import { describe, expect, it } from 'vitest'
import {
  buildPlaybackSchedule,
  getMapPlaybackFrameIntervalMs,
  getPlaybackStartFrameIndex,
  getTimelinePositionForYear,
  getTimelineYearFromPosition,
  playbackFrameLinearYear,
} from './mapPlaybackSchedule'

describe('buildPlaybackSchedule', () => {
  it('steps through every gap in year order without repeating boundary years', () => {
    const frames = buildPlaybackSchedule([2021, 2019, 2020], 4)

    expect(frames.map(playbackFrameLinearYear)).toEqual([
      2019, 2019.25, 2019.5, 2019.75, 2020, 2020.25, 2020.5, 2020.75, 2021,
    ])
  })

  it('has nothing to play with fewer than two years', () => {
    expect(buildPlaybackSchedule([], 4)).toEqual([])
    expect(buildPlaybackSchedule([2020], 4)).toEqual([])
  })
})

describe('getPlaybackStartFrameIndex', () => {
  const frames = buildPlaybackSchedule([2019, 2020, 2021], 4)

  it('restarts from the beginning when play is pressed on the final year', () => {
    expect(getPlaybackStartFrameIndex(frames, 2021)).toBe(0)
  })

  it('resumes from the current year otherwise', () => {
    expect(playbackFrameLinearYear(frames[getPlaybackStartFrameIndex(frames, 2020)])).toBe(2020)
  })
})

// Sparse series (2000, 2010, 2011) get one evenly spaced slider stop per data
// year instead of a calendar-scaled track. Input is unsorted on purpose.
describe('timeline slider', () => {
  const years = [2011, 2000, 2010]

  it('maps calendar years onto evenly spaced stops, clamped to the range', () => {
    const positions = [1999, 2000, 2005, 2010, 2010.5, 2011, 2015].map((year) =>
      getTimelinePositionForYear(years, year),
    )
    expect(positions).toEqual([0, 0, 0.5, 1, 1.5, 2, 2])
  })

  it('snaps slider positions back to the nearest data year, clamped to the range', () => {
    const snapped = [-1, 0, 0.49, 0.5, 1.49, 1.5, 3].map((position) =>
      getTimelineYearFromPosition(years, position),
    )
    expect(snapped).toEqual([2000, 2000, 2000, 2010, 2010, 2011, 2011])
  })
})

describe('getMapPlaybackFrameIntervalMs', () => {
  it('shortens the frame interval in proportion to speed, floored at 150ms', () => {
    const base = getMapPlaybackFrameIntervalMs(1)

    expect(getMapPlaybackFrameIntervalMs(0.5)).toBe(base * 2)
    expect(getMapPlaybackFrameIntervalMs(2)).toBe(base / 2)
    expect(getMapPlaybackFrameIntervalMs(100)).toBe(150)
  })
})
