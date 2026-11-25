/**
 * File helpers shared by the pipeline jobs. Node built-ins only, so a refresh
 * host needs nothing but `node` (no `npm ci`).
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
export const DATA_DIR = path.join(REPO_ROOT, 'public', 'data')
export const SNAPSHOT_DIR = path.join(DATA_DIR, 'snapshots')
export const SNAPSHOT_MANIFEST_PATH = path.join(SNAPSHOT_DIR, 'manifest.json')
export const STATUS_PATH = path.join(DATA_DIR, 'pipeline-status.json')
export const CEB_PATH = path.join(DATA_DIR, 'ceb-generation.json')

/**
 * Read a text file with CRLF folded to LF (Windows checkouts with
 * core.autocrlf rewrite line endings, which must not count as a change).
 * Returns null when the file does not exist.
 */
export function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

/** Parsed JSON, or null when the file does not exist. Throws on malformed JSON. */
export function readJson(file) {
  const text = readText(file)
  return text === null ? null : JSON.parse(text)
}

export const prettyJson = (value) => JSON.stringify(value, null, 2) + '\n'

export function sha256(text) {
  return crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex')
}

/**
 * Write `text` only if it differs from what is on disk, via temp file + rename
 * so an interrupted run never leaves a half-written file. Returns true when
 * the file changed.
 */
export function writeTextIfChanged(file, text) {
  if (readText(file) === text) return false
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, text)
  fs.renameSync(tmp, file)
  return true
}

export const relativeToRepo = (file) => path.relative(REPO_ROOT, file).split(path.sep).join('/')
