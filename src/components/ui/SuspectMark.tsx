'use client'

import { Tooltip } from '@mui/material'
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline'
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutline'
import { DISTRICTS, PROVINCES } from '@/lib/regions'
import type { ValueQuality } from '@/lib/qualityRegister'

/**
 * The one mark for a value the data-quality register flags or withholds
 * (src/lib/qualityRegister.ts): an outlined icon in the warning ink that opens
 * the reason on hover, keyboard focus or tap, so it reads where the value is and
 * not only on the Sources tab. A suspect value keeps its number and gets the
 * alert glyph; a withheld one has no number and gets the removed glyph.
 */
export default function SuspectMark({ text, size = 13, decorative = false, action = 'flag', focusable = true }: {
  /** "Withheld: upstream value looks wrong (…)" or "Suspect value: …" from `valueQuality`. */
  text: string
  size?: number
  /** The reason is already written next to the mark: hide the icon from assistive tech. */
  decorative?: boolean
  action?: ValueQuality['action']
  /** False inside another control (a ranking row, a legend chip), where a second tab stop would nest. */
  focusable?: boolean
}) {
  const Icon = action === 'withhold' ? RemoveCircleOutlineIcon : ErrorOutlineIcon
  if (decorative) {
    return (
      <span aria-hidden className="inline-flex shrink-0 align-[-2px] text-warn">
        <Icon sx={{ fontSize: size }} />
      </span>
    )
  }
  const cut = text.indexOf(': ')
  const [heading, reason] = cut > 0 ? [text.slice(0, cut), text.slice(cut + 2)] : [action === 'withhold' ? 'Withheld' : 'Suspect value', text]
  return (
    <Tooltip
      arrow
      enterTouchDelay={0}
      leaveTouchDelay={6000}
      title={(
        <span className="block max-w-[17rem] py-0.5 text-s">
          <strong className="block font-bold">{heading}</strong>
          <span className="block first-letter:uppercase">{reason}</span>
          <span className="mt-1 block opacity-80">The full record is on the Sources tab.</span>
        </span>
      )}
    >
      <span
        role="img"
        aria-label={text}
        tabIndex={focusable ? 0 : undefined}
        data-quality-mark={action}
        className="inline-flex h-6 w-6 shrink-0 cursor-help items-center justify-center rounded align-middle text-warn hover:bg-fill focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
      >
        <Icon sx={{ fontSize: size }} />
      </span>
    </Tooltip>
  )
}

/** Regions of this level whose value is withheld right now, with the reason: they have no row, so each view names them. */
export function withheldRegions(
  level: 'district' | 'province' | 'national' | null | undefined,
  qualityAt: ((region: string) => ValueQuality | null) | undefined,
): Array<{ name: string; quality: ValueQuality }> {
  if (!qualityAt || (level !== 'district' && level !== 'province')) return []
  const names: readonly string[] = level === 'province' ? PROVINCES : DISTRICTS
  return names.flatMap((name) => {
    const quality = qualityAt(name)
    return quality?.action === 'withhold' ? [{ name, quality }] : []
  })
}

/** "Withheld: Southern Province (i)": one line a view adds when a region is missing because its value was withheld. */
export function WithheldLine({ level, qualityAt, className = '' }: {
  level: 'district' | 'province' | 'national' | null | undefined
  qualityAt: ((region: string) => ValueQuality | null) | undefined
  className?: string
}) {
  const withheld = withheldRegions(level, qualityAt)
  if (withheld.length === 0) return null
  return (
    <p data-testid="withheld-line" className={`flex flex-wrap items-center gap-x-1 text-s text-ink-2 ${className}`}>
      <span>Withheld:</span>
      {withheld.map(({ name, quality }, i) => (
        <span key={name} className="inline-flex items-center">
          {name}
          <SuspectMark text={quality.text} action="withhold" size={13} />
          {i < withheld.length - 1 ? ',' : ''}
        </span>
      ))}
    </p>
  )
}
