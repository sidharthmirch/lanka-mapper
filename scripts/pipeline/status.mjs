/**
 * pipeline-status.json CLI.
 *
 *   node scripts/pipeline/status.mjs reevaluate   flip ok -> stale for jobs past their threshold (run by refresh.sh)
 *   node scripts/pipeline/status.mjs print        human-readable table
 *   node scripts/pipeline/status.mjs markdown     table for $GITHUB_STEP_SUMMARY
 */
import { JOBS, loadStatus, reevaluate, saveStatus } from './lib/status.mjs'

const command = process.argv[2] ?? 'print'
const now = new Date()

const age = (iso) => {
  if (!iso) return 'never'
  const hours = (now.getTime() - Date.parse(iso)) / 3_600_000
  return hours < 48 ? `${hours.toFixed(1)}h ago` : `${(hours / 24).toFixed(1)}d ago`
}
const threshold = (id) => {
  const def = JOBS.find((job) => job.id === id)
  return def ? `${def.staleBasis} > ${def.staleAfterHours}h` : ''
}

if (command === 'reevaluate') {
  const doc = reevaluate(loadStatus(), now)
  const changed = saveStatus(doc, undefined, now)
  for (const job of doc.jobs) console.log(`${job.id}: ${job.status}${job.message ? ` (${job.message})` : ''}`)
  console.log(changed ? 'pipeline-status.json updated' : 'pipeline-status.json unchanged')
} else if (command === 'print' || command === 'markdown') {
  const doc = loadStatus()
  if (command === 'markdown') {
    console.log('| Job | Status | Data as of | Last success | Stale when | Message |')
    console.log('| --- | --- | --- | --- | --- | --- |')
    for (const job of doc.jobs) {
      console.log(`| ${job.id} | **${job.status}** | ${job.dataAsOf ?? 'n/a'} (${age(job.dataAsOf)}) | ${age(job.lastSuccessAt)} | ${threshold(job.id)} | ${job.message ?? ''} |`)
    }
  } else {
    for (const job of doc.jobs) {
      console.log(`${job.id.padEnd(16)} ${job.status.padEnd(7)} data ${age(job.dataAsOf).padEnd(10)} success ${age(job.lastSuccessAt).padEnd(10)} ${job.message ?? ''}`)
    }
  }
} else {
  console.error(`Unknown command "${command}". Use: reevaluate | print | markdown`)
  process.exit(2)
}
