import type { KeyboardEvent } from 'react'

const NEXT = new Set(['ArrowRight', 'ArrowDown'])
const PREV = new Set(['ArrowLeft', 'ArrowUp'])

/**
 * Arrow keys for a `role="radiogroup"` of `role="radio"` buttons (the ARIA
 * radio pattern): Right/Down and Left/Up move to the next or previous enabled
 * option and choose it, Home/End jump to the ends. Put it on the group's
 * `onKeyDown`; Tab, Enter and Space keep working as before.
 */
export function onRadioGroupKeyDown(event: KeyboardEvent<HTMLElement>): void {
  const { key } = event
  if (!NEXT.has(key) && !PREV.has(key) && key !== 'Home' && key !== 'End') return
  const radios = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled]):not([aria-disabled="true"])'),
  )
  const index = radios.indexOf(document.activeElement as HTMLElement)
  if (index < 0 || radios.length === 0) return
  event.preventDefault()
  const n = radios.length
  const next = key === 'Home' ? 0 : key === 'End' ? n - 1 : NEXT.has(key) ? (index + 1) % n : (index - 1 + n) % n
  radios[next].focus()
  radios[next].click()
}
