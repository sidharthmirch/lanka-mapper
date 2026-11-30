'use client'

import { useCallback } from 'react'
import { activationHadShift } from '@/lib/shiftActivation'
import { useAppStore } from '@/store'

/** The one way a view reports a region click: Shift+click pins it for comparison, a plain click selects it. */
export function useActivateRegion(): (name: string) => void {
  const selectRegion = useAppStore((s) => s.selectRegion)
  const toggleComparisonRegion = useAppStore((s) => s.toggleComparisonRegion)
  return useCallback((name: string) => {
    if (activationHadShift()) toggleComparisonRegion(name)
    else selectRegion(name)
  }, [selectRegion, toggleComparisonRegion])
}
