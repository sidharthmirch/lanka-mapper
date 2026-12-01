/**
 * Opt-in network step of scripts/build-source-inventory.mjs (--refresh-upstream).
 *
 * Fetches public upstream listings, read-only, and returns them as one JSON
 * document the default (offline) build reads from
 * scripts/source-inventory/upstream-listings.json. Nothing here identifies the
 * project or its users: requests carry a generic User-Agent, no credentials
 * and no query beyond the public listing URL. TLS is always verified; a host
 * whose certificate fails is recorded as unreachable, never bypassed.
 *
 * Listings:
 *   - nuuuwan all.json at the exact commit of public/data/snapshots/nuuuwan-all.json,
 *     reduced to the rows the snapshot dropped (no usable year/number point);
 *   - CBSL Economic and Social Statistics chapter pages 1-8 (table number, title, xlsx);
 *   - GitHub trees of the nuuuwan census and boundary repositories we draw on,
 *     reduced to their table folders / layers;
 *   - licences of the GitHub repositories we draw on;
 *   - data.gov.lk CKAN package_list (expected to fail while its certificate is expired);
 *   - LDFLK district/province tables, parsed with the app's own rules, for the
 *     row labels the parser drops (totals rows, unrecognised regions).
 */
import axios from 'axios'

const UA = 'Mozilla/5.0 (compatible; open-data-inventory/1.0)'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function get(url, { json = true, timeoutMs = 60_000 } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: json ? 'application/json' : 'text/html' }, signal: AbortSignal.timeout(timeoutMs) })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  return json ? res.json() : res.text()
}

const errorText = (e) => String(e?.cause?.code ?? e?.cause?.message ?? e?.message ?? e).slice(0, 200)

async function attempt(label, fn) {
  try {
    const value = await fn()
    console.log(`  ${label}: ok`)
    return { ok: true, fetchedAt: new Date().toISOString(), ...value }
  } catch (e) {
    console.warn(`  ${label}: FAILED ${errorText(e)}`)
    return { ok: false, fetchedAt: new Date().toISOString(), error: errorText(e) }
  }
}

const usablePoint = (key, value) => Number.isFinite(Number(String(key).slice(0, 4))) && Number.isFinite(Number(value))

async function nuuuwanDropped(commit) {
  const data = await get(`https://raw.githubusercontent.com/nuuuwan/lanka_data_timeseries/${commit}/all.json`, { timeoutMs: 120_000 })
  if (!Array.isArray(data)) throw new Error('all.json is not an array')
  const dropped = data
    .filter((s) => !(s && Object.entries(s.cleaned_data ?? {}).some(([k, v]) => usablePoint(k, v))))
    .map((s) => ({
      sourceId: String(s?.source_id ?? '').toLowerCase(),
      category: String(s?.category ?? '').trim(),
      subCategory: String(s?.sub_category ?? '').trim(),
      points: Object.keys(s?.cleaned_data ?? {}).length,
    }))
    .sort((a, b) => `${a.sourceId}|${a.category}|${a.subCategory}`.localeCompare(`${b.sourceId}|${b.category}|${b.subCategory}`))
  return { commit, upstreamRows: data.length, dropped }
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()

async function cbslEss() {
  const chapters = []
  for (let n = 1; n <= 8; n += 1) {
    const url = `https://www.cbsl.gov.lk/en/statistics/economic-and-social-statistics/chapter-${n}`
    const html = await get(url, { json: false })
    const title = decode(html.match(/<h3>\s*Chapter\s*\d+\s*-\s*([^<]+)/i)?.[1] ?? '')
    const tables = []
    const re = /<td[^>]*>\s*([0-9]+\.[0-9]+)\s*<\/td>\s*<td[^>]*>\s*<a href="([^"]+\.xlsx)"[^>]*>([\s\S]*?)<\/a>/gi
    for (const m of html.matchAll(re)) tables.push({ number: m[1], title: decode(m[3]), url: m[2] })
    if (tables.length === 0) throw new Error(`chapter ${n}: no tables found (page layout changed?)`)
    chapters.push({ chapter: n, title, url, tables })
    await sleep(500)
  }
  const edition = chapters.flatMap((c) => c.tables).map((t) => t.url.match(/ess_(\d{4})_/)?.[1]).find(Boolean) ?? null
  return { edition, chapters }
}

async function githubTree(repo, ref = 'HEAD') {
  const commit = await get(`https://api.github.com/repos/${repo}/commits/${ref}`)
  const tree = await get(`https://api.github.com/repos/${repo}/git/trees/${commit.sha}?recursive=1`)
  return { sha: commit.sha, committedAt: commit.commit?.committer?.date ?? null, truncated: Boolean(tree.truncated), paths: (tree.tree ?? []).filter((e) => e.type === 'blob').map((e) => e.path) }
}

/** nuuuwan/lk_census_2024: one entry per table folder (data/<Topic> and data/final-report-tables/<chapter>/<table>). */
async function census2024() {
  const t = await githubTree('nuuuwan/lk_census_2024')
  const folders = new Map()
  for (const p of t.paths) {
    const m = p.match(/^data\/(final-report-tables\/chapter-\d+\/[^/]+)\//) ?? p.match(/^data\/([^/]+)\//)
    if (!m || m[1] === 'final-report-tables') continue
    const files = folders.get(m[1]) ?? []
    files.push(p.slice(`data/${m[1]}/`.length))
    folders.set(m[1], files)
  }
  return { repo: 'nuuuwan/lk_census_2024', sha: t.sha, committedAt: t.committedAt, truncated: t.truncated, tables: [...folders].map(([folder, files]) => ({ folder, files: files.sort() })).sort((a, b) => a.folder.localeCompare(b.folder, 'en', { numeric: true })) }
}

/** nuuuwan/lk_census_2001: one entry per data folder. */
async function census2001() {
  const t = await githubTree('nuuuwan/lk_census_2001')
  const folders = new Map()
  for (const p of t.paths) {
    const m = p.match(/^data\/([^/]+)\//)
    if (!m) continue
    folders.set(m[1], [...(folders.get(m[1]) ?? []), p.slice(`data/${m[1]}/`.length)])
  }
  return { repo: 'nuuuwan/lk_census_2001', sha: t.sha, committedAt: t.committedAt, truncated: t.truncated, tables: [...folders].map(([folder, files]) => ({ folder, files: files.sort() })).sort((a, b) => a.folder.localeCompare(b.folder)) }
}

/** nuuuwan/lk_admin_regions: the geojson layers it publishes (resolution/layer). */
async function adminRegions() {
  const t = await githubTree('nuuuwan/lk_admin_regions')
  const layers = t.paths.filter((p) => /^data\/geo\/geojson\/[^/]+\/[^/]+\.geojson$/.test(p)).sort()
  return { repo: 'nuuuwan/lk_admin_regions', sha: t.sha, committedAt: t.committedAt, truncated: t.truncated, layers }
}

async function licences(repos) {
  const out = {}
  for (const repo of repos) {
    try {
      const l = await get(`https://api.github.com/repos/${repo}/license`)
      out[repo] = { spdx: l.license?.spdx_id ?? null, name: l.license?.name ?? null, url: l.html_url ?? null }
    } catch (e) {
      out[repo] = { spdx: null, name: null, error: errorText(e) }
    }
  }
  return { repos: out }
}

async function dataGovLk() {
  const res = await get('https://data.gov.lk/api/3/action/package_list', { timeoutMs: 30_000 })
  if (!Array.isArray(res?.result)) throw new Error('package_list: unexpected response')
  return { packages: [...res.result].sort() }
}

/**
 * Parse every year of the LDFLK district/province datasets with the app's own
 * rules and collect getParseDiagnostics() for them. `dataService` must be the
 * module the catalog was built with (its manifest state is used to resolve paths).
 */
async function ldflkParseDrops(dataService, catalog) {
  const previous = axios.defaults.adapter
  axios.defaults.adapter = async (config) => {
    const url = String(config.url)
    if (!/^https:\/\/raw\.githubusercontent\.com\/LDFLK\//.test(url)) return previous(config)
    const data = await get(url)
    await sleep(150)
    return { data, status: 200, statusText: 'OK', headers: {}, config }
  }
  const drops = {}
  try {
    for (const entry of catalog.filter((e) => e.source === 'ldflk' && e.level !== 'national')) {
      for (const year of entry.years) {
        const fetcher = entry.level === 'district' ? dataService.fetchDistrictData : dataService.fetchProvinceData
        await fetcher(year, entry.path, undefined, { forceRefresh: true })
      }
    }
    for (const [key, d] of Object.entries(dataService.getParseDiagnostics())) {
      if (key.startsWith('nuuuwan:')) continue
      if (d.dropped.length || d.totals.length) drops[key] = { dropped: [...new Set(d.dropped)].sort(), totals: [...new Set(d.totals)].sort() }
    }
  } finally {
    axios.defaults.adapter = previous
  }
  return { drops }
}

export async function refreshUpstreamListings({ nuuuwanCommit, dataService, catalog }) {
  console.log('Refreshing upstream listings (network, read-only):')
  return {
    note: 'Written by node scripts/build-source-inventory.mjs --refresh-upstream. Public listings fetched read-only with a generic User-Agent; the default build reads this file offline.',
    nuuuwanDropped: await attempt('nuuuwan all.json (rows the snapshot dropped)', () => nuuuwanDropped(nuuuwanCommit)),
    cbslEss: await attempt('CBSL ESS chapters 1-8', cbslEss),
    census2024: await attempt('nuuuwan/lk_census_2024 tree', census2024),
    census2001: await attempt('nuuuwan/lk_census_2001 tree', census2001),
    adminRegions: await attempt('nuuuwan/lk_admin_regions tree', adminRegions),
    licences: await attempt('GitHub licences', () => licences(['LDFLK/datasets', 'nuuuwan/lanka_data_timeseries', 'nuuuwan/lk_census_2024', 'nuuuwan/lk_census_2001', 'nuuuwan/lk_admin_regions', 'nuuuwan/rivers_lk'])),
    dataGovLk: await attempt('data.gov.lk CKAN package_list', dataGovLk),
    ldflkParseDrops: await attempt('LDFLK district/province tables (parser drops)', () => ldflkParseDrops(dataService, catalog)),
  }
}
