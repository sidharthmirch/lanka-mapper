import { describe, expect, it } from 'vitest'
import { assessFreshness, formatAge, formatDataTime, parseDataTime } from './freshness'

const NOW = Date.parse('2026-11-24T12:00:00Z')

describe('assessFreshness never calls dated data live', () => {
  it.each([
    ['hourly reading from 30 min ago', '2026-11-24T11:30:00Z', 'hourly', 'ok', 'live'],
    ['hourly reading from five months ago', '2026-06-20 23:45:00', 'hourly', 'ok', 'stale'],
    ['fresh data from a job marked stale', '2026-11-24T11:55:00Z', 'hourly', 'stale', 'stale'],
    ['fresh data from a failed job', '2026-11-24T11:55:00Z', 'daily', 'failed', 'failed'],
    ['daily catalog from yesterday', '2026-11-23T09:00:00Z', 'daily', 'ok', 'live'],
    ['manual snapshot', '2025-01-01T00:00:00Z', 'manual', 'ok', 'current'],
    ['no timestamp at all', null, 'hourly', 'ok', 'unknown'],
  ] as const)('%s → %s', (_label, asOf, cadence, status, expected) => {
    expect(assessFreshness({ asOf, cadence, status, now: NOW }).state).toBe(expected)
  })
})

describe('data time copy', () => {
  it('reads a bare CEB reading time as Sri Lanka time and prints it back unchanged', () => {
    const date = parseDataTime('2026-06-20 23:45:00')
    expect(date?.toISOString()).toBe('2026-06-20T18:15:00.000Z')
    expect(formatDataTime(date!)).toBe('20 Jun 2026, 23:45')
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
