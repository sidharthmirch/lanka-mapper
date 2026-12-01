import { describe, expect, it } from 'vitest'
import type { PipelineJobStatus } from '@/types'
import { formatAge, formatDataTime, formatObservationPeriod, jobFreshness, parseDataTime } from './freshness'

const NOW = Date.parse('2026-11-25T06:00:00Z')

function job(overrides: Partial<PipelineJobStatus>): PipelineJobStatus {
  return {
    id: 'ceb-generation',
    label: 'CEB generation mix',
    source: 'https://edlcare.edl.lk/gensum',
    cadence: 'daily',
    status: 'ok',
    lastSuccessAt: '2026-11-25T04:16:20Z',
    lastAttemptAt: '2026-11-25T04:16:20Z',
    dataAsOf: '2026-11-24T18:15:00Z',
    ...overrides,
  }
}

describe('jobFreshness judges age in the browser, not by the status field', () => {
  it.each<[string, Partial<PipelineJobStatus>, string]>([
    ['CEB day published last night', {}, 'current'],
    ['CEB curve from June, status still "ok"', { dataAsOf: '2026-06-20T18:15:00Z' }, 'stale'],
    ['CEB job that reports failure', { status: 'failed', message: 'gensum returned 503' }, 'failed'],
    ['catalog snapshot taken two hours ago', { id: 'catalog-ldflk', dataAsOf: '2026-10-20T08:37:47Z' }, 'current'],
    ['catalog whose last good run was four days ago', { id: 'catalog-nuuuwan', lastSuccessAt: '2026-11-21T04:12:46Z' }, 'stale'],
    ['job with no timestamp', { id: 'catalog-ldflk', lastSuccessAt: null }, 'unknown'],
    // A yearly table checked today is not late because its publisher last changed it in September.
    ['population checked today, published in September', { id: 'population-cbsl', lastSuccessAt: '2026-11-24T20:27:49Z', dataAsOf: '2026-09-29T12:52:17Z' }, 'current'],
    ['population not checked for five days', { id: 'population-cbsl', lastSuccessAt: '2026-11-20T04:00:00Z', dataAsOf: '2026-09-29T12:52:17Z' }, 'stale'],
  ])('%s → %s', (_label, overrides, expected) => {
    expect(jobFreshness(job(overrides), NOW).state).toBe(expected)
  })

  // One rule: the age is measured from the date a view shows for the job, never from a different field.
  it.each<[string, Partial<PipelineJobStatus>, string]>([
    ['CEB: the reading time', {}, '2026-11-24T18:15:00.000Z'],
    ['population: the last good check', { id: 'population-cbsl', lastSuccessAt: '2026-11-25T20:27:49.123Z', dataAsOf: '2026-09-29T12:52:17Z' }, '2026-11-25T20:27:49.123Z'],
    ['catalog: the last good check', { id: 'catalog-ldflk', dataAsOf: '2026-10-20T08:37:47Z' }, '2026-11-25T04:16:20.000Z'],
  ])('%s', (_label, overrides, asOf) => {
    const f = jobFreshness(job(overrides), Date.parse(asOf) + 3_600_000)
    expect([f.asOf?.toISOString(), f.ageMs]).toEqual([asOf, 3_600_000])
  })
})

describe('data time copy', () => {
  it('reads a bare CEB reading time as Sri Lanka time and prints it back unchanged', () => {
    const date = parseDataTime('2026-11-24 23:45:00')
    expect(date?.toISOString()).toBe('2026-11-24T18:15:00.000Z')
    expect(formatDataTime(date!)).toBe('24 Nov 2026, 23:45')
  })

  it.each([
    [12 * 60_000, '12 min'],
    [5 * 3_600_000, '5 h'],
    [3 * 86_400_000, '3 days'],
    [157 * 86_400_000, '5 months'],
  ])('%d ms → %s', (ms, expected) => {
    expect(formatAge(ms)).toBe(expected)
  })
})

describe('formatObservationPeriod keeps the source precision', () => {
  it.each([
    ['2012', '2012'],
    ['2024-03', 'Mar 2024'],
    ['2026-11-24', '24 Nov 2026'],
    [null, null],
  ])('%s → %s', (raw, expected) => {
    expect(formatObservationPeriod(raw)).toBe(expected)
  })
})
