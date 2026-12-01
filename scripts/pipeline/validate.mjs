/**
 * Validation gate for pipeline-owned data, run before every pipeline commit
 * (refresh.sh) and before every Pages build (nextjs.yml):
 *
 *   public/data/ceb-generation.json        schema + plausibility
 *   public/data/snapshots/*.json           schema + sha256/bytes match manifest.json
 *                                          (catalogs, CBSL mid-year population)
 *   public/data/pipeline-status.json       PipelineStatus contract
 *
 * Exit 1 with a list of problems if anything is invalid. Old data is not an
 * error (that is what 'stale' in pipeline-status.json is for).
 *
 * Usage: node scripts/pipeline/validate.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { CEB_PATH, SNAPSHOT_DIR, SNAPSHOT_MANIFEST_PATH, STATUS_PATH, readText, relativeToRepo, sha256 } from './lib/files.mjs'
import { POPULATION_SNAPSHOT_FILE, countPopulationRecords } from './lib/population.mjs'
import { validateCeb, validateLdflkTree, validateNuuuwanSeries, validatePopulationSnapshot, validateStatus } from './lib/validators.mjs'

const SNAPSHOT_VALIDATORS = {
  'nuuuwan-all.json': (doc) => validateNuuuwanSeries(doc),
  'ldflk-tree.json': (doc) => validateLdflkTree(doc),
  [POPULATION_SNAPSHOT_FILE]: (doc, meta) => [
    ...validatePopulationSnapshot(doc),
    ...(meta.records !== undefined && countPopulationRecords(doc) !== meta.records ? [`has ${countPopulationRecords(doc)} district-years, manifest says ${meta.records}`] : []),
  ],
}

const problems = []
const checked = []

function parse(file, { required }) {
  const text = readText(file)
  if (text === null) {
    if (required) problems.push(`${relativeToRepo(file)}: missing`)
    return { text: null, doc: null }
  }
  try {
    return { text, doc: JSON.parse(text) }
  } catch (error) {
    problems.push(`${relativeToRepo(file)}: invalid JSON (${error.message})`)
    return { text, doc: null }
  }
}

function check(file, errors) {
  checked.push(relativeToRepo(file))
  for (const error of errors) problems.push(`${relativeToRepo(file)}: ${error}`)
}

// CEB snapshot
{
  const { doc } = parse(CEB_PATH, { required: true })
  if (doc) check(CEB_PATH, validateCeb(doc))
}

// Catalog snapshots: every manifest entry must exist, parse, validate, and hash-match.
{
  const { doc: manifest } = parse(SNAPSHOT_MANIFEST_PATH, { required: true })
  // A snapshot the manifest does not list would be loaded by the app unchecked.
  const listed = new Set(Object.keys(manifest?.snapshots ?? {}))
  for (const name of fs.existsSync(SNAPSHOT_DIR) ? fs.readdirSync(SNAPSHOT_DIR) : []) {
    if (name.endsWith('.json') && name !== path.basename(SNAPSHOT_MANIFEST_PATH) && !listed.has(name)) {
      problems.push(`${relativeToRepo(path.join(SNAPSHOT_DIR, name))}: not listed in manifest.json`)
    }
  }
  for (const [name, meta] of Object.entries(manifest?.snapshots ?? {})) {
    const file = path.join(SNAPSHOT_DIR, name)
    const { text, doc } = parse(file, { required: true })
    if (!text || !doc) continue
    const errors = []
    if (sha256(text) !== meta.sha256) errors.push('sha256 does not match manifest.json (edited by hand, or a partial write?)')
    if (Array.isArray(doc) && meta.records !== undefined && doc.length !== meta.records) errors.push(`has ${doc.length} records, manifest says ${meta.records}`)
    const validator = SNAPSHOT_VALIDATORS[name]
    if (!validator) errors.push('no validator registered for this snapshot')
    else errors.push(...validator(doc, meta))
    check(file, errors)
  }
}

// Status file
{
  const { doc } = parse(STATUS_PATH, { required: true })
  if (doc) check(STATUS_PATH, validateStatus(doc))
}

if (problems.length) {
  console.error(`Pipeline data validation FAILED (${problems.length} problem${problems.length === 1 ? '' : 's'}):`)
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}
console.log(`Pipeline data valid: ${checked.join(', ')}`)
