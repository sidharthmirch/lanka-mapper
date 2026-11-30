/**
 * Dataset path codec: the only place that knows the path prefixes.
 *   local:{id}                  curated static file (public/data/local/{id}.json)
 *   nuuuwan-group:{key}         region/national group built from nuuuwan's all.json (key URI-encoded)
 *   nuuuwan:{name}              legacy per-file CBSL series (fallback manifest entry)
 *   anything else (datasets/…)  LDFLK folder under data/statistics/{year}/
 */

const LOCAL_PREFIX = 'local:'
const NUUUWAN_GROUP_PREFIX = 'nuuuwan-group:'
const LEGACY_NUUUWAN_PREFIX = 'nuuuwan:'

export type ParsedDatasetPath =
  | { source: 'local'; ref: string }
  | { source: 'nuuuwan-group'; ref: string }
  | { source: 'nuuuwan-legacy'; ref: string }
  | { source: 'ldflk'; ref: string }

export function parseDatasetPath(path: string): ParsedDatasetPath {
  if (path.startsWith(LOCAL_PREFIX)) return { source: 'local', ref: path.replace(LOCAL_PREFIX, '') }
  if (path.startsWith(NUUUWAN_GROUP_PREFIX)) return { source: 'nuuuwan-group', ref: decodeURIComponent(path.replace(NUUUWAN_GROUP_PREFIX, '')) }
  if (path.startsWith(LEGACY_NUUUWAN_PREFIX)) return { source: 'nuuuwan-legacy', ref: path }
  return { source: 'ldflk', ref: path }
}

export const isLocalPath = (path: string): boolean => path.startsWith(LOCAL_PREFIX)
export const localDatasetPath = (id: string): string => `${LOCAL_PREFIX}${id}`
export const nuuuwanGroupPath = (key: string): string => `${NUUUWAN_GROUP_PREFIX}${encodeURIComponent(key)}`
