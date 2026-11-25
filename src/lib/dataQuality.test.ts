import { describe, expect, it } from 'vitest'
import {
  detectSeriesIssues,
  findCopiedRows,
  findDuplicateSeries,
  findSpikes,
  findZeroRuns,
  type RegionSeries,
} from './dataQuality'

/** "1999=400 2000=459" → { 1999: 400, 2000: 459 } */
const s = (pairs: string): Record<number, number> =>
  Object.fromEntries(pairs.split(' ').map((p) => p.split('=').map(Number)))

describe('findSpikes', () => {
  // One rule: a point far above or below BOTH sides is a spike; a level shift
  // sits close to one side and noise is judged against the series' own swings.
  it.each<[string, string, Array<[number, boolean]>]>([
    // Southern Province electricity sales, GWh (decimal point lost).
    ['an isolated typo', '1999=400 2000=459 2001=46622 2002=470 2003=516 2004=571', [[2001, true]]],
    // Western land vehicles 2010: about 6× both sides, not a power of ten.
    ['an implausible jump', '2007=16793 2008=14969 2009=14396 2010=88570 2011=15177 2012=14367', [[2010, false]]],
    ['a dip to a tenth', '2006=1000 2007=1050 2008=95 2009=1100 2010=1150', [[2008, true]]],
    // Turnover tax after the 2011 reform: a level shift, never a spike.
    ['a level shift', '2008=10713 2009=10248 2010=13153 2011=2186 2012=87 2013=76 2014=57', []],
    ['a series that swings like this every year', '2000=10 2001=90 2002=8 2003=120 2004=9 2005=500 2006=11 2007=100', []],
    ['a jump off zero next to zeros of a small series', '2005=0 2006=0 2007=3 2008=0 2009=0 2010=4', []],
    ['changes with negative values are skipped', '2000=-2 2001=1 2002=40 2003=1 2004=2', []],
  ])('%s', (_label, raw, expected) => {
    expect(findSpikes(s(raw)).map((h) => [h.year, h.decimalSlip])).toEqual(expected)
  })
})

describe('findZeroRuns', () => {
  // One rule: zeros that read as "not reported" (a step to zero at the end, or
  // a gap inside a stock or a large count) are proposed; real zeros are not.
  it.each<[string, string, boolean, Array<[number, number, string]>]>([
    ['a step to zero until the end', '2002=39 2003=39 2004=39 2005=39 2006=0 2007=0 2008=0', false, [[2006, 2008, 'trailing']]],
    ['a decline to zero is real', '2002=400 2003=100 2004=20 2005=4 2006=0 2007=0', false, []],
    ['one final zero is not a run', '2002=40 2003=41 2004=42 2005=0', false, []],
    // Sabaragamuwa expressway km: 2, 0, 2 in a stock that only grows.
    ['a gap in a stock', '2017=0 2018=0 2019=2 2020=0 2021=2', true, [[2020, 2020, 'embedded']]],
    ['the same shape in a small flow count', '2017=1 2018=2 2019=2 2020=0 2021=3', false, []],
    ['a gap in a large count', '2016=2365 2017=2485 2018=2694 2019=0 2020=2610 2021=2717', false, [[2019, 2019, 'embedded']]],
    ['zeros scattered through a series are real', '2015=5 2016=0 2017=6 2018=0 2019=7', false, []],
  ])('%s', (_label, raw, stock, expected) => {
    expect(findZeroRuns(s(raw), stock).map((r) => [r.from, r.to, r.position])).toEqual(expected)
  })
})

describe('detectSeriesIssues', () => {
  // One rule per dataset-level finding: all zeros is dead, every region
  // stepping to zero in the same year is one finding for the dataset.
  const grow = (base: number) => ({ 2002: base, 2003: base + 1, 2004: base + 2, 2005: base + 3, 2006: 0, 2007: 0, 2008: 0 })
  it.each<[string, RegionSeries, Array<[string, string | undefined, number | undefined, string]>]>([
    ['all zeros', { Colombo: { 2005: 0, 2006: 0 }, Kandy: { 2005: 0, 2006: 0 } }, [['dead-series', undefined, undefined, 'purge']]],
    ['every region stops in 2006', { Western: grow(80), Southern: grow(50), Uva: grow(170), Northern: { 2002: 0, 2003: 0 } }, [['placeholder-zero', undefined, 2006, 'withhold']]],
    ['one region stops', { Western: grow(80), Southern: { 2002: 50, 2003: 51, 2004: 52, 2005: 53, 2006: 54 }, Uva: { 2002: 9, 2003: 9, 2004: 9 } }, [['placeholder-zero', 'Western', 2006, 'flag']]],
    ['clean data', { Western: { 2002: 5, 2003: 6, 2004: 7 }, Uva: { 2002: 1, 2003: 2, 2004: 3 } }, []],
  ])('%s', (_label, series, expected) => {
    const found = detectSeriesIssues({ datasetId: 'd', series }).map((c) => [c.kind, c.region, c.year, c.suggested])
    expect(found).toEqual(expected)
  })
})

describe('findCopiedRows', () => {
  // One rule: a region repeating another's changing, many-digit figures for
  // four or more years is a copy; small or carried-forward numbers are not.
  it.each<[string, RegionSeries, Array<[string, number, number]>]>([
    // Total Revenue: North Western 1999–2004 repeats Central.
    ['a copied stretch', {
      'Central Province': { 1999: 194, 2000: 574, 2002: 624, 2003: 978, 2004: 1077, 2005: 1272 },
      'North Western Province': { 1999: 194, 2000: 574, 2002: 624, 2003: 978, 2004: 1077, 2005: 1242 },
    }, [['North Western Province', 1999, 2004]]],
    ['small carried-forward counts', {
      Ampara: { 2015: 14, 2016: 14, 2017: 15, 2018: 15, 2019: 15 },
      Moneragala: { 2015: 14, 2016: 14, 2017: 15, 2018: 15, 2019: 15 },
    }, []],
  ])('%s', (_label, series, expected) => {
    expect(findCopiedRows('d', { Value: series }).map((c) => [c.region, c.year, c.untilYear])).toEqual(expected)
  })
})

describe('findDuplicateSeries', () => {
  // One rule: identical cell for cell → purge candidate on the later dataset;
  // mostly identical → a note; different → nothing.
  const regions = ['Western', 'Southern', 'Uva', 'Central', 'Eastern']
  const make = (f: (r: number, y: number) => number): RegionSeries =>
    Object.fromEntries(regions.map((name, r) => [name, Object.fromEntries([2010, 2011, 2012, 2013, 2014].map((y) => [y, f(r, y)]))]))
  const base = make((r, y) => 1000 + r * 37 + y)
  it.each<[string, RegionSeries, Array<[string, string]>]>([
    ['an exact copy', make((r, y) => 1000 + r * 37 + y), [['purge', 'a']]],
    ['the same except one year', make((r, y) => (y === 2014 ? 5 : 1000 + r * 37 + y)), [['note', 'a']]],
    ['different figures', make((r, y) => 3000 + r * 11 + y), []],
  ])('%s', (_label, other, expected) => {
    const found = findDuplicateSeries([
      { datasetId: 'a', level: 'province', series: base },
      { datasetId: 'b', level: 'province', series: other },
    ])
    expect(found.map((c) => [c.suggested, c.duplicateOf])).toEqual(expected)
    expect(found.every((c) => c.datasetId === 'b')).toBe(true)
  })
})
