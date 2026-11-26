'use client'

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type PointerEvent } from 'react'
import DragIndicatorIcon from '@mui/icons-material/DragIndicator'
import CloseIcon from '@mui/icons-material/Close'
import RestartAltIcon from '@mui/icons-material/RestartAlt'

interface FloatingPanelProps {
  /** Outer positioning classes (absolute placement on the map). */
  className?: string
  /** Hide the panel; when omitted the close affordance is not shown. */
  onClose?: () => void
  /** Accessible name for the panel (drag/close button labels). */
  label: string
  /** Semantic role consumed by map safe-area measurement and visual tests. */
  overlayRole?: string
  children: ReactNode
}

/**
 * Wraps a map overlay card so it can be dragged to reposition and closed.
 * Drag is driven by a pointer-captured grip handle, so it never fights the
 * Leaflet pan beneath; the offset lasts for the session.
 */
export default function FloatingPanel({ className, onClose, label, overlayRole, children }: FloatingPanelProps) {
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const panelRef = useRef<HTMLDivElement | null>(null)
  const drag = useRef<{ px: number; py: number; bx: number; by: number } | null>(null)
  const pendingOffset = useRef<{ x: number; y: number } | null>(null)
  const dragFrame = useRef<number | null>(null)

  const clampOffset = useCallback((next: { x: number; y: number }, current: { x: number; y: number }) => {
    const panel = panelRef.current
    // Clamp to the map canvas, not the parent: a panel docked in an overlay column can still be dragged anywhere on the map.
    const container = panel?.closest<HTMLElement>('#main-content') ?? panel?.parentElement
    if (!panel || !container) return next

    const panelRect = panel.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    return {
      x: Math.min(
        Math.max(next.x, current.x + containerRect.left - panelRect.left),
        current.x + containerRect.right - panelRect.right,
      ),
      y: Math.min(
        Math.max(next.y, current.y + containerRect.top - panelRect.top),
        current.y + containerRect.bottom - panelRect.bottom,
      ),
    }
  }, [])

  const moveBy = (x: number, y: number) => {
    setOffset((current) => clampOffset({ x: current.x + x, y: current.y + y }, current))
  }

  const flushPendingOffset = () => {
    dragFrame.current = null
    const next = pendingOffset.current
    pendingOffset.current = null
    if (!next) return
    setOffset((current) => clampOffset(next, current))
  }

  useEffect(() => () => {
    if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current)
  }, [])

  useEffect(() => {
    const panel = panelRef.current
    // Clamp to the map canvas, not the parent: a panel docked in an overlay column can still be dragged anywhere on the map.
    const container = panel?.closest<HTMLElement>('#main-content') ?? panel?.parentElement
    if (!panel || !container) return

    const keepPanelReachable = () => {
      setOffset((current) => {
        const next = clampOffset(current, current)
        return next.x === current.x && next.y === current.y ? current : next
      })
    }
    const observer = new ResizeObserver(keepPanelReachable)
    observer.observe(container)
    observer.observe(panel)
    keepPanelReachable()
    return () => observer.disconnect()
  }, [clampOffset])

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    drag.current = { px: e.clientX, py: e.clientY, bx: offset.x, by: offset.y }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (!d) return
    pendingOffset.current = { x: d.bx + (e.clientX - d.px), y: d.by + (e.clientY - d.py) }
    if (dragFrame.current === null) {
      dragFrame.current = requestAnimationFrame(flushPendingOffset)
    }
  }
  const endDrag = (e: PointerEvent<HTMLButtonElement>) => {
    drag.current = null
    if (dragFrame.current !== null) {
      cancelAnimationFrame(dragFrame.current)
      flushPendingOffset()
    }
    try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* released */ }
  }
  const onDragKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = e.shiftKey ? 48 : 16
    const delta = e.key === 'ArrowLeft'
      ? [-step, 0]
      : e.key === 'ArrowRight'
        ? [step, 0]
        : e.key === 'ArrowUp'
          ? [0, -step]
          : e.key === 'ArrowDown'
            ? [0, step]
            : null
    if (!delta) return
    e.preventDefault()
    moveBy(delta[0], delta[1])
  }

  return (
    <div
      ref={panelRef}
      data-map-overlay-role={overlayRole}
      className={className}
      style={offset.x || offset.y ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined}
    >
      <div className="map-overlay-handle mb-1 flex shrink-0 items-center justify-between gap-1 rounded border border-rule bg-surface px-0.5 shadow-float">
        <button
          type="button"
          aria-label={`Drag ${label}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onDragKeyDown}
          title="Drag to move. Arrow keys move; Shift + arrow moves farther."
          className="flex h-7 cursor-grab touch-none items-center rounded px-1 text-ink-2 hover:bg-fill hover:text-ink active:cursor-grabbing active:bg-rule"
        >
          <DragIndicatorIcon sx={{ fontSize: 16 }} />
        </button>
        <button
          type="button"
          aria-label={`Reset ${label} position`}
          onClick={() => setOffset({ x: 0, y: 0 })}
          className="flex h-7 w-7 items-center justify-center rounded text-ink-2 hover:bg-fill hover:text-ink active:bg-rule"
        >
          <RestartAltIcon sx={{ fontSize: 15 }} />
        </button>
        {onClose && (
          <button
            type="button"
            aria-label={`Close ${label}`}
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded text-ink-2 hover:bg-fill hover:text-ink active:bg-rule"
          >
            <CloseIcon sx={{ fontSize: 16 }} />
          </button>
        )}
      </div>
      {children}
    </div>
  )
}
