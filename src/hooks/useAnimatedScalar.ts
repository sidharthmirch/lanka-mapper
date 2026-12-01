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
  /** While `enabled`, round the returned value to an integer: last-decimal churn looks jittery in playback; easing still runs at full precision. */
  roundWhileActive?: boolean
}

/** Tracks `target` with an exponential follow (an ease restarted on every playback frame overlaps and bounces), reading the latest target each animation frame with a time constant scaled to the frame interval. Snaps to `target` when `enabled` turns false. */
export function useAnimatedScalar(
  target: number,
  enabled: boolean,
  durationMs: number,
  options?: AnimatedScalarOptions,
): number {
  const [display, setDisplay] = useState(target)
  const displayRef = useRef(target)
  const targetRef = useRef(target)
  const round = options?.roundWhileActive === true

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
      const current = displayRef.current
      const goal = targetRef.current
      if (current === goal) return
      let next = current + (goal - current) * k
      if (Math.abs(goal - next) <= Math.abs(goal) * 1e-9) next = goal
      displayRef.current = next
      // No re-render when the value the caller sees is unchanged.
      if (round && Math.round(next) === Math.round(current)) return
      setDisplay(next)
    }

    return subscribeToSharedFrames(tick)
  }, [enabled, durationMs, round])

  useEffect(() => {
    if (!enabled) {
      displayRef.current = target
      setDisplay(target)
    }
  }, [target, enabled])

  const base = enabled ? display : target
  return round && enabled ? Math.round(base) : base
}
