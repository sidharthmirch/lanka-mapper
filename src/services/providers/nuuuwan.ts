/** nuuuwan groups as datasets (`nuuuwan-group:{key}` paths): catalog entries and the fetchers that read a group. */
import type { DatasetManifestEntry } from '@/types'
import { canonicalUnitLabel, legacyUnitFromMeasure } from '@/lib/measure'
import { explainAbbreviations, stripGluedFootnotes, unshout } from '@/lib/datasetNaming'
import { normalizePresentationText } from '@/lib/presentationText'
import { fetchNuuuwanGroups, isUsableSeriesEntityName, nuuuwanGroupsFetchedAt, type NuuuwanGroup } from './nuuuwanGroups'
import { nuuuwanGroupPath } from './paths'
import { slugify } from './shared'
import type { CatalogProvider } from './types'

/** Every sub-series stays findable: World Bank's percentage collection alone holds ~800. */
const MAX_SEARCH_HINTS = 1000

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
      // Keep acronyms the source wrote in capitals (GDP, SLTB, IIP, "(ATMs)").
      if (/^[A-Z0-9&]{2,6}s?$/.test(piece.replace(/[^A-Za-z0-9&]/g, '')) && !LOWER.has(lower)) return piece
      return piece[0].toUpperCase() + piece.slice(1).toLowerCase()
    }).join('-'))
    .join(' ')
    .replace(/\by-o-y\b/gi, 'Y-o-Y')
}

/** The publisher behind a grab-bag collection, in words. */
const PUBLISHER_WORDS: Record<string, string> = {
  world_bank: 'World Bank',
  imf: 'IMF',
  adb: 'Asian Development Bank',
  cbsl: 'Central Bank',
}

/**
 * A publisher's whole collection rather than one statistic or table: "World
 * Bank - Sri Lanka Data", "IMF - Sri Lanka Data", and series with no table
 * heading at all (ADB's). Such a group is named for what it is, never after a
 * unit as if it were one measure.
 */
export function isCollectionGroup(group: Pick<NuuuwanGroup, 'category' | 'level'>): boolean {
  return group.level === 'national' && (group.category === 'Uncategorized' || /\bsri lanka data\s*$/i.test(group.category))
}

/** Hyphens inside a word ("Co-Operative", "Mid-Year", "Socio-Economic") are not table separators. */
const COMPOUND_PREFIX = /(?:^|\s)(?:co|socio|mid|tele|non|semi|self|y|o)$/i

/** "Banking Sector-All Banks" → ["Banking Sector", "All Banks"]; null when the heading has one part. */
function splitTableHeading(title: string): [string, string] | null {
  for (let i = title.indexOf('-'); i !== -1; i = title.indexOf('-', i + 1)) {
    const left = title.slice(0, i).trim()
    const right = title.slice(i + 1).trim()
    if (!left || !right) continue
    const spaced = /\s$/.test(title.slice(0, i)) || /^\s/.test(title.slice(i + 1))
    if (!spaced && COMPOUND_PREFIX.test(left)) continue
    return [left, right]
  }
  return null
}

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `
const stems = (s: string) => new Set(norm(s).trim().split(' ').filter((w) => w.length >= 4).map((w) => w.slice(0, 4)))
const sharesWord = (a: string, b: string) => Array.from(stems(a)).some((w) => stems(b).has(w))

/**
 * A table heading as a title: no glued footnotes or shouting, no unit
 * statement (the unit is decided per dataset, so "($ Million)" beside a "%"
 * dataset would contradict it), and "Parent-Sub" shortened to the sub-table
 * when the sub-table already says it ("Central Government Finance-Central
 * Government Expenditure" → "Central Government Expenditure").
 */
function tableTitle(category: string): string {
  const cleaned = normalizePresentationText(unshout(stripGluedFootnotes(category)))
    .replace(/\s*\((?:\$|slrs|rs\.?|us\$|'000)[^)]*\)/gi, '')
    .replace(/\s+calendar year\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  const parts = splitTableHeading(cleaned)
  if (!parts) return toTitleCase(cleaned)
  const [parent, sub] = parts
  return toTitleCase(sharesWord(parent, sub) ? sub : `${parent} - ${sub}`)
}

/** A member series' own name, readable: ADB's "_" list separators, and its table's shouted first word repeated in front ("LABOR Employed …"). */
function memberLabel(name: string, category: string): string {
  const lead = category.match(/^([A-Z]{3,})\b/)?.[1]
  const own = lead ? name.replace(new RegExp(`^${lead}\\s+(?=\\S)`), '') : name
  return normalizePresentationText(tidyDashes(unshout(stripGluedFootnotes(own)).replace(/_\s*/g, ', ')))
}

function tidyDashes(title: string): string {
  return title.replace(/\s+-\s*|\s*-\s+/g, ' - ').trim()
}

/** "8 series per 1,000 live births", "101 series in %", "20 money series": what a collection's part holds, so its parts can be told apart. */
function collectionPart(count: number, group: NuuuwanGroup): string {
  const { measure } = group
  const unit = legacyUnitFromMeasure(measure)
  if (measure.kind === 'percent') return `${count} Series in %`
  if (measure.kind === 'index') return `${count} Index Series`
  if (measure.kind === 'currency') return unit ? `${count} Series in ${unit}` : `${count} Money Series`
  if (measure.kind === 'count') return measure.unit ? `${count} Series Counting ${toTitleCase(unit)}` : `${count} Counts`
  if (measure.kind === 'rate') return unit.startsWith('per') ? `${count} Series ${unit}` : unit ? `${count} Series in ${unit}` : `${count} Rates`
  return unit ? `${count} Series in ${unit}` : `${count} Quantities`
}

/** Longer than this, a member's name is upstream run-on text, not a title. */
const MEMBER_TITLE_MAX = 90

function nuuuwanMembers(group: NuuuwanGroup): string[] {
  return Object.keys(group.valuesByLocation).filter(isUsableSeriesEntityName).sort((a, b) => a.localeCompare(b))
}

/**
 * Names, by rule:
 *   - a national dataset holding one series is named after that series;
 *   - a collection ("World Bank - Sri Lanka Data") is named for what it is and
 *     how many series it holds, never after a unit as if it were one measure;
 *   - a table is named by its heading, with the unit after a comma when the
 *     table was split by unit;
 *   - a regional dataset is named by its measure, with its table in brackets
 *     only when the measure's own name does not already say it.
 */
function formatNuuuwanDatasetName(group: NuuuwanGroup): string {
  const members = nuuuwanMembers(group)
  if (group.level === 'national') {
    const sole = members.length === 1 ? toTitleCase(memberLabel(members[0], group.category)) : null
    if (sole && sole.length <= MEMBER_TITLE_MAX) return sole
    if (isCollectionGroup(group)) {
      const who = PUBLISHER_WORDS[group.sourceId] ?? group.sourceId.toUpperCase()
      const part = group.measureLabel ? collectionPart(members.length, group) : `${members.length} Series`
      return `${who} Indicators for Sri Lanka (${part})`
    }
    // "Exports, % (Trade)": a comma, not a dash, joins the measure to the name.
    return `${tableTitle(group.category)}${group.measureLabel ? `, ${group.measureLabel}` : ''}`
  }

  const title = normalizePresentationText(toTitleCase(memberLabel(group.displayLabel ?? group.baseLabel, group.category)))
  if (!group.category || group.category === 'Uncategorized') return title
  const heading = normalizePresentationText(unshout(stripGluedFootnotes(group.category)))
  const [parent, sub] = splitTableHeading(heading) ?? ['', heading]
  if (norm(title).includes(norm(sub)) || norm(sub).includes(norm(title)) || sharesWord(title, sub)) return title
  if (parent && norm(title).startsWith(norm(parent))) {
    const rest = title.slice(parent.length).replace(/^[\s\-–:]+/, '')
    if (rest) return `${toTitleCase(sub)} - ${rest}`
  }
  return `${title} (${tableTitle(group.category)})`
}

/** What a dataset holds that its title does not say: its series (national), and any abbreviation explained. */
function describeNuuuwanGroup(group: NuuuwanGroup, name: string): string {
  const members = nuuuwanMembers(group)
  const parts: string[] = []
  if (group.level === 'national' && members.length > 1) {
    const labels = members.map((m) => memberLabel(m, group.category))
    // Drop a prefix every member repeats ("Labour Statistics-").
    let prefix = labels.reduce((p, l) => { let i = 0; while (i < p.length && p[i] === l[i]) i++; return p.slice(0, i) })
    prefix = prefix.slice(0, Math.max(prefix.lastIndexOf('-'), prefix.lastIndexOf(' ')) + 1)
    const shown = labels.map((l) => (prefix && l.length > prefix.length ? l.slice(prefix.length).replace(/^[\s\-–]+/, '') : l))
    const LIST = 6
    const list = shown.slice(0, LIST).join('; ')
    const more = shown.length > LIST ? `; and ${shown.length - LIST} more` : ''
    if (isCollectionGroup(group)) {
      const who = PUBLISHER_WORDS[group.sourceId] ?? group.sourceId.toUpperCase()
      parts.push(`Indicators the ${who} publishes for Sri Lanka, put together here because they share a unit. Includes ${list}${more}.`)
    } else {
      parts.push(`Includes ${list}${more}.`)
    }
  }
  const abbreviations = explainAbbreviations([name, ...members].join(' '))
  if (abbreviations) parts.push(abbreviations)
  return parts.join(' ')
}

/** Two regional datasets with one name (the same measure by district and by province) say their level. */
function disambiguateNames(entries: DatasetManifestEntry[]): DatasetManifestEntry[] {
  const counts = new Map<string, number>()
  entries.forEach((e) => counts.set(e.name, (counts.get(e.name) ?? 0) + 1))
  return entries.map((e) => (counts.get(e.name)! > 1 && e.level !== 'national' ? { ...e, name: `${e.name} by ${e.level === 'district' ? 'District' : 'Province'}` } : e))
}

/** Notes for groups whose regional definition differs from the plain province/district. */
const NUUUWAN_GROUP_NOTES: Array<[RegExp, string]> = [
  [/electricity sales/i, 'CEB sales regions: Colombo City and LECO bulk supply are reported separately, so Western Province here excludes them.'],
]

function buildNuuuwanCatalogEntries(groupsByKey: Record<string, NuuuwanGroup>, fetchedAt: string): DatasetManifestEntry[] {
  return disambiguateNames(Object.values(groupsByKey)
    .sort((a, b) => a.category.localeCompare(b.category) || a.baseLabel.localeCompare(b.baseLabel) || a.key.localeCompare(b.key))
    .map((group) => {
      const entityKeys = Object.keys(group.valuesByLocation)
        .filter(isUsableSeriesEntityName)
        .sort((a, b) => a.localeCompare(b))
      const searchHints = entityKeys.map(normalizePresentationText).slice(0, MAX_SEARCH_HINTS)
      const rawUnit = canonicalUnitLabel(group.rawScale)
      const note = NUUUWAN_GROUP_NOTES.find(([re]) => re.test(`${group.category} ${group.baseLabel}`))?.[1]
      const name = formatNuuuwanDatasetName(group)
      const description = [describeNuuuwanGroup(group, name), note].filter(Boolean).join(' ')

      return {
        id: `nuuuwan-group-${slugify(group.key)}`,
        name,
        // The upstream table heading the name was made from, kept for search and the title's tooltip.
        ...(group.category !== 'Uncategorized'
          ? { originalName: group.level === 'national' || !group.displayLabel ? group.category : `${group.displayLabel} (${group.category})` }
          : {}),
        description,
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
    }))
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
