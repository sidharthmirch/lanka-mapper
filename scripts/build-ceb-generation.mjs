/**
 * Snapshot Sri Lanka's electricity generation mix from the CEB / EDL
 * Generation Summary (edlcare.edl.lk/gensum) into public/data/ceb-generation.json,
 * and record the run in public/data/pipeline-status.json (job 'ceb-generation').
 *
 * A static site can't fetch this in-browser (no CORS), so a scheduled host runs
 * it and commits the snapshot: .github/workflows/data-refresh.yml, or
 * scripts/pipeline/refresh.sh on a VPS / the macOS LaunchAgent. See
 * scripts/pipeline/README.md.
 *
 * CEB publishes each day's 15-minute curve with a lag. The API answers a date
 * it has no data for with the nearest day it does have (a future date returns
 * the latest day), so a 200 response proves nothing about freshness. Freshness
 * is judged from the curve's own timestamps.
 *
 * Exit 0: snapshot written or unchanged (status ok, or stale if CEB has not
 * published recently). Exit 1: run failed; the last good snapshot is left
 * untouched and status records 'failed' + message.
 *
 * Usage: node scripts/build-ceb-generation.mjs
 */
import { CEB_BASE, buildCebSnapshot, sameCebReading, slDate, slLocalToIso, unknownColumns } from './pipeline/lib/ceb.mjs'
import { CEB_PATH, prettyJson, readJson, relativeToRepo, writeTextIfChanged } from './pipeline/lib/files.mjs'
import { FetchError, fetchJson, formatDiag } from './pipeline/lib/http.mjs'
import { recordRun } from './pipeline/lib/status.mjs'
import { validateCeb } from './pipeline/lib/validators.mjs'

const JOB_ID = 'ceb-generation'

async function fetchLatestCurve(now) {
  let lastDiag = null
  for (const offset of [0, -1, -2, -3]) {
    const date = slDate(now, offset)
    console.log(`  requesting load-curve for ${date}`)
    // The label ends up in the committed failure message, so it must not contain the date.
    const { data, diag } = await fetchJson(`${CEB_BASE}/api/gensum/load-curve?date=${date}`, { label: 'CEB load-curve', timeoutMs: 20_000 })
    lastDiag = diag
    if (Array.isArray(data) && data.length > 0) return data
  }
  // Every day came back empty with HTTP 200: what a geo-filtered response or an upstream outage looks like.
  throw new FetchError('CEB load-curve returned no rows for the last 4 days (geo-filtered response or upstream outage)', lastDiag ?? {})
}

async function run() {
  const now = new Date()
  const rows = await fetchLatestCurve(now)
  const extra = unknownColumns(rows)
  if (extra.length) console.warn(`  note: unrecognised CEB column(s) ignored: ${extra.join(', ')}`)

  const next = buildCebSnapshot(rows, { fetchedAt: now.toISOString() })
  const errors = validateCeb(next, { now })
  if (errors.length) throw new Error(`Validation failed: ${errors[0]}`)

  const prev = readJson(CEB_PATH)
  const prevValid = prev && validateCeb(prev, { now }).length === 0
  let kept = next
  if (prevValid && sameCebReading(prev, next)) {
    kept = prev // same reading: keep the file byte-for-byte so nothing is committed
    console.log(`CEB mix unchanged (as of ${prev.asOf}); leaving snapshot in place.`)
  } else if (prevValid && prev.asOf > next.asOf) {
    kept = prev // upstream went backwards: never replace newer data with older
    console.warn(`CEB returned an older curve (${next.asOf}) than the snapshot (${prev.asOf}); keeping the snapshot.`)
  } else {
    writeTextIfChanged(CEB_PATH, prettyJson(next))
    console.log(`CEB mix as of ${next.asOf}: ${next.totalMW} MW, ${next.cleanPct}% clean -> ${relativeToRepo(CEB_PATH)}`)
    console.log(next.sources.map((s) => `${s.label} ${s.mw}MW (${s.pct}%)`).join(', '))
  }

  return recordRun(JOB_ID, {
    ok: true,
    dataAsOf: slLocalToIso(kept.asOf),
    staleMessage: `CEB has not published data newer than ${kept.asOf} (Sri Lanka time).`,
  })
}

try {
  const job = await run()
  console.log(`status ${JOB_ID}: ${job.status}${job.message ? ` (${job.message})` : ''}`)
} catch (error) {
  if (error instanceof FetchError && formatDiag(error.diag)) console.error(`  last response: ${formatDiag(error.diag)}`)
  console.error(`CEB refresh failed: ${error.message}`)
  const job = recordRun(JOB_ID, { ok: false, message: error.message })
  console.error(`status ${JOB_ID}: ${job.status}; keeping last good snapshot (data as of ${job.dataAsOf ?? 'never'}).`)
  process.exitCode = 1
}
