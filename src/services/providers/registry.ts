/** Which provider serves a dataset path. The path prefixes themselves live in ./paths. */
import { ldflkProvider } from './ldflk'
import { localProvider } from './local'
import { nuuuwanGroupProvider } from './nuuuwan'
import { nuuuwanLegacyProvider } from './nuuuwanLegacy'
import { parseDatasetPath } from './paths'
import type { DatasetProvider } from './types'

const PROVIDERS: Record<ReturnType<typeof parseDatasetPath>['source'], DatasetProvider> = {
  local: localProvider,
  'nuuuwan-group': nuuuwanGroupProvider,
  'nuuuwan-legacy': nuuuwanLegacyProvider,
  ldflk: ldflkProvider,
}

export function providerFor(datasetPath: string): { provider: DatasetProvider; ref: string } {
  const { source, ref } = parseDatasetPath(datasetPath)
  return { provider: PROVIDERS[source], ref }
}

/** Providers that list datasets in the catalog (the legacy nuuuwan entry is fallback-only). */
export const catalogProviders = {
  ldflk: ldflkProvider,
  nuuuwan: nuuuwanGroupProvider,
  local: localProvider,
} as const
