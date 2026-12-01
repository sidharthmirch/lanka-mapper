/** Frames between each consecutive pair of data years (linear interpolation). */
export const FRAMES_PER_GAP = 12

/** Base ms per animation frame at 1× speed: 12 frames × 200 ms = 2.4 s from one data year to the next. */
const MAP_PLAYBACK_BASE_MS = 200
/** Shortest frame: below this the map restyles faster than it can paint. */
const MAP_PLAYBACK_MIN_MS = 100

/** Playback speed multiplier to a setInterval duration (ms). */
export function getMapPlaybackFrameIntervalMs(speed: number): number {
  return Math.max(MAP_PLAYBACK_MIN_MS, Math.round(MAP_PLAYBACK_BASE_MS / speed))
}

/** Time from one data year to the next at a speed (ms), as the reader sees it. */
export function getMapPlaybackStepMs(speed: number): number {
  return getMapPlaybackFrameIntervalMs(speed) * FRAMES_PER_GAP
}

export type PlaybackFrame = { y0: number; y1: number; t: number }

/** Expand sorted data years into frames with t ∈ [0, 1] between each pair, without duplicate boundary frames. */
export function buildPlaybackSchedule(sortedYears: number[], framesPerGap: number): PlaybackFrame[] {
  const sorted = [...sortedYears].sort((a, b) => a - b)
  if (sorted.length < 2) {
    return []
  }
  const out: PlaybackFrame[] = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const y0 = sorted[i]
    const y1 = sorted[i + 1]
    for (let f = 0; f <= framesPerGap; f++) {
      if (i > 0 && f === 0) {
        continue
      }
      out.push({ y0, y1, t: f / framesPerGap })
    }
  }
  return out
}

/** Calendar year along the segment y0→y1 (fractional); drives the scrubber thumb during playback. */
export function playbackFrameLinearYear(frame: PlaybackFrame): number {
  return frame.y0 + (frame.y1 - frame.y0) * frame.t
}

function sortedTimelineYears(years: number[]): number[] {
  return [...years].sort((a, b) => a - b)
}

/** Calendar year to ordinal timeline position: keeps sparse series visually even while interpolating within each real gap. */
export function getTimelinePositionForYear(years: number[], year: number): number {
  const sorted = sortedTimelineYears(years)
  if (sorted.length < 2) return 0
  if (year <= sorted[0]) return 0
  const lastIndex = sorted.length - 1
  if (year >= sorted[lastIndex]) return lastIndex

  for (let index = 0; index < lastIndex; index++) {
    const y0 = sorted[index]
    const y1 = sorted[index + 1]
    if (year <= y1) {
      const gap = y1 - y0
      if (gap <= 0) return index
      return index + (year - y0) / gap
    }
  }

  return lastIndex
}

/** Ordinal slider position back to the closest data year. */
export function getTimelineYearFromPosition(years: number[], position: number): number {
  const sorted = sortedTimelineYears(years)
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round(position)))
  return sorted[index]
}

export function getPlaybackStartFrameIndex(schedule: PlaybackFrame[], currentYear: number): number {
  if (schedule.length === 0) return 0
  const finalYear = playbackFrameLinearYear(schedule[schedule.length - 1])
  if (currentYear >= finalYear) return 0
  const idx = schedule.findIndex((frame) => playbackFrameLinearYear(frame) >= currentYear)
  return idx === -1 ? 0 : idx
}
