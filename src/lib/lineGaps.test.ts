import { describe, expect, it } from 'vitest'
import { axisStartsAtZero, lineSegments, needsObservationMarkers } from './lineGaps'

describe('lines break at missing years and isolated observations stay visible (D17, D81)', () => {
  const axis = [2000, 2001, 2002, 2003, 2004, 2005]
  it.each<[string, Record<number, number | null>, number[][], number[]]>([
    ['no gaps: one run', { 2000: 1, 2001: 2, 2002: 3, 2003: 4, 2004: 5, 2005: 6 }, [[2000, 2001, 2002, 2003, 2004, 2005]], []],
    ['a withheld year splits the line', { 2000: 1, 2001: 2, 2002: null, 2003: 4, 2004: 5, 2005: 6 }, [[2000, 2001], [2003, 2004, 2005]], []],
    ['a lone observation between gaps is isolated', { 2000: 1, 2001: 2, 2003: 4, 2005: 6 }, [[2000, 2001]], [2003, 2005]],
    ['zero is a value, not a gap', { 2000: 0, 2001: 0, 2002: 3 }, [[2000, 2001, 2002]], []],
  ])('%s', (_label, values, segments, isolated) => {
    expect(lineSegments(axis, values)).toEqual({ segments, isolated })
  })
})

describe('every observation gets a marker when points are few or unevenly spaced (D81)', () => {
  const annual = Array.from({ length: 60 }, (_, i) => 1960 + i)
  const census = [1871, 1881, 1891, 1901, 1911, 1921, 1931, 1946, 1953, 1963, 1971, 1981, 2001, 2012, 2024]
  it.each<[string, number[], boolean]>([
    ['short annual series', annual.slice(0, 20), true],
    ['long annual series', annual, false],
    ['census years', census, true],
    ['long series with one missing year', annual.filter((y) => y !== 1990), true],
  ])('%s', (_label, years, expected) => {
    expect(needsObservationMarkers(years)).toBe(expected)
  })
})

describe('a fitted y-axis is detected so the chart can say so (D40)', () => {
  it.each<[string, number[], boolean]>([
    ['starts at zero', [0, 100, 200], true],
    ['fitted above zero', [100, 150, 200], false],
    ['spans zero', [-50, 0, 50], true],
    ['all negative, fitted', [-200, -150, -100], false],
  ])('%s', (_label, ticks, expected) => {
    expect(axisStartsAtZero(ticks)).toBe(expected)
  })
})
