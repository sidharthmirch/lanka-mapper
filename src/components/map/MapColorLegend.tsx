'use client'

import { Box } from '@mui/material'
import type { ColorScale, MeasureSpec } from '@/types'
import { formatValue, measureUnitLabel } from '@/lib/formatDataValue'
import { useAnimatedScalar } from '@/hooks/useAnimatedScalar'
import { REGION_SHADING_GRADIENT_CSS } from '@/lib/uiThemePresets'
import { classColor, type ColorClassing } from '@/lib/colorClasses'

interface MapColorLegendProps {
  colorScale: ColorScale
  measure: MeasureSpec
  /** Values on the map right now; legend stops share their precision. */
  domain: number[]
  /** Metric name when the dataset has several, so the caption says what is shaded. */
  metricLabel?: string | null
  /** Regions on the map without an observation this year. */
  noDataCount?: number
  /** Quantile classes, when the map is shaded by class rather than linearly. */
  classing?: ColorClassing | null
  /** Ramp colours as the map paints them (reversed in the light register). */
  ramp?: string[]
  /** When true, min/max labels ease between frames during map playback. */
  animateValues?: boolean
  animationDurationMs?: number
}

/**
 * Colour-scale key. The unit is named once in the caption; stops are compact
 * (92K · 1.2M · 2.3M) and never truncate. No-data regions get their own swatch
 * so an unshaded district never reads as "low".
 */
export default function MapColorLegend({
  colorScale,
  measure,
  domain,
  metricLabel,
  noDataCount = 0,
  classing = null,
  ramp = [],
  animateValues = false,
  animationDurationMs = 400,
}: MapColorLegendProps) {
  const animMin = useAnimatedScalar(colorScale.min, animateValues, animationDurationMs)
  const animMax = useAnimatedScalar(colorScale.max, animateValues, animationDurationMs)
  const mid = (animMin + animMax) / 2
  const unit = measureUnitLabel(measure, 'legend')
  const caption = [metricLabel, unit].filter(Boolean).join(' · ')

  return (
    <Box
      data-map-overlay-role="legend"
      className="pointer-events-none hidden rounded-md border border-rule/80 bg-surface/95 shadow-[var(--shadow-md)] backdrop-blur-sm min-[480px]:block"
      sx={{ minWidth: 188, maxWidth: 260, px: 1.5, py: 1.25 }}
    >
      <Box className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="term-label">Scale</span>
        {caption ? <span className="unit max-w-[22ch] whitespace-normal text-right leading-snug">{caption}</span> : null}
      </Box>
      {classing && classing.mode === 'quantile' ? (
        <>
          <ul className="space-y-0.5" aria-label="Colour classes">
            {[...classing.classes].reverse().map((c, i, list) => {
              const index = list.length - 1 - i
              const range = c.min === c.max
                ? formatValue(c.min, measure, 'legend', { domain })
                : `${formatValue(c.min, measure, 'legend', { domain })}–${formatValue(c.max, measure, 'legend', { domain })}`
              return (
                <li key={index} className="flex items-center gap-2 text-[12px] leading-snug">
                  <span aria-hidden className="h-3 w-4 shrink-0 rounded-[2px] border border-[var(--border)]" style={{ background: classColor(index, classing.classes.length, ramp) }} />
                  <span className="num text-[var(--ink)]">{range}</span>
                  <span className="num ml-auto pl-2 text-[11px] text-[var(--ink-3)]">{c.count}</span>
                </li>
              )
            })}
          </ul>
          <p className="mt-1 text-[11px] leading-snug text-[var(--ink-3)]">
            {classing.skewed ? 'Quantile classes: values are highly skewed' : 'Quantile classes'}
          </p>
        </>
      ) : (
        <>
          <Box className="mb-1.5 h-2.5 w-full rounded-[3px] border border-[var(--border)]" style={{ background: REGION_SHADING_GRADIENT_CSS }} />
          <Box className="num flex justify-between gap-3 text-[12px] leading-snug text-[var(--ink)]">
            <span>{formatValue(animMin, measure, 'legend', { domain })}</span>
            <span className="text-[var(--ink-2)]">{formatValue(mid, measure, 'legend', { domain })}</span>
            <span className="text-[var(--accent)]">{formatValue(animMax, measure, 'legend', { domain })}</span>
          </Box>
        </>
      )}
      {noDataCount > 0 && (
        <Box className="mt-2 flex items-center gap-2 text-[11px] text-[var(--ink-2)]">
          <span
            aria-hidden
            className="h-2.5 w-4 shrink-0 rounded-[2px] border border-dashed"
            style={{ background: 'var(--no-data)', borderColor: 'var(--no-data-stroke)' }}
          />
          <span>No data</span>
          <span className="num ml-auto text-[var(--ink-3)]">{noDataCount}</span>
        </Box>
      )}
    </Box>
  )
}
