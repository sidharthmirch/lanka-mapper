import fs from 'node:fs'
import path from 'node:path'
import axios from 'axios'
import { beforeAll, describe, expect, it } from 'vitest'
import type { DatasetManifestEntry } from '@/types'
import { fetchDatasetCatalog } from '@/services/dataService'
import { datasetDomainIds, primaryDomain } from './datasetDomains'
import { searchDatasets } from './datasetFilters'

let catalog: DatasetManifestEntry[] = []

// The deployed catalogue, built offline from public/ snapshots as scripts/lib/offline-catalog.mjs builds it.
beforeAll(async () => {
  axios.defaults.adapter = async (config) => {
    const url = decodeURIComponent(String(config.url))
    const file = url.startsWith('/') ? path.join(process.cwd(), 'public', url) : null
    if (!file || !fs.existsSync(file)) throw Object.assign(new Error(`offline: ${url}`), { response: { status: 404 } })
    return { data: JSON.parse(fs.readFileSync(file, 'utf8')), status: 200, statusText: 'OK', headers: {}, config }
  }
  catalog = await fetchDatasetCatalog({ forceRefresh: true })
}, 60_000)

describe('search over the real catalogue puts a sensible dataset near the top', () => {
  // [query, how many top results to look in, what one of them must be]
  it.each<[string, number, (d: DatasetManifestEntry) => boolean]>([
    ['inflation', 8, (d) => /price ind/i.test(d.name)],
    ['inflation', 8, (d) => (d.searchHints ?? []).some((h) => /inflation/i.test(h))],
    ['price', 3, (d) => /^price ind/i.test(d.name)],
    ['unemployment', 3, (d) => /^unemployment rate by district$/i.test(d.name)],
    ['tourist', 5, (d) => /^tourist arrivals/i.test(d.name)],
    ['population', 3, (d) => /^population by district/i.test(d.name)],
    ['poverty', 1, (d) => /^poverty/i.test(d.name)],
    ['electricity', 3, (d) => /^electricity/i.test(d.name)],
    ['exports', 3, (d) => /^merchandise exports/i.test(d.name)],
    ['jobs', 5, (d) => primaryDomain(d).id === 'labour'],
  ])('%s', (query, top, wanted) => {
    expect(searchDatasets(query, catalog).slice(0, top).some(wanted)).toBe(true)
  })

  it.each<[string, string]>([
    ['inflation', 'prices'],
    ['tourist', 'tourism'],
    ['electricity', 'energy'],
  ])('every dataset of the topic %s names is found', (query, domain) => {
    const found = new Set(searchDatasets(query, catalog).map((d) => d.id))
    expect(catalog.filter((d) => datasetDomainIds(d)[0] === domain).every((d) => found.has(d.id))).toBe(true)
  })

  it('ranks a title that starts with the query above one that only contains it', () => {
    const results = searchDatasets('price', catalog)
    const starts = results.findIndex((d) => /^price/i.test(d.name))
    const contains = results.findIndex((d) => !/^price/i.test(d.name) && /\bprice/i.test(d.name))
    expect(starts).toBeGreaterThanOrEqual(0)
    expect(starts).toBeLessThan(contains)
  })
})

describe('every catalogue title and description follows the naming rules', () => {
  it.each<[string, (d: DatasetManifestEntry) => boolean]>([
    ['no shouted capitals ("LABOR FORCE")', (d) => !/\b[A-Z]{3,}\s+(?:(?:OF|AND)\s+)?[A-Z]{3,}\b/.test(d.name)],
    ['no upstream source tag ("(WORLD_BANK)", "(ADB)")', (d) => !/\((?:WORLD_BANK|ADB|IMF|DMTLK|SLTDA|CBSL)\)/.test(d.name)],
    ['a collection is named for what it is, with no unit after a comma', (d) => !/sri lanka data|national indicators/i.test(d.name)],
    ['no unit statement contradicting the unit ("($ Million), %")', (d) => !/\((?:\$|slrs)[^)]*million\)/i.test(d.name)],
    ['no bracketed table that repeats the title ("Paddy Production (Agriculture-Paddy)")', (d) => !/\(agriculture-|\(industry and housing-|\(banking sector-/i.test(d.name)],
    ['no description that restates the title and source', (d) => !/ from LDFLK\.$| by (?:national|district|province)\.$/.test(d.description) && d.description.trim() !== `${d.name}.`],
  ])('%s', (_, rule) => {
    const broken = catalog.filter((d) => !rule(d)).map((d) => d.name)
    expect(broken).toEqual([])
  })

  it('no two datasets share a title', () => {
    const seen = new Map<string, number>()
    catalog.forEach((d) => seen.set(d.name, (seen.get(d.name) ?? 0) + 1))
    expect(Array.from(seen.entries()).filter(([, n]) => n > 1)).toEqual([])
  })
})
