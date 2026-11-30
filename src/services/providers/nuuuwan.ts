/** nuuuwan groups as datasets (`nuuuwan-group:{key}` paths): catalog entries and the fetchers that read a group. */
import type { DatasetManifestEntry } from '@/types'
import { canonicalUnitLabel } from '@/lib/measure'
import { stripGluedFootnotes } from '@/lib/datasetNaming'
import { normalizePresentationText } from '@/lib/presentationText'
import { fetchNuuuwanGroups, isUsableSeriesEntityName, nuuuwanGroupsFetchedAt, type NuuuwanGroup } from './nuuuwanGroups'
import { nuuuwanGroupPath } from './paths'
import { slugify } from './shared'
import type { CatalogProvider } from './types'

const MAX_SEARCH_HINTS = 100

function toTitleCase(value: string): string {
  const LOWER = new Set(['of', 'and', 'by', 'in', 'on', 'for', 'to', 'the', 'a', 'an', 'or', 'as', 'at', 'per', 'vs', 'with', 'from'])
  return value
    .split(/\s+/)
    .map((part, index) => part.split('-').map((piece, pieceIndex) => {
      if (!piece) return piece
      const lower = piece.toLowerCase()
      // A lone capital is a label, not an article ("Class A").
      if (/^[A-Z]$/.test(piece) && index > 0) return piece
      if ((index > 0 || pieceIndex > 0) && LOWER.has(lower)) return lower
      // Keep acronyms the source wrote in capitals (GDP, SLTB, IIP).
      if (/^[A-Z0-9&]{2,6}$/.test(piece) && !LOWER.has(lower)) return piece
      return piece[0].toUpperCase() + piece.slice(1).toLowerCase()
    }).join('-'))
    .join(' ')
}

function formatNuuuwanDatasetName(group: NuuuwanGroup): string {
  const cat = normalizePresentationText(stripGluedFootnotes(group.category).replace(/\s+/g, ' ').trim())
  const baseLabel = normalizePresentationText(toTitleCase(stripGluedFootnotes(group.displayLabel ?? group.baseLabel)))
  // "Exports, % (Trade)": a comma, not a dash, joins the measure to the name.
  const measurePart = group.measureLabel ? `, ${group.measureLabel}` : ''

  if (!cat || cat === 'Uncategorized') {
    return group.level === 'national'
      ? `National indicators${measurePart} (${group.sourceId.toUpperCase()})`
      : baseLabel
  }

  const sameAsBase = baseLabel.toLowerCase() === toTitleCase(cat).toLowerCase()
  // A national group carries a displayLabel only when it is its category's sole
  // series (a headline indicator): name it by the series and its publisher.
  const soleSeries = group.level === 'national' && Boolean(group.displayLabel)
  if (group.level === 'national' && (sameAsBase || soleSeries)) {
    return `${baseLabel}${measurePart} (${group.sourceId.toUpperCase()})`
  }

  return `${baseLabel}${measurePart} (${cat})`
}

/** Notes for groups whose regional definition differs from the plain province/district. */
const NUUUWAN_GROUP_NOTES: Array<[RegExp, string]> = [
  [/electricity sales/i, 'CEB sales regions: Colombo City and LECO bulk supply are reported separately, so Western Province here excludes them.'],
]

function buildNuuuwanCatalogEntries(groupsByKey: Record<string, NuuuwanGroup>, fetchedAt: string): DatasetManifestEntry[] {
  return Object.values(groupsByKey)
    .sort((a, b) => a.category.localeCompare(b.category) || a.baseLabel.localeCompare(b.baseLabel) || a.key.localeCompare(b.key))
    .map((group) => {
      const entityKeys = Object.keys(group.valuesByLocation)
        .filter(isUsableSeriesEntityName)
        .sort((a, b) => a.localeCompare(b))
      const searchHints = entityKeys.map(normalizePresentationText).slice(0, MAX_SEARCH_HINTS)
      const rawUnit = canonicalUnitLabel(group.rawScale)
      const note = NUUUWAN_GROUP_NOTES.find(([re]) => re.test(`${group.category} ${group.baseLabel}`))?.[1]
      const baseDescription = group.category === 'Uncategorized'
        ? `${group.level} series from nuuuwan (${group.sourceId.toUpperCase()}).`
        : `${group.category} by ${group.level}.`

      return {
        id: `nuuuwan-group-${slugify(group.key)}`,
        name: formatNuuuwanDatasetName(group),
        description: note ? `${baseDescription} ${note}` : baseDescription,
        source: 'nuuuwan' as const,
        secondarySource: group.sourceId.toUpperCase(),
        unit: group.unit,
        measure: group.measure,
        level: group.level,
        path: nuuuwanGroupPath(group.key),
        years: group.years,
        metrics: ['Value'],
        defaultMetric: 'Value',
        hasGeo: group.level === 'district' || group.level === 'province',
        hasTime: group.years.length > 1,
        ...(group.latestObservation ? { latestObservation: group.latestObservation } : {}),
        fetchedAt,
        searchHints,
        ...(rawUnit !== group.unit
          ? { presentationChanges: [{ field: 'unit' as const, from: group.rawScale.trim() || 'No source scale', to: group.unit || 'No unit', reason: 'Resolved the unit and magnitude from the source scale, series title and source conventions.' }] }
          : {}),
        tags: [
          'live-catalog',
          group.level,
          ...(group.years.length > 1 ? ['timeseries'] : []),
        ],
      }
    })
}

export const nuuuwanGroupProvider: CatalogProvider = {
  async fetchCatalog(options) {
    const groups = await fetchNuuuwanGroups(options)
    return buildNuuuwanCatalogEntries(groups, nuuuwanGroupsFetchedAt() ?? new Date().toISOString())
  },

  async fetchTable(year, key, options) {
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group) {
      return { columns: ['Location', 'Value'], rows: [] }
    }

    const rows = Object.entries(group.valuesByLocation)
      .map(([location, values]) => [location, values[year] ?? null])
      .filter((row) => row[1] !== null)

    return {
      columns: ['Location', 'Value'],
      rows,
    }
  },

  async fetchDistrictRows(year, key, _valueColumn, options) {
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group || group.level !== 'district') {
      return []
    }

    return Object.entries(group.valuesByLocation).flatMap(([districtName, values]) => {
      const value = values[year]
      if (typeof value !== 'number' || !Number.isFinite(value)) return []
      return [{
        name: districtName,
        district: districtName,
        value,
        originalName: districtName,
        originalDistrict: districtName,
        originalValue: value,
      }]
    })
  },

  async fetchProvinceRows(year, key, _valueColumn, options) {
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group || group.level !== 'province') {
      return []
    }

    return Object.entries(group.valuesByLocation).flatMap(([provinceName, values]) => {
      const value = values[year]
      if (typeof value !== 'number' || !Number.isFinite(value)) return []
      return [{
        name: provinceName,
        province: provinceName,
        value,
        originalName: provinceName,
        originalProvince: provinceName,
        originalValue: value,
      }]
    })
  },

  async fetchSeries(key, _metric, options) {
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group) return []

    return Object.entries(group.valuesByLocation)
      .filter(([name]) => isUsableSeriesEntityName(name))
      .map(([name, values]) => ({ name: normalizePresentationText(name), values }))
  },

  async inferLevel(_year, key, options) {
    const groups = await fetchNuuuwanGroups(options)
    const group = groups[key]
    if (!group) return 'national'
    return group.level
  },
}
