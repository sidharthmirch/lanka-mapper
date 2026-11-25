/**
 * JSON fetch with timeouts, bounded retries and diagnostics. Errors carry a
 * short, *stable* message (safe to commit into pipeline-status.json without
 * churning it every run) plus a `diag` object that is only logged.
 */

export const USER_AGENT = 'lanka-mapper/1.0 (open-data map)'
/** Same client, in the "compatible" form some government WAFs require (cbsl.gov.lk answers 403 otherwise). */
export const COMPATIBLE_USER_AGENT = 'Mozilla/5.0 (compatible; lanka-mapper/1.0; open-data map)'

export class FetchError extends Error {
  constructor(message, diag = {}) {
    super(message)
    this.name = 'FetchError'
    this.diag = diag
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Cloudflare / WAF interstitials come back as HTML, sometimes with a 200. */
const looksLikeHtml = (text) => /^\s*<(!doctype|html)/i.test(text) || /just a moment|cf-chl|challenge-platform|attention required/i.test(text.slice(0, 4000))

function diagnose(url, res, text) {
  const ray = res.headers.get('cf-ray') // "<id>-<colo>", e.g. "a5fdb8a00908c70b-YVR"
  return {
    url,
    status: res.status,
    contentType: res.headers.get('content-type') ?? '',
    bytes: Buffer.byteLength(text),
    colo: ray ? ray.split('-').pop() : null,
    rateLimitRemaining: res.headers.get('x-ratelimit-remaining'),
  }
}

export const formatDiag = (diag) =>
  [
    diag.status != null ? `HTTP ${diag.status}` : null,
    diag.contentType || null,
    diag.bytes != null ? `${diag.bytes} B` : null,
    diag.colo ? `edge ${diag.colo}` : null,
    diag.rateLimitRemaining != null ? `rate-limit remaining ${diag.rateLimitRemaining}` : null,
  ]
    .filter(Boolean)
    .join(', ')

const isRetryableStatus = (status) => status === 429 || status >= 500

/**
 * GET a URL and parse JSON. Retries network errors, timeouts, 429 and 5xx
 * (2 s, then 4 s backoff). Never retries 4xx or a non-JSON body, which are
 * systemic (blocked, moved, or schema change) and should surface at once.
 */
export async function fetchJson(url, { label = url, headers = {}, timeoutMs = 30_000, retries = 2, log = console.log } = {}) {
  let lastError
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) await sleep(1000 * 2 ** attempt)
    let res
    let text
    try {
      res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      })
      text = await res.text()
    } catch (error) {
      const code = error.cause?.code ?? error.cause?.errors?.[0]?.code ?? error.cause?.message ?? error.message
      const reason = error.name === 'TimeoutError' ? `timed out after ${timeoutMs / 1000}s` : `network error (${code})`
      lastError = new FetchError(`${label}: ${reason}`, { url })
      log(`  ${label}: attempt ${attempt + 1} ${reason}`)
      continue
    }

    const diag = diagnose(url, res, text)
    log(`  ${label}: ${formatDiag(diag)}`)
    if (!res.ok) {
      const rateLimited = res.status === 429 || (res.status === 403 && diag.rateLimitRemaining === '0')
      const hint = rateLimited ? ' (rate limited)' : looksLikeHtml(text) ? ' (HTML block or bot-challenge page)' : ''
      lastError = new FetchError(`${label}: HTTP ${res.status}${hint}`, diag)
      if (isRetryableStatus(res.status)) continue
      throw lastError
    }
    if (looksLikeHtml(text) && !/json/i.test(diag.contentType)) {
      throw new FetchError(`${label}: got an HTML page instead of JSON (block or bot-challenge page)`, diag)
    }
    try {
      return { data: JSON.parse(text), diag }
    } catch {
      throw new FetchError(`${label}: response is not valid JSON`, diag)
    }
  }
  throw lastError
}

/** GitHub REST call; uses GITHUB_TOKEN / GH_TOKEN when present (Actions: 1,000 req/h instead of 60). */
export function fetchGitHubJson(apiPath, options = {}) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  return fetchJson(`https://api.github.com${apiPath}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  })
}

/**
 * GET a binary file (e.g. an .xlsx). Same retry rules as fetchJson. A 404 is
 * returned as `{ notFound: true }` rather than thrown, so callers can probe
 * for a file that is published once a year.
 */
export async function fetchBinary(url, { label = url, timeoutMs = 60_000, retries = 2, log = console.log, userAgent = USER_AGENT } = {}) {
  let lastError
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) await sleep(1000 * 2 ** attempt)
    let res
    let buf
    try {
      res = await fetch(url, { headers: { 'User-Agent': userAgent, Accept: '*/*' }, signal: AbortSignal.timeout(timeoutMs) })
      buf = Buffer.from(await res.arrayBuffer())
    } catch (error) {
      const code = error.cause?.code ?? error.cause?.errors?.[0]?.code ?? error.cause?.message ?? error.message
      const reason = error.name === 'TimeoutError' ? `timed out after ${timeoutMs / 1000}s` : `network error (${code})`
      lastError = new FetchError(`${label}: ${reason}`, { url })
      log(`  ${label}: attempt ${attempt + 1} ${reason}`)
      continue
    }
    const head = buf.subarray(0, 4000).toString('utf8')
    const diag = { ...diagnose(url, res, ''), bytes: buf.length }
    log(`  ${label}: ${formatDiag(diag)}`)
    if (res.status === 404) return { notFound: true, diag }
    if (!res.ok) {
      lastError = new FetchError(`${label}: HTTP ${res.status}${looksLikeHtml(head) ? ' (HTML block or bot-challenge page)' : ''}`, diag)
      if (isRetryableStatus(res.status)) continue
      throw lastError
    }
    if (looksLikeHtml(head)) throw new FetchError(`${label}: got an HTML page instead of a file (block or bot-challenge page)`, diag)
    return { buffer: buf, diag }
  }
  throw lastError
}
