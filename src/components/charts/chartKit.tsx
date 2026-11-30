'use client'

import { useEffect, useLayoutEffect, useState } from 'react'

/**
 * Shared pieces for every chart: d3 computes (scales, paths, nearest point,
 * in `chartScales.ts`), React renders the SVG. Nothing here touches the DOM
 * directly, so charts still render on the server, theme through CSS
 * variables and stay testable.
 */
export { bandPath, nearestIndex, seriesPath, slotScale, spacedTicks, tickScale, yearScale } from './chartScales'

/**
 * Width and height of an element, kept current with a ResizeObserver. Returns
 * a callback ref, so an element that mounts later (after a lens switch) is
 * still observed, plus the element itself.
 */
export function useElementSize<T extends HTMLElement>() {
  const [el, setEl] = useState<T | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    if (!el) return undefined
    const update = () => setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }))
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [setEl, size, el] as const
}

/** Layout effect in the browser, plain effect on the server (static export), for placing tooltips before paint. */
export const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/**
 * Horizontal value grid with its labels: dotted rules (DESIGN.md, Charts) and
 * each tick's text either left of the plot or centred above its rule.
 */
export function ValueGrid({
  ticks,
  y,
  x0,
  x1,
  format,
  labels = 'left',
  solidZero = false,
}: {
  ticks: readonly number[]
  y: (v: number) => number
  x0: number
  x1: number
  format: (v: number) => string
  labels?: 'left' | 'centre'
  solidZero?: boolean
}) {
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x0} x2={x1} y1={y(t)} y2={y(t)} stroke="var(--rule)" strokeDasharray={solidZero && t === 0 ? undefined : '2 4'} />
          {labels === 'left'
            ? <text x={x0 - 6} y={y(t) + 4} textAnchor="end" fontSize={12} fill="var(--ink-2)" className="num">{format(t)}</text>
            : <text x={(x0 + x1) / 2} y={y(t) - 3} textAnchor="middle" fontSize={11} fill="var(--ink-3)" className="num">{format(t)}</text>}
        </g>
      ))}
    </g>
  )
}
