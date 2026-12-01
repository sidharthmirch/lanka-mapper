import links from '@/data/gem-wiki-links.json'

/**
 * Global Energy Monitor wiki pages for power plants. GEM keeps a page per
 * plant (owner, status, units, history) that the map's own data does not
 * carry, so a plant's details link out to it. Exact pages come from
 * src/data/gem-wiki-links.json (91 of 252 plants, matched from search results
 * by name, location and capacity, 2026-11-25); any other plant gets a wiki search for its name,
 * which lands on the page when the title matches.
 */
export interface GemWikiLink {
  url: string
  /** A page matched to this plant, not a search. */
  exact: boolean
  title: string
}

interface GemLinksFile {
  links: Record<string, { url: string; title?: string; confidence?: string }>
}

const LINKS = (links as GemLinksFile).links ?? {}

/** We link to pages and copy none of their text (wiki text is GFDL and CC BY-NC-SA; see src/data/gem-wiki-links.json). */
export const GEM_WIKI_ATTRIBUTION = 'the Global Energy Monitor wiki'

/** Our plant names carry operator prefixes and size suffixes GEM titles do not. */
export function gemSearchTerm(name: string): string {
  return name
    .replace(/\bCEB\b/gi, '')
    .replace(/\b\d+(?:\.\d+)?\s*MW\b/gi, '')
    .replace(/\((?:plant|unit)\s*\d+\)/gi, '')
    .replace(/\b(?:PP|WPP|MHP|SPP)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function gemWikiLink(name: string | undefined): GemWikiLink | null {
  if (!name) return null
  const hit = LINKS[name]
  if (hit?.url && /^https:\/\/www\.gem\.wiki\//.test(hit.url)) return { url: hit.url, exact: true, title: hit.title ?? name }
  const term = gemSearchTerm(name)
  if (!term) return null
  const query = new URLSearchParams({ search: `${term} Sri Lanka`, title: 'Special:Search', go: 'Go' })
  return { url: `https://www.gem.wiki/index.php?${query}`, exact: false, title: term }
}
