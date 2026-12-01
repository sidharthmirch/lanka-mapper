import { describe, expect, it } from 'vitest'
import type { MeasureSpec } from '@/types'
import {
  canonicalUnitLabel,
  dropLeadingZeroRun,
  type LeadingZeroOptions,
  inferMeasure,
  inferSourceDecimals,
  isCumulativeWithinYear,
  legacyUnitFromMeasure,
  parseNumericCell,
  parsePeriodKey,
  requiresYearEnd,
  rollupToAnnual,
  widenSourceDecimals,
} from './measure'

describe('parseNumericCell', () => {
  it.each([
    [1234, 1234],
    ['1,234', 1234],
    ['2,375,415', 2375415],
    ['17.6', 17.6],
    ['12.5*', 12.5],
    ['1,234(a)', 1234],
    ['98.1 r', 98.1],
    ['45%', 45],
    ['-0.7', -0.7],
    [0, 0],
    ['-', null],
    ['–', null],
    ['n.a.', null],
    ['…', null],
    ['', null],
    ['   ', null],
    [null, null],
    ['31.12.2019', null],
    ['3-19', null],
    [Number.NaN, null],
  ])('%j → %j', (cell, expected) => {
    expect(parseNumericCell(cell)).toBe(expected)
  })
})

describe('dropLeadingZeroRun', () => {
  const series = (pairs: string) => pairs.split(' ').map((p) => p.split('=')).map(([k, v]) => [k, Number(v)] as [string, number])
  it.each([
    // CBSL "not yet collected": zeros until the series starts, none after.
    ['placeholder run is dropped', '2000=0 2001=0 2004=0 2005=203688 2006=210000', ['2000', '2001', '2004']],
    ['unsorted keys are ordered by period', '2005=58.31 2000=0 2006=60', ['2000']],
    ['monthly placeholder run', '2009-11=0 2009-12=0 2010-01=96.52 2010-02=97', ['2009-11', '2009-12']],
    // Zeros that recur after the data starts are real, so the leading ones are too.
    ['a later zero keeps every zero', '2019=0 2020=0 2021=1 2022=0 2023=4', []],
    ['an all-zero series is real', '2019=0 2020=0 2021=0', []],
    ['no leading zero', '2019=5 2020=0 2021=3', []],
    // A sibling region shows zero is a value of the measure (Kilinochchi has no expressway).
    ['sibling evidence keeps the run', '2008=0 2010=0 2011=44 2012=44', [], { zeroIsMeaningful: true }],
    // Ramping up from zero is data, not a placeholder (mobile subscriptions).
    ['a ramp from zero keeps the run', '1988=0 1989=0 1990=1010 1995=51316 2000=430202', []],
    ['one non-zero value cannot show a step', '2019=0 2020=0 2021=2.64', []],
  ] as Array<[string, string, string[], LeadingZeroOptions?]>)('%s', (_label, raw, dropped, options) => {
    const result = dropLeadingZeroRun(series(raw), options)
    expect(result.dropped).toEqual(dropped)
    expect(result.kept).toHaveLength(series(raw).length - dropped.length)
  })
})

describe('inferSourceDecimals', () => {
  it.each([
    [[2309810, 1217260], 0],
    [[15.9, 22, 0], 1],
    [[0.1 + 0.2, 1.5], 1],
    [[12.345, 1.2], 3],
    [[0.088010668754578], 4],
  ])('%j publishes %i decimals', (values, expected) => {
    expect(inferSourceDecimals(values)).toBe(expected)
  })
})

describe('canonicalUnitLabel', () => {
  it.each([
    ['Million', 'Mn'],
    ['Mn.', 'Mn'],
    ['Rs. million', 'Rs. Mn'],
    ["' 000", "'000"],
    ['Billions', 'Bn'],
    ["Rs. '000", "Rs. '000"],
    ['Percentage', '%'],
    ['Metric Tonne', 'tonnes'],
    ['Giga Watt hours', 'GWh'],
    ['Index Value', 'index'],
    ['Unit', ''],
    ['n.a.', ''],
    [' ', ''],
    ['Rs./month', 'Rs./month'],
  ])('%j → %j', (raw, expected) => {
    expect(canonicalUnitLabel(raw)).toBe(expected)
  })
})

describe('inferMeasure', () => {
  // [scale string, title, sample values, category, expected subset]
  const cases: Array<[string, string, number[], string, Partial<MeasureSpec>]> = [
    // explicit units
    ['%', 'Licensed Commercial Banks- Core Capital Ratio (Tier I Capital)', [14.2], '', { kind: 'percent', unit: '%', additive: false }],
    ['Rs. million', 'Central Government Revenue - Tax Revenue', [346268], 'Central Government Finance-Central Government Revenue', { kind: 'currency', currency: 'Rs', scale: 1e6, additive: true, annualRollup: 'sum' }],
    ['Metric Tonne', 'Port Services - Cargo handled', [9169513], 'Transport-Port Services', { kind: 'quantity', unit: 'tonnes', additive: true, annualRollup: 'sum' }],
    ['Index Value', 'Wearing apparel', [94.1], 'Industry and Housing-Index of Industrial Production', { kind: 'index', additive: false, annualRollup: 'mean' }],
    ['kWh', 'Electricity - Per capita electricity consumption', [56.78], 'Electricity-Electricity', { kind: 'rate', additive: false }],
    ['', 'Tourist Arrivals by Sex', [51.9, 48.1], '', { kind: 'percent', unit: '%', additive: false }],
    // magnitudes the scale string omits but the source conventions state
    [' ', 'Mid Year Population-Uva', [1376, 1400], 'Population Statistics-Mid-Year Population by Province', { kind: 'count', unit: 'persons', scale: 1e3, additive: true, annualRollup: 'last' }],
    [' ', 'Labour Statistics-Employment-Industrial Category-Services', [4061], 'Labour Force and Employment-Employment', { kind: 'count', scale: 1e3 }],
    ['Millions', "Secondary income - Workers' Remittances", [693.3], 'Balance of Payments-Secondary Income', { kind: 'currency', currency: 'US$', scale: 1e6 }],
    ['Millions', 'EDS - Central Bank - long term', [1200.5], 'Central Government Finance-Debt Statistics', { kind: 'currency', currency: 'US$', scale: 1e6, annualRollup: 'last' }],
    // magnitude and currency in the title
    ['', 'Inflow of workers Remittances by country US Million', [], '', { kind: 'currency', currency: 'US$', scale: 1e6 }],
    [' ', 'Earnings from Tourism-cumulative-Rs. bn.', [338.1], 'Tourism-Tourism', { kind: 'currency', currency: 'Rs', scale: 1e9, annualRollup: 'last' }],
    ['', "Crude petroleum (t '000) - Imports", [1800], 'ENERGY annual values', { kind: 'quantity', unit: 'tonnes', scale: 1e3 }],
    // title cues without a unit
    ['', 'Occupancy Rate by District', [], '', { kind: 'percent', additive: false }],
    ['NULL', 'Tourist Arrivals - Y-o-Y Change', [14.3], 'Tourism-Tourism', { kind: 'percent', annualRollup: 'last' }],
    [' ', 'Informal Private Sector Wage Rate Index (2018=100)(Nominal) - Y-o-Y Change', [12.1], '', { kind: 'percent' }],
    [' ', 'Informal Private Sector Wage Rate Index (2018=100)(Nominal)', [215.5], '', { kind: 'index', additive: false }],
    [' ', 'National Savings Bank - Savings Deposits Rates', [4], 'Interest Rates-Commercial Bank Lending and Deposit Rates', { kind: 'percent' }],
    [' ', 'Month End Exchange Rates (GBP)', [401.3], 'Exchange Rates-Monthly Exchange Rates', { kind: 'currency', currency: 'Rs', unit: 'per GBP', additive: false, annualRollup: 'last' }],
    [' ', 'Monthly Average Exchange Rates', [300.1], 'Exchange Rates-Monthly Exchange Rates', { additive: false, annualRollup: 'mean' }],
    [' ', 'Crude Oil Futures Prices - Brent (Benchmark price)', [74.7], 'Petroleum-Average Crude Oil Prices', { kind: 'currency', currency: 'US$', additive: false, annualRollup: 'mean' }],
    [' ', 'Paddy Yield - Bushels per Acre - Northern', [92], 'Agriculture-Paddy', { kind: 'rate', unit: 'bushels/acre', additive: false }],
    ['Million', 'Estimated Tea Production - Central', [160], 'Agriculture-Tea', { kind: 'quantity', unit: 'kg', scale: 1e6 }],
    ['', 'Accommodations by District', [], '', { kind: 'count', unit: 'rooms', additive: true }],
    ['', 'Total Vehicle Population - MOTOR TRICYCLES', [1184337], 'Total Vehicle Population', { kind: 'count', unit: 'vehicles', annualRollup: 'last' }],
    // The first count noun in the title names the unit.
    ['', 'Employed - Wholesale and Retail Trade, Repair of Motor Vehicles and Motorcycles', [1200], 'Labour Force', { kind: 'count', unit: 'persons' }],
    ['Numbers', 'Total Tourist Arrivals', [174608], 'Tourism-Tourist Arrivals', { kind: 'count', unit: 'persons', annualRollup: 'sum' }],
    ['Number', 'Port Services - Vessels arrived', [380], 'Transport-Port Services', { annualRollup: 'sum' }],
    [' ', 'Foreign Employment-Departures for Foreign Employment', [311056], 'Labour Force and Employment-Foreign Employment', { annualRollup: 'sum' }],
    ['Unit', 'Banking Sector- Number of Banks COLOMBO', [24], 'Banking Sector-All Banks', { kind: 'count', additive: false }],
    ['Unit', 'Banking Sector- Number of Branches COLOMBO', [715], 'Banking Sector-All Banks', { kind: 'count', additive: true, annualRollup: 'last' }],
    ['', 'Time to prepare and pay taxes (hours)', [129], 'World Bank - Sri Lanka Data', { kind: 'quantity', unit: 'hours', additive: false }],
    ['Rs./month', 'Household Expenditure by District', [63030], '', { kind: 'currency', currency: 'Rs', unit: '/month', additive: false }],
  ]

  it.each(cases)('%j %j', (scale, title, values, category, expected) => {
    expect(inferMeasure(scale, title, values, { category })).toMatchObject(expected)
  })

  it('takes precision from the published values, not from arithmetic noise', () => {
    expect(inferMeasure('', 'Population by District', [2309810, 1217260]).sourceDecimals).toBe(0)
    expect(inferMeasure('%', 'Occupancy Rate', [15.9, 22, 0]).sourceDecimals).toBe(1)
  })

  it('never calls a rate, percent or index additive', () => {
    const nonAdditive = [
      inferMeasure('%', 'Share of exports', []),
      inferMeasure('', 'Crude Birth Rate-All Island', []),
      inferMeasure('', 'Merchandise Export Volume Index (1997=100)', []),
    ]
    nonAdditive.forEach((m) => expect(m.additive).toBe(false))
  })
})

describe('legacyUnitFromMeasure', () => {
  it.each([
    [{ kind: 'currency', unit: '', currency: 'Rs', scale: 1e6, additive: true }, 'Rs. Mn'],
    [{ kind: 'count', unit: 'persons', scale: 1e3, additive: true }, "'000 persons"],
    [{ kind: 'currency', unit: '/month', currency: 'Rs', scale: 1, additive: false }, 'Rs./month'],
    [{ kind: 'percent', unit: '%', scale: 1, additive: false }, '%'],
  ] as Array<[MeasureSpec, string]>)('%j → %j', (measure, expected) => {
    expect(legacyUnitFromMeasure(measure)).toBe(expected)
  })
})

describe('widenSourceDecimals', () => {
  it.each([
    [{}, 2, { a: { sourceDecimals: 2 } }],
    [{ a: { sourceDecimals: 1 } }, 3, { a: { sourceDecimals: 3 } }],
    [{ a: { sourceDecimals: 3 } }, 1, { a: { sourceDecimals: 3 } }],
  ])('%j learning %i decimals for a → %j, unchanged state kept as is', (before, decimals, expected) => {
    const after = widenSourceDecimals(before, 'a', decimals)
    expect(after).toEqual(expected)
    expect(after === before).toBe(JSON.stringify(before) === JSON.stringify(expected))
  })
})

describe('parsePeriodKey', () => {
  it.each([
    ['2024', { year: 2024, month: null }],
    ['2024-03', { year: 2024, month: 3 }],
    ['2024-03-01', { year: 2024, month: 3 }],
    ['2024 Q2', { year: 2024, month: 6 }],
    ['2019/20', { year: 2019, month: null }],
    ['2019-20', { year: 2019, month: null }],
    ['2011-12', { year: 2011, month: 12 }],
    ['2012/2013', { year: 2012, month: null }],
    ['2019/22', null],
    ['31.12.2019', null],
  ])('%j → %j', (raw, expected) => {
    expect(parsePeriodKey(raw)).toEqual(expected)
  })
})

describe('rollupToAnnual', () => {
  const months = (year: number, values: number[]): Array<[string, number]> =>
    values.map((v, i) => [`${year}-${String(i + 1).padStart(2, '0')}`, v])

  it('sums a flow over complete years and drops a partial year instead of under-reporting it', () => {
    const arrivals = [...months(2024, Array(12).fill(100)), ...months(2025, [50, 50, 50])]
    const result = rollupToAnnual(arrivals, 'sum')
    expect(result.values).toEqual({ 2024: 1200 })
    expect(result.incompleteYears).toEqual([2025])
    expect(result.latestObservation).toBe('2025-03')
  })

  it('sums quarterly flows when all four quarters are published', () => {
    const quarters: Array<[string, number]> = [['2022-03', 369882], ['2022-06', 428914], ['2022-09', 484573], ['2022-12', 467764]]
    expect(rollupToAnnual(quarters, 'sum').values).toEqual({ 2022: 1751133 })
  })

  it('averages rates over complete years', () => {
    expect(rollupToAnnual(months(2023, [9, 9, 9, 9, 9, 9, 8, 8, 8, 8, 8, 8]), 'mean').values).toEqual({ 2023: 8.5 })
  })

  it('takes the latest position of a stock, including the current partial year', () => {
    const debt = [...months(2025, Array(12).fill(1).map((_, i) => 100 + i)), ...months(2026, [200, 201])]
    expect(rollupToAnnual(debt, 'last').values).toEqual({ 2025: 111, 2026: 201 })
  })

  it('needs the year-end value when December carries the annual figure', () => {
    const ytd = [...months(2024, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), ...months(2025, [1, 2, 3])]
    expect(rollupToAnnual(ytd, 'last', { requireYearEnd: true }).values).toEqual({ 2024: 12 })
  })

  it('passes annual series through and keys fiscal years by their starting year', () => {
    const hies: Array<[string, number]> = [['2012/13', 6.7], ['2016', 4.1], ['2019', 3]]
    expect(rollupToAnnual(hies, 'mean').values).toEqual({ 2012: 6.7, 2016: 4.1, 2019: 3 })
  })

  it('does not leak floating-point noise into summed values', () => {
    const earnings = months(2022, [28.1, 28.1, 28.1, 28.1, 28.1, 28.1, 28.1, 28.1, 28.1, 28.1, 28.1, 28.9])
    expect(rollupToAnnual(earnings, 'sum').values[2022]).toBe(338)
  })
})

describe('isCumulativeWithinYear / requiresYearEnd', () => {
  const series = (pairs: Array<[string, number]>) => pairs.map(([k, v]) => [parsePeriodKey(k)!, v] as [NonNullable<ReturnType<typeof parsePeriodKey>>, number])

  it('recognises a year-to-date fiscal series that resets every January', () => {
    const revenueAndGrants: Array<[string, number]> = [
      ...[468, 1031, 1499, 1958, 2400, 2810, 3200, 3650, 4050, 4500, 4961, 5485].map((v, i) => [`2025-${String(i + 1).padStart(2, '0')}`, v] as [string, number]),
      ...[420, 900, 1300, 1800, 2200, 2600, 3000, 3400, 3800, 4200, 4600, 5100].map((v, i) => [`2024-${String(i + 1).padStart(2, '0')}`, v] as [string, number]),
    ]
    expect(isCumulativeWithinYear(series(revenueAndGrants))).toBe(true)
  })

  it('does not mistake a growing monthly flow for a cumulative one', () => {
    const arrivals: Array<[string, number]> = [
      ...[210, 200, 180, 150, 120, 130, 170, 160, 130, 150, 190, 240].map((v, i) => [`2024-${String(i + 1).padStart(2, '0')}`, v] as [string, number]),
      ...[250, 240, 230, 175, 133, 138, 200, 198, 159, 170, 200, 250].map((v, i) => [`2025-${String(i + 1).padStart(2, '0')}`, v] as [string, number]),
    ]
    expect(isCumulativeWithinYear(series(arrivals))).toBe(false)
  })

  it.each([
    ['Earnings from Tourism-cumulative-USD mn.', false, true],
    ['Tourist Arrivals - Y-o-Y Change', false, true],
    ['Total Tourist Arrivals', false, false],
    ['Revenue and Grants', true, true],
  ])('%j (detected cumulative: %j) → %j', (title, detected, expected) => {
    expect(requiresYearEnd(inferMeasure('', title, [1]), title, detected)).toBe(expected)
  })
})
