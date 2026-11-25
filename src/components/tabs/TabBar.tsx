'use client'

import { Tab, Tabs } from '@mui/material'
import type { AppTab } from '@/types'

interface TabBarProps {
  currentTab: AppTab
  onTabChange: (tab: AppTab) => void
}

const TABS: Array<{ id: AppTab; label: string }> = [
  { id: 'map', label: 'Map' },
  { id: 'plots', label: 'Plots' },
  { id: 'table', label: 'Table' },
  { id: 'sources', label: 'Sources' },
]

/** The four views of the shared state; the active one sits on a plate. */
export default function TabBar({ currentTab, onTabChange }: TabBarProps) {
  return (
    <Tabs
      value={currentTab}
      onChange={(_, next: AppTab) => onTabChange(next)}
      variant="scrollable"
      scrollButtons={false}
      textColor="inherit"
      aria-label="Views"
      TabIndicatorProps={{ hidden: true }}
      sx={{
        minHeight: 32,
        minWidth: 0,
        '@media (pointer: coarse)': { minHeight: 44 },
        '& .MuiTabs-flexContainer': { gap: '2px' },
        '& .MuiTab-root': {
          minHeight: 30,
          minWidth: 0,
          padding: '4px 12px',
          fontFamily: 'var(--font-semi), var(--font-ui), sans-serif',
          fontWeight: 600,
          fontSize: 14,
          lineHeight: '20px',
          textTransform: 'none',
          letterSpacing: 0,
          color: 'var(--ink-2)',
          opacity: 1,
          border: '1px solid transparent',
          borderRadius: '3px',
          '@media (pointer: coarse)': { minHeight: 44 },
        },
        '& .MuiTab-root:hover': { color: 'var(--ink)', backgroundColor: 'var(--fill)' },
        '& .MuiTab-root:active': { backgroundColor: 'var(--rule)' },
        '& .MuiTab-root.Mui-focusVisible': { outline: '2px solid var(--focus)', outlineOffset: '1px' },
        '& .MuiTab-root.Mui-selected': {
          color: 'var(--plate-ink)',
          fontWeight: 700,
          backgroundColor: 'var(--plate)',
          borderColor: 'var(--plate-edge)',
        },
      }}
    >
      {TABS.map((tab) => (
        <Tab key={tab.id} value={tab.id} label={tab.label} disableRipple />
      ))}
    </Tabs>
  )
}
