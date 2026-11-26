'use client'

import { useEffect } from 'react'

/**
 * Whether the pointer press or key press that is activating something right
 * now had Shift held. Views (Leaflet paths, Recharts dots, SVG marks, table
 * rows) report a region click without the native event, so one capture-phase
 * listener records the modifier and the shared "activate region" handler asks
 * it: Shift+click pins a region for comparison, a plain click selects it.
 */
let shiftHeld = false

const record = (event: PointerEvent | KeyboardEvent | MouseEvent) => {
  shiftHeld = event.shiftKey
}

export function activationHadShift(): boolean {
  return shiftHeld
}

/** Install once at the app root. */
export function useShiftActivation(): void {
  useEffect(() => {
    window.addEventListener('pointerdown', record, true)
    window.addEventListener('click', record, true)
    window.addEventListener('keydown', record, true)
    return () => {
      window.removeEventListener('pointerdown', record, true)
      window.removeEventListener('click', record, true)
      window.removeEventListener('keydown', record, true)
    }
  }, [])
}
