'use client'

import { useState, type KeyboardEvent } from 'react'
import { IconButton, Popover, Tooltip } from '@mui/material'
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined'
import CheckIcon from '@mui/icons-material/Check'
import { useAppStore } from '@/store'
import { ACCENT_PRESETS, GRADIENT_PRESETS } from '@/lib/uiThemePresets'

interface AppearanceMenuProps {
  isDark: boolean
  onSetDark: (dark: boolean) => void
}

/** Arrow keys move through a radio group, as a native radio set would. */
function radioKeys(event: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) return
  const radios = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
  const index = radios.indexOf(document.activeElement as HTMLButtonElement)
  if (index === -1) return
  event.preventDefault()
  const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
  const next = radios[(index + delta + radios.length) % radios.length]
  next.focus()
  next.click()
}

function Swatch({
  label,
  checked,
  background,
  wide = false,
  onSelect,
}: {
  label: string
  checked: boolean
  background: string
  wide?: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={label}
      title={label}
      tabIndex={checked ? 0 : -1}
      onClick={onSelect}
      className={`relative flex h-8 shrink-0 items-center justify-center rounded-md border-2 transition-shadow ${wide ? 'w-[4.5rem]' : 'w-8'}`}
      style={{
        background,
        borderColor: checked ? 'var(--ink)' : 'var(--border)',
      }}
    >
      {checked && (
        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
          <CheckIcon sx={{ fontSize: 12 }} />
        </span>
      )}
    </button>
  )
}

/**
 * Global appearance: register, accent and region-shading ramp. Lives in the
 * header with the theme toggle, not in the data inspector.
 */
export default function AppearanceMenu({ isDark, onSetDark }: AppearanceMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const accentPresetId = useAppStore((s) => s.accentPresetId)
  const accentTone = useAppStore((s) => s.accentTone)
  const gradientPresetId = useAppStore((s) => s.gradientPresetId)
  const setAccentPresetId = useAppStore((s) => s.setAccentPresetId)
  const setAccentTone = useAppStore((s) => s.setAccentTone)
  const setGradientPresetId = useAppStore((s) => s.setGradientPresetId)

  return (
    <>
      <Tooltip title="Appearance">
        <IconButton
          onClick={(e) => setAnchor(e.currentTarget)}
          size="small"
          aria-label="Appearance"
          aria-haspopup="dialog"
          aria-expanded={Boolean(anchor)}
          sx={{ width: 32, height: 32, color: 'var(--ink-2)', borderRadius: '6px', '&:hover': { color: 'var(--ink)', backgroundColor: 'var(--surface-2)' } }}
        >
          <PaletteOutlinedIcon sx={{ fontSize: 17 }} />
        </IconButton>
      </Tooltip>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { mt: 0.75, width: 296, maxWidth: 'calc(100vw - 24px)', border: '1px solid var(--border)', backgroundColor: 'var(--surface)', boxShadow: 'var(--shadow-lg)' } } }}
      >
        <div role="dialog" aria-label="Appearance" className="space-y-4 p-3.5 text-[var(--ink)]">
          <section>
            <h2 id="appearance-register" className="term-label mb-1.5">Theme</h2>
            <div role="radiogroup" aria-labelledby="appearance-register" onKeyDown={radioKeys} className="grid grid-cols-2 gap-1 rounded-md border border-[var(--border)] p-0.5">
              {([['Dark', true], ['Light', false]] as const).map(([label, dark]) => (
                <button
                  key={label}
                  type="button"
                  role="radio"
                  aria-checked={isDark === dark}
                  tabIndex={isDark === dark ? 0 : -1}
                  onClick={() => onSetDark(dark)}
                  className={`min-h-[32px] rounded-[5px] text-[12px] font-semibold ${isDark === dark ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
          <section>
            <h2 id="appearance-accent" className="term-label mb-1.5">Accent</h2>
            <div role="radiogroup" aria-labelledby="appearance-accent" onKeyDown={radioKeys} className="flex flex-wrap gap-1.5">
              {ACCENT_PRESETS.flatMap((preset) => ([
                { key: `${preset.id}-main`, label: `${preset.label}, bold`, color: isDark ? preset.darkMain : preset.main, tone: 'main' as const, id: preset.id },
                { key: `${preset.id}-soft`, label: `${preset.label}, soft`, color: preset.soft, tone: 'soft' as const, id: preset.id },
              ])).map((swatch) => (
                <Swatch
                  key={swatch.key}
                  label={swatch.label}
                  checked={accentPresetId === swatch.id && accentTone === swatch.tone}
                  background={swatch.color}
                  onSelect={() => {
                    setAccentPresetId(swatch.id)
                    setAccentTone(swatch.tone)
                  }}
                />
              ))}
            </div>
          </section>
          <section>
            <h2 id="appearance-ramp" className="term-label mb-1.5">Region shading</h2>
            <div role="radiogroup" aria-labelledby="appearance-ramp" onKeyDown={radioKeys} className="flex flex-wrap gap-1.5">
              {GRADIENT_PRESETS.map((preset) => (
                <Swatch
                  key={preset.id}
                  wide
                  label={preset.label}
                  checked={gradientPresetId === preset.id}
                  background={`linear-gradient(90deg, ${preset.colors.join(', ')})`}
                  onSelect={() => setGradientPresetId(preset.id)}
                />
              ))}
            </div>
          </section>
        </div>
      </Popover>
    </>
  )
}
