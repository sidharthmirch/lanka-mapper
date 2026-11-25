import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { HEARTBEAT_HOURS, applyRun, loadStatus, recordRun, reevaluate, saveStatus } from '../lib/status.mjs'
import { validateStatus } from '../lib/validators.mjs'

const T0 = new Date('2026-11-25T04:00:00.000Z')
const hoursLater = (h) => new Date(T0.getTime() + h * 3_600_000)
const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pipeline-status-')), 'pipeline-status.json')
const job = (doc, id) => doc.jobs.find((j) => j.id === id)

describe('pipeline status', () => {
  it('seeds every registered job as stale with a message', () => {
    const doc = loadStatus(tmpFile())
    assert.deepEqual(doc.jobs.map((j) => j.id), ['ceb-generation', 'catalog-nuuuwan', 'catalog-ldflk', 'population-cbsl'])
    for (const j of doc.jobs) {
      assert.equal(j.status, 'stale')
      assert.equal(j.lastSuccessAt, null)
      assert.match(j.message, /No successful run/)
    }
  })

  it('a failed run records failed + message + lastAttemptAt and keeps the last good data timestamps', () => {
    let doc = loadStatus(tmpFile())
    doc = applyRun(doc, 'ceb-generation', { ok: true, dataAsOf: '2026-11-24T18:15:00.000Z' }, T0)
    doc = applyRun(doc, 'ceb-generation', { ok: false, message: 'CEB load-curve: HTTP 403' }, hoursLater(3))
    const ceb = job(doc, 'ceb-generation')
    assert.equal(ceb.status, 'failed')
    assert.equal(ceb.message, 'CEB load-curve: HTTP 403')
    assert.equal(ceb.lastAttemptAt, hoursLater(3).toISOString())
    assert.equal(ceb.lastSuccessAt, T0.toISOString())
    assert.equal(ceb.dataAsOf, '2026-11-24T18:15:00.000Z')
  })

  it('CEB goes stale when the upstream data itself is older than 36h, even if the fetch succeeded', () => {
    let doc = loadStatus(tmpFile())
    doc = applyRun(doc, 'ceb-generation', { ok: true, dataAsOf: '2026-11-23T04:00:00.000Z', staleMessage: 'CEB has not published data newer than X.' }, T0)
    const ceb = job(doc, 'ceb-generation')
    assert.equal(ceb.status, 'stale')
    assert.equal(ceb.message, 'CEB has not published data newer than X.')
    assert.equal(ceb.lastSuccessAt, T0.toISOString())
  })

  it('reevaluate turns an idle ok job stale and leaves failures alone', () => {
    let doc = loadStatus(tmpFile())
    doc = applyRun(doc, 'catalog-ldflk', { ok: true, dataAsOf: '2026-10-20T08:37:47.000Z' }, T0)
    doc = applyRun(doc, 'catalog-nuuuwan', { ok: false, message: 'nuuuwan all.json: HTTP 404' }, T0)
    assert.equal(job(reevaluate(doc, hoursLater(71)), 'catalog-ldflk').status, 'ok')
    const later = reevaluate(doc, hoursLater(73))
    assert.equal(job(later, 'catalog-ldflk').status, 'stale')
    assert.match(job(later, 'catalog-ldflk').message, /may not be running/)
    assert.equal(job(later, 'catalog-nuuuwan').status, 'failed')
  })

  it('throttles timestamps for an unchanged verdict inside the heartbeat window, then refreshes them', () => {
    let doc = loadStatus(tmpFile())
    doc = applyRun(doc, 'catalog-ldflk', { ok: true, dataAsOf: '2026-10-20T08:37:47.000Z' }, T0)
    const soon = applyRun(doc, 'catalog-ldflk', { ok: true, dataAsOf: '2026-10-20T08:37:47.000Z' }, hoursLater(HEARTBEAT_HOURS - 1))
    assert.deepEqual(soon, doc)
    const later = applyRun(doc, 'catalog-ldflk', { ok: true, dataAsOf: '2026-10-20T08:37:47.000Z' }, hoursLater(HEARTBEAT_HOURS + 1))
    assert.equal(job(later, 'catalog-ldflk').lastSuccessAt, hoursLater(HEARTBEAT_HOURS + 1).toISOString())
  })

  it('a new failure is never throttled, and recovery returns to ok', () => {
    let doc = loadStatus(tmpFile())
    doc = applyRun(doc, 'ceb-generation', { ok: true, dataAsOf: T0.toISOString() }, T0)
    doc = applyRun(doc, 'ceb-generation', { ok: false, message: 'boom' }, hoursLater(1))
    assert.equal(job(doc, 'ceb-generation').status, 'failed')
    doc = applyRun(doc, 'ceb-generation', { ok: true, dataAsOf: hoursLater(1).toISOString() }, hoursLater(2))
    const ceb = job(doc, 'ceb-generation')
    assert.equal(ceb.status, 'ok')
    assert.equal(ceb.message, undefined)
  })

  it('saveStatus does not rewrite the file when only generatedAt would change; unknown jobs survive', () => {
    const file = tmpFile()
    fs.writeFileSync(file, JSON.stringify({ generatedAt: T0.toISOString(), jobs: [{ id: 'someone-elses-job', label: 'x', source: 'y', cadence: 'weekly', status: 'ok', lastSuccessAt: null, lastAttemptAt: null, dataAsOf: null }] }))
    const first = recordRun('ceb-generation', { ok: true, dataAsOf: T0.toISOString() }, { file, now: T0 })
    assert.equal(first.status, 'ok')
    const before = fs.readFileSync(file, 'utf8')
    assert.equal(saveStatus(loadStatus(file), file, hoursLater(1)), false)
    assert.equal(fs.readFileSync(file, 'utf8'), before)
    const saved = JSON.parse(before)
    assert.ok(saved.jobs.some((j) => j.id === 'someone-elses-job'))
    assert.deepEqual(validateStatus(saved), [])
  })
})
