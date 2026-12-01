/**
 * population-cbsl -> public/data/snapshots/cbsl-mid-year-population.json
 *
 * CBSL "Economic and Social Statistics of Sri Lanka", Table 3.21 "Mid Year
 * Population by Province and District": the Registrar General's Department's
 * official mid-year estimates for all 25 districts ('000), one workbook per
 * annual edition. The newest edition is found by probing this year + 1 down
 * to this year - 2 (CBSL releases each edition around mid-year), parsed with
 * Node built-ins, validated, and written only when its content changes.
 * scripts/build-denominators.mjs turns it into population denominators
 * (docs/data/population-sources.md); rebuilding those is a manual step
 * (npm run build-denominators), which npm run validate reminds about.
 *
 * Usage: node scripts/pipeline/snapshot-population.mjs     Exit 1 on failure (last good snapshot kept).
 */
import path from 'node:path'
import { SNAPSHOT_DIR, SNAPSHOT_MANIFEST_PATH, prettyJson, readJson, relativeToRepo, sha256, writeTextIfChanged } from './lib/files.mjs'
import { COMPATIBLE_USER_AGENT, FetchError, fetchBinary, formatDiag } from './lib/http.mjs'
import { POPULATION_SNAPSHOT_FILE, countPopulationRecords, parseTable321, serializePopulationSnapshot, table321Url } from './lib/population.mjs'
import { recordRun } from './lib/status.mjs'
import { validatePopulationSnapshot } from './lib/validators.mjs'
import { readFirstSheet } from './lib/xlsx.mjs'

const JOB_ID = 'population-cbsl'

async function newestEdition(now = new Date()) {
  const year = now.getUTCFullYear()
  for (let edition = year + 1; edition >= year - 2; edition -= 1) {
    const url = table321Url(edition)
    const res = await fetchBinary(url, { label: `CBSL ESS ${edition} table 3.21`, userAgent: COMPATIBLE_USER_AGENT })
    if (!res.notFound) return { edition, url, buffer: res.buffer }
  }
  throw new Error(`CBSL table 3.21: no edition found for ${year - 2}-${year + 1}`)
}

const manifest = { snapshots: {}, ...(readJson(SNAPSHOT_MANIFEST_PATH) ?? {}) }
const previous = manifest.snapshots[POPULATION_SNAPSHOT_FILE]
console.log(`${JOB_ID}:`)
try {
  const { edition, url, buffer } = await newestEdition()
  const { cells, modified } = readFirstSheet(buffer)
  const doc = parseTable321(cells, { edition, url, modified })
  const errors = validatePopulationSnapshot(doc, { previousEdition: previous?.edition })
  if (errors.length) throw new Error(`Validation failed: ${errors[0]}`)
  const text = serializePopulationSnapshot(doc)
  JSON.parse(text)

  const file = path.join(SNAPSHOT_DIR, POPULATION_SNAPSHOT_FILE)
  const hash = sha256(text)
  const dataAsOf = modified && Number.isFinite(Date.parse(modified)) ? new Date(modified).toISOString() : (previous?.upstreamCommittedAt ?? null)
  if (writeTextIfChanged(file, text) || previous?.sha256 !== hash) {
    manifest.snapshots[POPULATION_SNAPSHOT_FILE] = {
      jobId: JOB_ID,
      upstream: url,
      edition,
      upstreamCommittedAt: dataAsOf,
      sha256: hash,
      bytes: Buffer.byteLength(text),
      records: countPopulationRecords(doc),
      years: `${doc.years[0]}-${doc.years[doc.years.length - 1]}`,
      updatedAt: new Date().toISOString(),
    }
    const ordered = Object.fromEntries(Object.entries(manifest.snapshots).sort(([a], [b]) => a.localeCompare(b)))
    writeTextIfChanged(SNAPSHOT_MANIFEST_PATH, prettyJson({ snapshots: ordered }))
    console.log(`  updated ${relativeToRepo(file)} (edition ${edition}, ${doc.years[0]}-${doc.years[doc.years.length - 1]}, ${countPopulationRecords(doc)} district-years)`)
    console.log('  run npm run build-denominators to use it (npm run validate warns until then)')
  } else {
    console.log(`  unchanged (edition ${edition})`)
  }
  if (doc.sourceIssues.length) console.log(`  upstream inconsistencies kept as published: ${doc.sourceIssues.join('; ')}`)
  const job = recordRun(JOB_ID, { ok: true, dataAsOf })
  console.log(`  status: ${job.status}`)
} catch (error) {
  if (error instanceof FetchError && formatDiag(error.diag)) console.error(`  last response: ${formatDiag(error.diag)}`)
  console.error(`  FAILED: ${error.message}`)
  const job = recordRun(JOB_ID, { ok: false, message: error.message })
  console.error(`  status: ${job.status}; keeping last good snapshot (data as of ${job.dataAsOf ?? 'never'})`)
  process.exitCode = 1
}
