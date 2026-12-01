'use client'

import { useMemo, useRef, useState } from 'react'
import Fuse from 'fuse.js'
import { Autocomplete, TextField } from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'
import type { DatasetManifestEntry } from '@/types'
import { useAppStore } from '@/store'
import { activeFilterCount, matchesFilters, publisherOf, searchDatasets } from '@/lib/datasetFilters'
import { datasetDomainIds, domainsForQuery, primaryDomain } from '@/lib/datasetDomains'
import { datasetRecency, datasetYearRange } from '@/lib/datasetRecency'
import { formatCount } from '@/lib/formatDataValue'

/** A result row that applies a topic filter instead of opening a dataset. */
interface TopicOption {
  kind: 'topic'
  id: string
  label: string
  count: number
}

type SearchOption = DatasetManifestEntry | TopicOption

const isTopic = (o: SearchOption): o is TopicOption => 'kind' in o && o.kind === 'topic'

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
  const [open, setOpen] = useState(false)
  // A topic row narrows the list in place, so the list stays open after it.
  const keepOpen = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const filters = useAppStore((s) => s.datasetFilters)
  const setFilters = useAppStore((s) => s.setDatasetFilters)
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

  const searchOptions = useMemo((): SearchOption[] => {
    const q = inputValue.trim()
    if (!q) return sortedManifest.slice(0, BROWSE_PREVIEW)
    // A query that names a topic offers the topic itself first, counted as the Filters panel counts it.
    const topics: TopicOption[] = domainsForQuery(q)
      .filter((d) => !filters.domains.includes(d.id))
      .map((d) => ({ kind: 'topic' as const, id: d.id, label: d.label, count: pool.filter((e) => datasetDomainIds(e).includes(d.id)).length }))
      .filter((t) => t.count > 0)
    const results = searchDatasets(q, pool, (text) => fuse.search(text).map((r) => r.item))
    return [...topics, ...results.slice(0, MAX_FUSE_RESULTS)]
  }, [fuse, inputValue, sortedManifest, pool, filters.domains])

  return (
    <Autocomplete<SearchOption, false, true, false>
      className={className}
      size="small"
      options={searchOptions}
      // Never holds a selection: the rail names the active dataset, and a held value would
      // write its name back into the field on blur.
      value={null as unknown as SearchOption}
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => {
        if (keepOpen.current) { keepOpen.current = false; return }
        setOpen(false)
      }}
      inputValue={inputValue}
      onInputChange={(_, value, reason) => { if (reason !== 'reset') setInputValue(value) }}
      onChange={(_, value) => {
        if (!value) return
        setInputValue('')
        if (isTopic(value)) {
          keepOpen.current = true
          setFilters({ domains: [...filters.domains, value.id] })
          return
        }
        onSelectDataset(value)
        setOpen(false)
        inputRef.current?.blur()
      }}
      disableClearable
      forcePopupIcon={false}
      filterOptions={(options) => options}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      getOptionLabel={(option) => (isTopic(option) ? option.label : option.name)}
      componentsProps={{ popper: { sx: { zIndex: 1400 } } }}
      ListboxProps={{ sx: { maxHeight: 360, p: 0 } }}
      noOptionsText={filtering ? 'No dataset matches the search and the filters' : 'No dataset matches'}
      renderOption={(props, option) => {
        if (isTopic(option)) {
          return (
            <li {...props} key={`topic-${option.id}`} className={`${props.className ?? ''} !border-b !border-rule !px-3 !py-2`}>
              <div className="flex w-full min-w-0 items-baseline justify-between gap-3">
                <span className="min-w-0 text-m text-ink">
                  <span className="text-ink-2">Topic: </span>
                  <span className="font-semibold">{option.label}</span>
                </span>
                <span className="shrink-0 text-s text-ink-3">
                  Show <span className="num">{formatCount(option.count)}</span> {option.count === 1 ? 'dataset' : 'datasets'}
                </span>
              </div>
            </li>
          )
        }
        const recency = datasetRecency(option)
        return (
        <li {...props} key={option.id} className={`${props.className ?? ''} !border-b !border-rule !px-3 !py-2`}>
          <div className="flex w-full min-w-0 items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="line-clamp-2 text-m font-semibold text-ink" title={option.originalName ?? option.name}>{option.name}</div>
              {/* Years first: the line truncates from the end, and when the data ends matters most. */}
              <div className="truncate text-s text-ink-3">
                <span className="num">{datasetYearRange(option)}</span>
                {recency.overdue && recency.latestYear !== null && (
                  <>{' · '}Data ends <span className="num">{recency.latestYear}</span></>
                )}
                {' · '}
                {primaryDomain(option).label}
                {' · '}
                {publisherOf(option).label}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
              <Tag>{LEVEL_LABEL[option.level]}</Tag>
              {option.hasGeo && <Tag>Map</Tag>}
              {option.hasTime && <Tag>Plot</Tag>}
            </div>
          </div>
        </li>
        )
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          inputRef={inputRef}
          placeholder={filtering ? `Search ${formatCount(pool.length)} filtered ${pool.length === 1 ? 'dataset' : 'datasets'}` : 'Search all datasets'}
          variant="outlined"
          inputProps={{ ...params.inputProps, 'aria-label': filtering ? `Search ${formatCount(pool.length)} filtered ${pool.length === 1 ? 'dataset' : 'datasets'}` : 'Search all datasets' }}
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
