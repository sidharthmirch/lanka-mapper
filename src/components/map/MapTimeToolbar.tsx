'use client'

import { useMemo, useState } from 'react'
import { Box, IconButton, Tooltip } from '@mui/material'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import PauseIcon from '@mui/icons-material/Pause'
import LoopIcon from '@mui/icons-material/Loop'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import RemoveIcon from '@mui/icons-material/Remove'
import AddIcon from '@mui/icons-material/Add'
import TuneIcon from '@mui/icons-material/Tune'
import { YEAR_PLATE, YearPlateButton, YearSlider } from '@/components/ui/YearControls'
import { yearSpan } from '@/lib/timelineLabels'

export type MapPlaybackSpeed = 0.5 | 1 | 1.5 | 2

const SPEEDS: MapPlaybackSpeed[] = [0.5, 1, 1.5, 2]

interface MapTimeToolbarProps {
  currentYear: number
  /** Fractional calendar year while map playback is running (thumb + label track interpolated time). */
  playbackLinearYear?: number | null
  years: number[]
  loading: boolean
  canPlayback: boolean
  playbackActive: boolean
  onTogglePlayback: () => void
  playbackSpeed: MapPlaybackSpeed
  onPlaybackSpeedChange: (speed: MapPlaybackSpeed) => void
  loopEnabled: boolean
  onLoopChange: (enabled: boolean) => void
  onYearChange: (year: number) => void
  /**
   * Phones: one row (year, play, scrubber); stepping, loop and speed sit
   * behind a disclosure so the map keeps most of the screen.
   */
  compact?: boolean
}


const transportButtonSx = {
  width: 34,
  height: 34,
  minWidth: 34,
  padding: 0,
  borderRadius: '3px',
  border: '1px solid var(--rule-strong)',
  backgroundColor: 'var(--surface)',
  color: 'var(--ink)',
  '&:hover': { backgroundColor: 'var(--fill)', borderColor: 'var(--ink)' },
  '&:active': { backgroundColor: 'var(--rule)' },
  '&.Mui-disabled': { color: 'var(--ink-3)', opacity: 0.45, borderColor: 'var(--rule)' },
} as const

export default function MapTimeToolbar({
  currentYear,
  playbackLinearYear = null,
  years,
  loading,
  canPlayback,
  playbackActive,
  onTogglePlayback,
  playbackSpeed,
  onPlaybackSpeedChange,
  loopEnabled,
  onLoopChange,
  onYearChange,
  compact = false,
}: MapTimeToolbarProps) {
  const [moreOpen, setMoreOpen] = useState(false)
  const sortedYears = useMemo(() => [...years].sort((a, b) => a - b), [years])
  const scrubbing = playbackActive && playbackLinearYear != null
  const liveYear = scrubbing ? (playbackLinearYear as number) : currentYear
  /** Whole years only: fractional playback time would flicker the digits. */
  const headerYearText = String(Math.round(liveYear))

  const hasMultipleYears = sortedYears.length > 1
  const currentIndex = useMemo(() => {
    if (sortedYears.length === 0) return 0
    // Nearest data year to the live (possibly fractional) position.
    let best = 0
    let bestD = Infinity
    sortedYears.forEach((y, i) => {
      const d = Math.abs(y - liveYear)
      if (d < bestD) {
        bestD = d
        best = i
      }
    })
    return best
  }, [sortedYears, liveYear])

  const atFirst = currentIndex <= 0
  const atLast = currentIndex >= sortedYears.length - 1
  const stepDisabled = loading || playbackActive
  const speedIndex = SPEEDS.indexOf(playbackSpeed)
  const canSlowDown = speedIndex > 0
  const canSpeedUp = speedIndex < SPEEDS.length - 1

  // Single-year datasets: nothing to scrub, so the card is a readout.
  if (!hasMultipleYears) {
    return (
      <Box className="rounded border border-rule bg-surface px-2.5 py-1.5 shadow-float">
        <Box className="flex items-center gap-3">
          <span className={`${YEAR_PLATE} ${compact ? 'text-title' : 'text-year'}`}>{currentYear}</span>
          <span className="text-s text-ink-2">Only year published</span>
        </Box>
      </Box>
    )
  }

  const yearReadout = (
    <Box className="flex items-center gap-2">
      {/* The plate is the largest numeral on the page; phones step it down so the scrubber keeps its width. */}
      <YearPlateButton
        data-testid="time-card-year"
        label={headerYearText}
        years={sortedYears}
        value={sortedYears[currentIndex] ?? currentYear}
        disabled={stepDisabled}
        onChange={onYearChange}
        openAbove
        className={compact ? 'text-title' : 'text-year'}
      />
      {!compact && (
        <span className="num hidden text-s text-ink-2 sm:inline">
          {yearSpan(sortedYears[0], sortedYears[sortedYears.length - 1])}
        </span>
      )}
    </Box>
  )

  const previousButton = (
    <Tooltip title="Previous year">
      <span>
        <IconButton
          size="small"
          aria-label="Previous year"
          disabled={stepDisabled || atFirst}
          onClick={() => onYearChange(sortedYears[Math.max(0, currentIndex - 1)])}
          sx={transportButtonSx}
        >
          <ChevronLeftIcon sx={{ fontSize: 20 }} />
        </IconButton>
      </span>
    </Tooltip>
  )

  const playButton = (
    <Tooltip title={playbackActive ? 'Pause' : 'Play'}>
      <span>
        <IconButton
          onClick={onTogglePlayback}
          disabled={!canPlayback || loading}
          aria-label={playbackActive ? 'Pause map time animation' : 'Play map time animation'}
          sx={{
            width: 40,
            height: 40,
            borderRadius: '3px',
            border: '1px solid var(--ink)',
            backgroundColor: 'var(--ink)',
            color: 'var(--ground)',
            '&:hover': { backgroundColor: 'var(--ink-2)', borderColor: 'var(--ink-2)' },
            '&:active': { backgroundColor: 'var(--ink-3)' },
            // At night the button recedes so the yellow year plate stays the brightest.
            '[data-theme="dark"] &': {
              backgroundColor: 'var(--fill)',
              borderColor: 'var(--rule-strong)',
              color: 'var(--ink)',
              '&:hover': { backgroundColor: 'var(--rule)' },
            },
            '&.Mui-disabled': {
              color: 'var(--ink-3)',
              opacity: 0.45,
              borderColor: 'var(--rule)',
              backgroundColor: 'var(--fill)',
            },
          }}
        >
          {playbackActive ? <PauseIcon sx={{ fontSize: 22 }} /> : <PlayArrowIcon sx={{ fontSize: 22 }} />}
        </IconButton>
      </span>
    </Tooltip>
  )

  const nextButton = (
    <Tooltip title="Next year">
      <span>
        <IconButton
          size="small"
          aria-label="Next year"
          disabled={stepDisabled || atLast}
          onClick={() => onYearChange(sortedYears[Math.min(sortedYears.length - 1, currentIndex + 1)])}
          sx={transportButtonSx}
        >
          <ChevronRightIcon sx={{ fontSize: 20 }} />
        </IconButton>
      </span>
    </Tooltip>
  )

  const loopButton = (
    <Tooltip title={loopEnabled ? 'Loop on' : 'Loop off'}>
      <span>
        <IconButton
          size="small"
          aria-label={loopEnabled ? 'Disable looping' : 'Enable looping'}
          aria-pressed={loopEnabled}
          disabled={loading}
          onClick={() => onLoopChange(!loopEnabled)}
          sx={loopEnabled
            ? {
                // Engaged: ink-reversed (.toggle-on); at night the well with an ink edge.
                ...transportButtonSx,
                color: 'var(--ground)',
                borderColor: 'var(--ink)',
                backgroundColor: 'var(--ink)',
                '&:hover': { backgroundColor: 'var(--ink-2)', borderColor: 'var(--ink-2)' },
                '[data-theme="dark"] &': {
                  color: 'var(--ink)',
                  borderColor: 'var(--ink)',
                  backgroundColor: 'var(--fill)',
                  '&:hover': { backgroundColor: 'var(--rule)' },
                },
              }
            : transportButtonSx}
        >
          <LoopIcon sx={{ fontSize: 17 }} />
        </IconButton>
      </span>
    </Tooltip>
  )

  const speedGroup = (
    <Box
      role="group"
      aria-label="Playback speed"
      className="flex items-center overflow-hidden rounded border border-rule-strong bg-surface"
    >
      <Tooltip title="Slower playback">
        <span>
          <IconButton
            size="small"
            aria-label="Slower playback"
            disabled={loading || !canSlowDown}
            onClick={() => onPlaybackSpeedChange(SPEEDS[speedIndex - 1])}
            sx={{ ...transportButtonSx, width: 30, height: 30, minWidth: 30, border: 'none', borderRadius: 0 }}
          >
            <RemoveIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </span>
      </Tooltip>
      <span className="num min-w-9 px-1 text-center text-s font-semibold text-ink">
        {playbackSpeed}×
      </span>
      <Tooltip title="Faster playback">
        <span>
          <IconButton
            size="small"
            aria-label="Faster playback"
            disabled={loading || !canSpeedUp}
            onClick={() => onPlaybackSpeedChange(SPEEDS[speedIndex + 1])}
            sx={{ ...transportButtonSx, width: 30, height: 30, minWidth: 30, border: 'none', borderRadius: 0 }}
          >
            <AddIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </span>
      </Tooltip>
    </Box>
  )

  const slider = (
    <YearSlider
      years={sortedYears}
      value={liveYear}
      fine={scrubbing}
      compact={compact}
      disabled={loading || playbackActive}
      ariaLabel="Timeline year scrubber"
      onChange={onYearChange}
      // Phones: the scrubber is too short for year labels, and a lone first-year label sat under the thumb; the range is in the controls row below and the plate's year list.
      className={compact ? 'min-w-0 flex-1 px-1.5 [&_.MuiSlider-markLabel]:hidden' : 'mt-2 px-1'}
    />
  )

  if (compact) {
    return (
      <Box
        data-testid="map-time-toolbar"
        className="w-full rounded border border-rule bg-surface px-2 pb-1 pt-1.5 shadow-float"
      >
        <Box className="flex items-center gap-2.5">
          {yearReadout}
          {playButton}
          {slider}
          <IconButton
            size="small"
            aria-label="More playback controls"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((v) => !v)}
            sx={moreOpen ? { ...transportButtonSx, borderColor: 'var(--ink)', backgroundColor: 'var(--fill)' } : transportButtonSx}
          >
            <TuneIcon sx={{ fontSize: 17 }} />
          </IconButton>
        </Box>
        {moreOpen && (
          <Box className="mb-1.5 mt-1 flex flex-wrap items-center gap-1.5">
            {previousButton}
            {nextButton}
            {loopButton}
            <span className="num text-s text-ink-2">{yearSpan(sortedYears[0], sortedYears[sortedYears.length - 1])}</span>
            <Box className="ml-auto">{speedGroup}</Box>
          </Box>
        )}
      </Box>
    )
  }

  return (
    <Box
      data-testid="map-time-toolbar"
      className="w-full rounded border border-rule bg-surface px-3 py-2 shadow-float"
    >
      <Box className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {yearReadout}
        <Box className="flex items-center gap-1.5">
          {previousButton}
          {playButton}
          {nextButton}
          {loopButton}
        </Box>
        <Box className="ml-auto flex items-center">
          {speedGroup}
        </Box>
      </Box>
      {slider}
    </Box>
  )
}
