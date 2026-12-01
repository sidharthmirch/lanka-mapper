'use client'

import { useId, useRef, type KeyboardEvent } from 'react'
import { useMediaQuery } from '@mui/material'
import { PLOT_LENS_LABELS, type LensOption, type PlotLensId } from '@/lib/plotLens'

interface LensSwitchProps {
  options: LensOption[]
  /** The stored choice; null = Auto. */
  chosen: PlotLensId | null
  /** What Auto resolves to for this data. */
  autoLens: PlotLensId
  autoReason: string
  /** The lens actually drawn. */
  shown: PlotLensId
  shownReason: string
  /** A chosen lens this data does not offer (it fell back to Auto). */
  fallbackNote: string | null
  onChange: (lens: PlotLensId | null) => void
}

/** Withheld lenses worth showing as disabled: the ones a reader is likely to look for. */
const SHOW_WHEN_WITHHELD: ReadonlySet<PlotLensId> = new Set<PlotLensId>(['stacked', 'share'])

type Item = { key: string; lens: PlotLensId | null; label: string; available: boolean; reason: string }

/**
 * The Plots lens switch: a radiogroup of the lenses this data offers, Auto
 * first (it names what it resolved to). The current one sits on the plate.
 * Arrow keys move between options (roving tabindex); disabled options carry
 * their reason as the accessible description.
 */
export default function LensSwitch({ options, chosen, autoLens, autoReason, shown, shownReason, fallbackNote, onChange }: LensSwitchProps) {
  const groupId = useId()
  const phone = useMediaQuery('(max-width: 767px)')
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const multi = options.filter((o) => o.available).length > 1
  const items: Item[] = [
    { key: 'auto', lens: null, label: `Auto: ${PLOT_LENS_LABELS[autoLens]}`, available: true, reason: autoReason },
    ...options
      // Auto already names its lens; that lens appears on its own only once chosen explicitly.
      .filter((o) => o.id !== autoLens || chosen === o.id)
      .filter((o) => o.available || (SHOW_WHEN_WITHHELD.has(o.id) && options.filter((x) => x.available).length > 2))
      .map((o) => ({ key: o.id, lens: o.id, label: o.label, available: o.available, reason: o.reason })),
  ]
  const checkedKey = chosen === null || !options.find((o) => o.id === chosen)?.available ? 'auto' : chosen
  const enabled = items.map((it, i) => (it.available ? i : -1)).filter((i) => i >= 0)

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const at = enabled.indexOf(index)
    let next: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = enabled[(at + 1) % enabled.length]
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = enabled[(at - 1 + enabled.length) % enabled.length]
    else if (e.key === 'Home') next = enabled[0]
    else if (e.key === 'End') next = enabled[enabled.length - 1]
    if (next === null || next === undefined) return
    e.preventDefault()
    refs.current[next]?.focus()
    onChange(items[next].lens)
  }

  if (!multi) {
    return <p className="mb-2 text-s text-ink-3"><span className="font-semibold text-ink-2">{PLOT_LENS_LABELS[shown]}</span> · {shownReason}</p>
  }

  // Phones: the chips would wrap to several rows before the chart starts, so the choice is one menu.
  if (phone) {
    return (
      <div className="mb-2">
        <span className="flex items-center gap-2">
          <label htmlFor={`${groupId}-select`} className="text-s text-ink-2">Change chart</label>
          <select
            id={`${groupId}-select`}
            data-testid="lens-switch"
            data-touch-target
            value={checkedKey}
            aria-describedby={`${groupId}-why`}
            onChange={(e) => onChange(items.find((it) => it.key === e.target.value)?.lens ?? null)}
            className="h-8 min-w-0 flex-1 rounded border border-rule-strong bg-surface px-1.5 text-m font-semibold text-ink hover:border-ink"
          >
            {items.filter((it) => it.available).map((it) => <option key={it.key} value={it.key}>{it.label}</option>)}
          </select>
        </span>
        <p id={`${groupId}-why`} className="mt-1 text-s text-ink-3">
          {fallbackNote ? <span className="text-ink-2">{fallbackNote} </span> : null}
          {shownReason}
        </p>
      </div>
    )
  }

  return (
    <div className="mb-2">
      <div role="radiogroup" aria-label="Chart form" aria-describedby={`${groupId}-why`} className="flex flex-wrap gap-1" data-testid="lens-switch">
        {items.map((it, i) => {
          const checked = it.key === checkedKey
          return (
            <button
              key={it.key}
              ref={(el) => { refs.current[i] = el }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-disabled={!it.available || undefined}
              aria-describedby={!it.available ? `${groupId}-${it.key}` : undefined}
              tabIndex={checked ? 0 : -1}
              data-touch-target
              data-lens={it.key}
              title={it.reason}
              onClick={() => { if (it.available) onChange(it.lens) }}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`min-h-[30px] rounded border px-2 text-s ${
                checked
                  ? 'option-on'
                  : it.available
                    ? 'border-transparent bg-fill font-semibold text-ink-2 hover:bg-rule hover:text-ink active:bg-rule-strong'
                    : 'cursor-not-allowed border-dashed border-rule-strong bg-surface text-ink-3 line-through decoration-1'
              } focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus`}
            >
              {it.label}
              {!it.available && <span id={`${groupId}-${it.key}`} className="sr-only">Not available: {it.reason}</span>}
            </button>
          )
        })}
      </div>
      <p id={`${groupId}-why`} className="mt-1 text-s text-ink-3">
        {fallbackNote ? <span className="text-ink-2">{fallbackNote} </span> : null}
        <span className="font-semibold text-ink-2">{PLOT_LENS_LABELS[shown]}</span> · {shownReason}
      </p>
    </div>
  )
}
