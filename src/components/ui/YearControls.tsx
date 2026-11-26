'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Menu, MenuItem, Slider } from '@mui/material'
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown'
import { getTimelinePositionForYear, getTimelineYearFromPosition } from '@/lib/mapPlaybackSchedule'
import { timelineLabelIndices } from '@/lib/timelineLabels'

/** The current year on the signal plate. Size (text-year, text-title) is set by the caller. */
export const YEAR_PLATE = 'num inline-flex items-center rounded border border-plate-edge bg-plate px-1.5 font-cond font-bold text-plate-ink'

interface YearPlateButtonProps {
  /** Text on the plate; during playback this is the rounded live year. */
  label: string
  /** Data years, ascending. */
  years: number[]
  /** The data year marked as current in the list. */
  value: number
  disabled?: boolean
  onChange: (year: number) => void
  className?: string
  /** Open the list upward, for a control near the bottom of the screen. */
  openAbove?: boolean
  'data-testid'?: string
}

/**
 * The year plate doubles as a jump list: a click opens every data year, so a
 * long series is one pick away instead of many steps or a fine drag.
 */
export function YearPlateButton({ label, years, value, disabled = false, onChange, className = '', openAbove = false, 'data-testid': testId }: YearPlateButtonProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const open = anchor !== null
  return (
    <>
      <button
        type="button"
        data-testid={testId}
        aria-label={`Year ${label}. Choose a year`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={(e) => setAnchor(e.currentTarget)}
        className={`${YEAR_PLATE} gap-0.5 pr-0.5 hover:border-ink active:brightness-95 disabled:cursor-not-allowed ${className}`}
      >
        <span>{label}</span>
        <ArrowDropDownIcon aria-hidden sx={{ fontSize: '0.8em', transition: 'transform 0.15s ease', transform: open ? 'rotate(180deg)' : 'none' }} />
      </button>
      <Menu
        anchorEl={anchor}
        open={open}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: openAbove ? 'top' : 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: openAbove ? 'bottom' : 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { maxHeight: 320, minWidth: 96, my: 0.5 } } }}
        MenuListProps={{ dense: true, 'aria-label': 'Data years' }}
      >
        {years.map((y) => (
          <MenuItem
            key={y}
            selected={y === value}
            onClick={() => {
              setAnchor(null)
              if (y !== value) onChange(y)
            }}
            className="num mx-1 my-0.5 rounded"
          >
            {y}
          </MenuItem>
        ))}
      </Menu>
    </>
  )
}

const railSx = {
  py: 0,
  color: 'var(--ink)',
  overflow: 'visible',
  '&.MuiSlider-marked': { marginBottom: '24px' },
  '& .MuiSlider-rail': { opacity: 1, height: 4, borderRadius: 0, backgroundColor: 'var(--rule)' },
  '& .MuiSlider-track': { border: 'none', height: 4, borderRadius: 0, backgroundColor: 'var(--ink-2)' },
  '& .MuiSlider-thumb': {
    width: 14,
    height: 14,
    borderRadius: '3px',
    backgroundColor: 'var(--plate)',
    border: '2px solid var(--ink)',
    boxShadow: 'none',
    '&::before': { boxShadow: 'none' },
    '&:hover': { boxShadow: '0 0 0 3px var(--rule)' },
    '&.Mui-focusVisible': { boxShadow: 'none', outline: '2px solid var(--focus)', outlineOffset: '2px' },
    '&.Mui-active': { boxShadow: '0 0 0 4px var(--rule)' },
  },
  '& .MuiSlider-thumb.Mui-disabled': { width: 14, height: 14, backgroundColor: 'var(--plate)', border: '2px solid var(--ink)' },
  '& .MuiSlider-mark': { display: 'none' },
  '& .MuiSlider-markLabel': {
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums lining-nums',
    color: 'var(--ink-3)',
    whiteSpace: 'nowrap',
    top: '20px',
    transform: 'translateX(-50%)',
  },
  '& .MuiSlider-markLabel[data-index="0"]': { transform: 'translateX(0)' },
} as const

// Phones: the rail takes the row's height and the end labels tuck under it.
const compactRailSx = {
  ...railSx,
  minHeight: 36,
  '@media (pointer: coarse)': { py: 0 },
  '&.MuiSlider-marked': { marginBottom: '12px' },
  '& .MuiSlider-markLabel': { ...railSx['& .MuiSlider-markLabel'], top: '31px' },
} as const

interface YearSliderProps {
  /** Data years, ascending. */
  years: number[]
  /** Calendar year shown by the thumb; fractional while playback interpolates. */
  value: number
  disabled?: boolean
  /** Continuous thumb movement for playback; whole stops otherwise. */
  fine?: boolean
  compact?: boolean
  ariaLabel: string
  onChange: (year: number) => void
  className?: string
}

/**
 * One evenly spaced stop per data year, labelled as densely as the rail
 * width allows without overlap. Shared by the map's time card and the table.
 */
export function YearSlider({ years, value, disabled = false, fine = false, compact = false, ariaLabel, onChange, className }: YearSliderProps) {
  const railRef = useRef<HTMLDivElement | null>(null)
  const [railWidth, setRailWidth] = useState(0)
  useEffect(() => {
    const el = railRef.current
    if (!el) return undefined
    const update = () => setRailWidth(el.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const max = Math.max(0, years.length - 1)
  const marks = useMemo(() => {
    const labelled = timelineLabelIndices(years.length, railWidth)
    return years.map((year, index) => ({ value: index, label: labelled.has(index) ? `${year}` : undefined }))
  }, [years, railWidth])
  const base = compact ? compactRailSx : railSx
  const sx = { ...base, [`& .MuiSlider-markLabel[data-index="${max}"]`]: { transform: 'translateX(-100%)' } }

  return (
    <Box ref={railRef} className={className}>
      <Slider
        value={getTimelinePositionForYear(years, value)}
        min={0}
        max={max}
        marks={marks}
        step={fine ? 0.01 : 1}
        disabled={disabled}
        size="small"
        aria-label={ariaLabel}
        getAriaValueText={(position) => String(getTimelineYearFromPosition(years, position))}
        onChange={(_, position) => {
          if (typeof position !== 'number') return
          const year = getTimelineYearFromPosition(years, position)
          if (year !== value) onChange(year)
        }}
        sx={sx}
      />
    </Box>
  )
}
