'use client'

import { useEffect } from 'react'

/** Whether the press now activating something had Shift held. Views (Leaflet paths, Recharts dots, table rows) report clicks without the native event, so one capture-phase listener records the modifier for the shared "activate region" handler: Shift+click pins, plain click selects. */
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
