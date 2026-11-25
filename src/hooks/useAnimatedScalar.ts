'use client'

import { useEffect, useRef, useState } from 'react'

type FrameSubscriber = (timestamp: number) => void

const frameSubscribers = new Set<FrameSubscriber>()
let sharedFrameId: number | null = null

function runSharedFrame(timestamp: number) {
  frameSubscribers.forEach((subscriber) => subscriber(timestamp))
  sharedFrameId = frameSubscribers.size > 0 ? requestAnimationFrame(runSharedFrame) : null
}

function subscribeToSharedFrames(subscriber: FrameSubscriber) {
  frameSubscribers.add(subscriber)
  if (sharedFrameId === null) sharedFrameId = requestAnimationFrame(runSharedFrame)

  return () => {
    frameSubscribers.delete(subscriber)
    if (frameSubscribers.size === 0 && sharedFrameId !== null) {
      cancelAnimationFrame(sharedFrameId)
      sharedFrameId = null
    }
  }
}

export interface AnimatedScalarOptions {
  /**
   * While `enabled`, round the returned value to an integer: churn in the last
   * decimals looks jittery during playback, and the easing itself still runs
   * at full precision.
   */
  roundWhileActive?: boolean
}

/**
 * Smoothly tracks `target` with an exponential follow. An ease restarted on
 * every new target (each playback frame) overlaps itself and bounces; the
 * follow reads the latest target every animation frame instead, with a time
 * constant scaled to the playback frame interval. When `enabled` turns false
 * the display snaps to `target`.
 */
export function useAnimatedScalar(
  target: number,
  enabled: boolean,
  durationMs: number,
  options?: AnimatedScalarOptions,
): number {
  const [display, setDisplay] = useState(target)
  const displayRef = useRef(target)
  const targetRef = useRef(target)

  useEffect(() => {
    targetRef.current = target
  }, [target])

  useEffect(() => {
    if (!enabled) {
      return
    }

    // durationMs / 3 covers ~95% of the remaining distance in one playback frame.
    const tau = Math.max(16, durationMs / 3)
    let last = performance.now()

    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - last))
      last = now
      const k = 1 - Math.exp(-dt / tau)
      const next = displayRef.current + (targetRef.current - displayRef.current) * k
      displayRef.current = next
      setDisplay(next)
    }

    return subscribeToSharedFrames(tick)
  }, [enabled, durationMs])

  useEffect(() => {
    if (!enabled) {
      displayRef.current = target
      setDisplay(target)
    }
  }, [target, enabled])

  const base = enabled ? display : target
  return options?.roundWhileActive && enabled ? Math.round(base) : base
}
