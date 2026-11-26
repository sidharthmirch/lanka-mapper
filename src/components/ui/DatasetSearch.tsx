'use client'

import { useMemo, useState } from 'react'
import Fuse from 'fuse.js'
import { Autocomplete, TextField } from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'
import type { DatasetManifestEntry } from '@/types'
import { useAppStore } from '@/store'
import { activeFilterCount, matchesFilters, publisherOf } from '@/lib/datasetFilters'
import { datasetRecency } from '@/lib/datasetRecency'
import { formatCount } from '@/lib/formatDataValue'

interface DatasetSearchProps {
  datasetManifest: DatasetManifestEntry[]
  onSelectDataset: (dataset: DatasetManifestEntry) => void
  className?: string
}

const MAX_FUSE_RESULTS = 220
const BROWSE_PREVIEW = 90

const LEVEL_LABEL = { district: 'District', province: 'Province', national: 'National' } as const

function Tag({ children }: { children: string }) {
  return <span className="rounded border border-rule px-1 text-s font-semibold text-ink-2">{children}</span>
}

/** Finds any dataset and applies it to the current view; lives on the rail. */
export default function DatasetSearch({ datasetManifest, onSelectDataset, className }: DatasetSearchProps) {
  const [inputValue, setInputValue] = useState('')
  const filters = useAppStore((s) => s.datasetFilters)
  const filtering = activeFilterCount(filters) > 0
  // Search covers the filtered catalog; the filter button beside it says what is filtered.
  const pool = useMemo(
    () => (filtering ? datasetManifest.filter((d) => matchesFilters(d, filters)) : datasetManifest),
    [datasetManifest, filters, filtering],
  )

  const sortedManifest = useMemo(
    () => [...pool].sort((a, b) => a.name.localeCompare(b.name)),
    [pool],
  )

  const fuse = useMemo(
    () => new Fuse(pool, {
      keys: [
        'name',
        'originalName',
        'category',
        'description',
        'path',
        'tags',
        { name: 'searchHints', weight: 0.35 },
      ],
      threshold: 0.32,
      ignoreLocation: true,
    }),
    [pool],
  )

  const searchOptions = useMemo(() => {
    const q = inputValue.trim()
    if (!q) return sortedManifest.slice(0, BROWSE_PREVIEW)
    return fuse.search(q).map((r) => r.item).slice(0, MAX_FUSE_RESULTS)
  }, [fuse, inputValue, sortedManifest])

  return (
    <Autocomplete
      aria-label="Global dataset discovery"
      className={className}
      size="small"
      options={searchOptions}
      value={undefined}
      inputValue={inputValue}
      onInputChange={(_, value) => setInputValue(value)}
      onChange={(_, value) => {
        if (value) {
          onSelectDataset(value)
          setInputValue('')
        }
      }}
      blurOnSelect
      disableClearable
      forcePopupIcon={false}
      filterOptions={(options) => options}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      getOptionLabel={(option) => option.name}
      componentsProps={{ popper: { sx: { zIndex: 1400 } } }}
      ListboxProps={{ sx: { maxHeight: 360, p: 0 } }}
      noOptionsText={filtering ? 'No dataset matches the search and the filters' : 'No dataset matches'}
      renderOption={(props, option) => {
        const recency = datasetRecency(option)
        return (
        <li {...props} key={option.id} className={`${props.className ?? ''} !border-b !border-rule !px-3 !py-2`}>
          <div className="flex w-full min-w-0 items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-m font-semibold text-ink" title={option.originalName ?? option.name}>{option.name}</div>
              <div className="truncate text-s text-ink-3">
                {option.category ? `${option.category} · ` : ''}
                {publisherOf(option).label}
                {' · '}
                <span className="num">
                  {option.years[0]}
                  {option.years.length > 1 ? ` to ${option.years[option.years.length - 1]}` : ''}
                </span>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
              <Tag>{LEVEL_LABEL[option.level]}</Tag>
              {option.hasGeo && <Tag>Map</Tag>}
              {option.hasTime && <Tag>Plot</Tag>}
              {recency.overdue && recency.latestYear !== null && (
                <span title={`Newest data is from ${recency.latestYear}`} className="rounded border border-warn px-1 text-s font-semibold text-warn">Old data</span>
              )}
            </div>
          </div>
        </li>
        )
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          placeholder={filtering ? `Search ${formatCount(pool.length)} filtered datasets` : 'Search all datasets'}
          variant="outlined"
          inputProps={{ ...params.inputProps, 'aria-label': filtering ? `Search ${pool.length} filtered datasets` : 'Search all datasets' }}
          InputProps={{
            ...params.InputProps,
            startAdornment: <SearchIcon aria-hidden sx={{ fontSize: 18, color: 'var(--rail-ink-2)', ml: 0.25 }} />,
          }}
          sx={{
            '& .MuiOutlinedInput-root': {
              borderRadius: '3px',
              backgroundColor: 'var(--rail-hover)',
              color: 'var(--rail-ink)',
              fontSize: 14,
              minHeight: 34,
              '& fieldset': { borderColor: 'var(--rail-rule)' },
              '&:hover fieldset': { borderColor: 'var(--rail-ink-2)' },
              '&.Mui-focused fieldset': { borderColor: 'var(--rail-ink)', borderWidth: '2px' },
            },
            '& input::placeholder': { color: 'var(--rail-ink-2)', opacity: 1 },
          }}
        />
      )}
    />
  )
}
