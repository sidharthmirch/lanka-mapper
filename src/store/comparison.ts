/**
 * Comparison viewer state: which datasets are being compared and how they are
 * laid out. Deliberately separate from the main app store (src/store/index.ts)
 * and not persisted or mirrored to the URL yet. Holds no data and fetches
 * nothing: the UI injects a `LoadComparisonSeries` to turn slots into series.
 */
import { create } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { ComparisonLayout, ComparisonLevel, ComparisonSeries, ComparisonSlot } from '@/lib/comparison'

export const MAX_COMPARISON_SLOTS = 4

/**
 * Extension point for the UI phase: resolve one slot to its series at the
 * given level and linked year (fetching, normalizing via src/lib/normalize.ts,
 * aggregating via aggregateToProvince). Null when the slot cannot be loaded.
 */
export type LoadComparisonSeries = (
  slot: ComparisonSlot,
  context: { level: ComparisonLevel; linkedYear: number | null; signal?: AbortSignal },
) => Promise<ComparisonSeries | null>

export interface ComparisonState {
  slots: ComparisonSlot[]
  layout: ComparisonLayout
  /** Shared year for slots whose `year` is 'linked' (or unset). */
  linkedYear: number | null
  /** Side-by-side maps pan and zoom together. */
  syncViewport: boolean
  /** Returns the new slot id, or null when the cap is reached. */
  addSlot: (slot: Omit<ComparisonSlot, 'id'> & { id?: string }) => string | null
  removeSlot: (id: string) => void
  updateSlot: (id: string, patch: Partial<Omit<ComparisonSlot, 'id'>>) => void
  /** Move the slot at `from` to index `to` (both clamped to the list). */
  reorderSlots: (from: number, to: number) => void
  setLayout: (layout: ComparisonLayout) => void
  setLinkedYear: (year: number | null) => void
  setSyncViewport: (sync: boolean) => void
  clear: () => void
}

type Init = Pick<ComparisonState, 'slots' | 'layout' | 'linkedYear' | 'syncViewport'>
const INITIAL: Init = { slots: [], layout: 'side-by-side', linkedYear: null, syncViewport: true }

const initializer = (set: (fn: (s: ComparisonState) => Partial<ComparisonState>) => void, get: () => ComparisonState): ComparisonState => {
  let counter = 0
  const nextId = (taken: ComparisonSlot[]): string => {
    let id: string
    do id = `slot-${++counter}`
    while (taken.some((s) => s.id === id))
    return id
  }
  return {
    ...INITIAL,
    addSlot: (slot) => {
      const { slots } = get()
      if (slots.length >= MAX_COMPARISON_SLOTS) return null
      const id = slot.id && !slots.some((s) => s.id === slot.id) ? slot.id : nextId(slots)
      set((s) => ({ slots: [...s.slots, { ...slot, id }] }))
      return id
    },
    removeSlot: (id) => set((s) => ({ slots: s.slots.filter((slot) => slot.id !== id) })),
    updateSlot: (id, patch) => set((s) => ({ slots: s.slots.map((slot) => (slot.id === id ? { ...slot, ...patch, id } : slot)) })),
    reorderSlots: (from, to) =>
      set((s) => {
        if (s.slots.length === 0) return {}
        const clampIndex = (i: number) => Math.max(0, Math.min(s.slots.length - 1, i))
        const slots = [...s.slots]
        const [moved] = slots.splice(clampIndex(from), 1)
        slots.splice(clampIndex(to), 0, moved)
        return { slots }
      }),
    setLayout: (layout) => set(() => ({ layout })),
    setLinkedYear: (linkedYear) => set(() => ({ linkedYear })),
    setSyncViewport: (syncViewport) => set(() => ({ syncViewport })),
    clear: () => set(() => ({ ...INITIAL })),
  }
}

/** A fresh, independent store (tests, or several comparison panels). */
export const createComparisonStore = () => createStore<ComparisonState>()((set, get) => initializer(set, get))

/** The app-wide comparison store hook. */
export const useComparisonStore = create<ComparisonState>()((set, get) => initializer(set, get))
