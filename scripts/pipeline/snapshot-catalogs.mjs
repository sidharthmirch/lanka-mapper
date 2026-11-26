/**
 * Snapshot the two upstream catalogs dataService.ts otherwise fetches from the
 * visitor's browser, so the site serves them same-origin:
 *
 *   catalog-nuuuwan -> public/data/snapshots/nuuuwan-all.json
 *     nuuuwan/lanka_data_timeseries@data:all.json. Values are kept exactly;
 *     only series with no usable (year, number) point are dropped, which
 *     fetchNuuuwanGroups() skips anyway. Sub-annual points are kept so a
 *     future annual roll-up (MeasureSpec.annualRollup) still sees them.
 *   catalog-ldflk   -> public/data/snapshots/ldflk-tree.json
 *     LDFLK/datasets@main recursive git tree, trimmed to {path, type}: the
 *     fields fetchLdfCatalog() reads. It avoids the 60 req/h unauthenticated
 *     GitHub API limit per visitor IP.
 *
 * Content is fetched at the exact upstream commit, so `upstreamCommit` and
 * dataAsOf describe the bytes. A snapshot (and its manifest entry) is
 * rewritten only when its content changes. Each catalog is validated before
 * it replaces the previous one and records its own status; one failing does
 * not block the other.
 *
 * Usage: node scripts/pipeline/snapshot-catalogs.mjs [nuuuwan] [ldflk]   (default: both)
 * Exit 1 if any catalog failed (its last good snapshot is kept).
 */
import path from 'node:path'
import { SNAPSHOT_DIR, SNAPSHOT_MANIFEST_PATH, prettyJson, readJson, relativeToRepo, sha256, writeTextIfChanged } from './lib/files.mjs'
import { FetchError, fetchGitHubJson, fetchJson, formatDiag } from './lib/http.mjs'
import { recordRun } from './lib/status.mjs'
import { countLdflkDatasets, validateLdflkTree, validateNuuuwanSeries } from './lib/validators.mjs'
import { canonicalNuuuwanOrder } from './lib/nuuuwan.mjs'

/** One series per line: diffable in git and cheap to delta-compress. */
const jsonLines = (items) => (items.length ? `[\n${items.map((item) => JSON.stringify(item)).join(',\n')}\n]\n` : '[]\n')

async function latestCommit(repo, branch, filePath) {
  const query = new URLSearchParams({ sha: branch, per_page: '1', ...(filePath ? { path: filePath } : {}) })
  const { data } = await fetchGitHubJson(`/repos/${repo}/commits?${query}`, { label: `${repo} latest commit` })
  const commit = Array.isArray(data) ? data[0] : null
  if (!commit?.sha) throw new Error(`${repo}: no commit found on ${branch}${filePath ? ` for ${filePath}` : ''}`)
  return { sha: commit.sha, treeSha: commit.commit?.tree?.sha, committedAt: new Date(commit.commit?.committer?.date ?? commit.commit?.author?.date).toISOString() }
}

const usablePoint = (key, value) => Number.isFinite(Number(String(key).slice(0, 4))) && Number.isFinite(Number(value))

const CATALOGS = {
  nuuuwan: {
    jobId: 'catalog-nuuuwan',
    file: 'nuuuwan-all.json',
    upstream: 'https://raw.githubusercontent.com/nuuuwan/lanka_data_timeseries/data/all.json',
    async build(previous) {
      const commit = await latestCommit('nuuuwan/lanka_data_timeseries', 'data', 'all.json')
      const { data } = await fetchJson(`https://raw.githubusercontent.com/nuuuwan/lanka_data_timeseries/${commit.sha}/all.json`, {
        label: 'nuuuwan all.json',
        timeoutMs: 90_000,
      })
      if (!Array.isArray(data)) throw new Error('nuuuwan all.json: not an array')
      // Upstream reorders rows between runs; a stable order means a reordering is not an update (lib/nuuuwan.mjs).
      const kept = canonicalNuuuwanOrder(data.filter((s) => s && Object.entries(s.cleaned_data ?? {}).some(([k, v]) => usablePoint(k, v))))
      const errors = validateNuuuwanSeries(kept, { previousRecords: previous?.records })
      return { commit, text: jsonLines(kept), errors, stats: { records: kept.length, droppedRecords: data.length - kept.length } }
    },
  },
  ldflk: {
    jobId: 'catalog-ldflk',
    file: 'ldflk-tree.json',
    upstream: 'https://api.github.com/repos/LDFLK/datasets/git/trees/main?recursive=1',
    async build(previous) {
      const commit = await latestCommit('LDFLK/datasets', 'main')
      const { data } = await fetchGitHubJson(`/repos/LDFLK/datasets/git/trees/${commit.treeSha ?? commit.sha}?recursive=1`, { label: 'LDFLK git tree' })
      const doc = { sha: data?.sha, truncated: Boolean(data?.truncated), tree: (data?.tree ?? []).map((e) => ({ path: e.path, type: e.type })) }
      const errors = validateLdflkTree(doc, { previousDatasets: previous?.datasets })
      const entries = doc.tree.map((e) => `    ${JSON.stringify(e)}`).join(',\n')
      const text = `{\n  "sha": ${JSON.stringify(doc.sha)},\n  "truncated": ${doc.truncated},\n  "tree": [\n${entries}\n  ]\n}\n`
      return { commit, text, errors, stats: { records: doc.tree.length, datasets: countLdflkDatasets(doc) } }
    },
  },
}

async function snapshot(name, manifest) {
  const catalog = CATALOGS[name]
  const previous = manifest.snapshots[catalog.file]
  console.log(`${catalog.jobId}:`)
  try {
    const { commit, text, errors, stats } = await catalog.build(previous)
    if (errors.length) throw new Error(`Validation failed: ${errors[0]}`)
    JSON.parse(text) // the hand-assembled JSON must round-trip

    const file = path.join(SNAPSHOT_DIR, catalog.file)
    const hash = sha256(text)
    let dataAsOf = previous?.upstreamCommittedAt ?? null
    if (writeTextIfChanged(file, text) || previous?.sha256 !== hash) {
      manifest.snapshots[catalog.file] = {
        jobId: catalog.jobId,
        upstream: catalog.upstream,
        upstreamCommit: commit.sha,
        upstreamCommittedAt: commit.committedAt,
        sha256: hash,
        bytes: Buffer.byteLength(text),
        ...stats,
        updatedAt: new Date().toISOString(),
      }
      manifest.changed = true
      dataAsOf = commit.committedAt
      console.log(`  updated ${relativeToRepo(file)} (${(Buffer.byteLength(text) / 1024).toFixed(0)} KiB, ${stats.records} records, upstream ${commit.sha.slice(0, 7)})`)
    } else {
      console.log(`  unchanged (upstream content as of ${dataAsOf})`)
    }
    const job = recordRun(catalog.jobId, { ok: true, dataAsOf })
    console.log(`  status: ${job.status}`)
    return true
  } catch (error) {
    if (error instanceof FetchError && formatDiag(error.diag)) console.error(`  last response: ${formatDiag(error.diag)}`)
    console.error(`  FAILED: ${error.message}`)
    const job = recordRun(catalog.jobId, { ok: false, message: error.message })
    console.error(`  status: ${job.status}; keeping last good snapshot (data as of ${job.dataAsOf ?? 'never'})`)
    return false
  }
}

const requested = process.argv.slice(2)
const names = requested.length ? requested : Object.keys(CATALOGS)
const unknown = names.filter((name) => !CATALOGS[name])
if (unknown.length) {
  console.error(`Unknown catalog(s): ${unknown.join(', ')}. Expected: ${Object.keys(CATALOGS).join(', ')}`)
  process.exit(2)
}

const manifest = { snapshots: {}, ...(readJson(SNAPSHOT_MANIFEST_PATH) ?? {}) }
let failures = 0
for (const name of names) if (!(await snapshot(name, manifest))) failures += 1

if (manifest.changed) {
  delete manifest.changed
  const ordered = Object.fromEntries(Object.entries(manifest.snapshots).sort(([a], [b]) => a.localeCompare(b)))
  writeTextIfChanged(SNAPSHOT_MANIFEST_PATH, prettyJson({ snapshots: ordered }))
}
process.exitCode = failures ? 1 : 0
