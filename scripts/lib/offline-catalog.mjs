/**
 * Load the app's own TypeScript modules in Node and build the dataset catalog
 * offline, the way the deployed site does: axios is answered from public/
 * (public/data/snapshots/*, public/data/local/*). Shared by
 * report-mappability.mjs and review-datasets.mjs.
 *
 * `network: true` lets requests outside public/ (LDFLK per-year tables,
 * nuuuwan series) through to the network for sample values, cached under
 * node_modules/.cache/lanka-mapper-review so repeat runs stay polite. With
 * `network: false` (the default) such requests fail like a 404, as in
 * src/services/dataService.test.ts.
 *
 * Needs Node >= 22.15 with type stripping.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import module from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import axios from 'axios'

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const CACHE_DIR = path.join(ROOT, 'node_modules', '.cache', 'lanka-mapper-review')

let hooked = false
function registerAliasHooks() {
  if (hooked) return
  if (typeof module.registerHooks !== 'function') {
    throw new Error(`needs Node >= 22.15 with type stripping (this is ${process.version})`)
  }
  // Resolve the app's `@/` alias and extensionless relative imports inside src/*.ts.
  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      const fromTs = context.parentURL?.endsWith('.ts')
      let base = null
      if (specifier.startsWith('@/')) base = path.join(ROOT, 'src', specifier.slice(2))
      else if (fromTs && specifier.startsWith('.') && !path.extname(specifier)) base = fileURLToPath(new URL(specifier, context.parentURL))
      if (base) {
        if (path.extname(base) === '.json' && fs.existsSync(base)) return nextResolve(pathToFileURL(base).href, context)
        for (const candidate of [`${base}.ts`, path.join(base, 'index.ts')]) {
          if (fs.existsSync(candidate)) return nextResolve(pathToFileURL(candidate).href, context)
        }
      }
      return nextResolve(specifier, context)
    },
    // TS sources import JSON without `with { type: 'json' }` (bundler style): serve it as an ES module.
    load(url, context, nextLoad) {
      if (url.startsWith('file:') && url.endsWith('.json')) {
        const json = fs.readFileSync(fileURLToPath(url), 'utf8')
        return { format: 'module', source: `export default ${json}`, shortCircuit: true }
      }
      return nextLoad(url, context)
    },
  })
  hooked = true
}

async function fetchCached(url) {
  const file = path.join(CACHE_DIR, `${crypto.createHash('sha1').update(url).digest('hex')}.json`)
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'))
  const res = await fetch(url, { headers: { 'User-Agent': 'lanka-mapper-dataset-review' } })
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${url}`), { response: { status: res.status } })
  const data = await res.json()
  fs.mkdirSync(CACHE_DIR, { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data))
  return data
}

/** Point axios at public/ (and, with `network`, at a cached fetch for everything else). */
export function installAdapter({ network = false } = {}) {
  axios.defaults.adapter = async (config) => {
    const url = decodeURIComponent(String(config.url))
    const file = url.startsWith('/') ? path.join(ROOT, 'public', url) : null
    if (file && fs.existsSync(file)) {
      return { data: JSON.parse(fs.readFileSync(file, 'utf8')), status: 200, statusText: 'OK', headers: {}, config }
    }
    if (network && /^https?:\/\//.test(url)) {
      return { data: await fetchCached(url), status: 200, statusText: 'OK', headers: {}, config }
    }
    throw Object.assign(new Error(`offline: ${url}`), { response: { status: 404 } })
  }
}

/** Import a module from the repo by path relative to the root. */
export function load(rel) {
  registerAliasHooks()
  return import(pathToFileURL(path.join(ROOT, rel)).href)
}

/** The full catalog, built offline from public/ snapshots. */
export async function buildCatalog(options = {}) {
  installAdapter(options)
  const dataService = await load('src/services/dataService.ts')
  const catalog = await dataService.fetchDatasetCatalog({ forceRefresh: true })
  if (!catalog.length) throw new Error('catalog is empty: are public/data/snapshots and public/data/local present?')
  return { catalog, dataService }
}
