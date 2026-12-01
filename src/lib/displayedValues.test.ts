import { describe, expect, it } from 'vitest'
import type { DatasetManifestEntry, MeasureSpec } from '@/types'
import { resolveMapDecision } from './normalize'
import { classIndexFor } from './classify'
import {
  compactShowAsLabels,
  buildDisplayBase,
  buildDisplayFrame,
  denominatorCaption,
  denominatorText,
  legendFormatter,
  measureTitle,
  resolveDisplay,
  showAsChoices,
  shownAsSuffix,
  shownSubtitle,
  valueModeForChoice,
  WHOLE_REGION_LABEL,
  type ValueMode,
} from './displayedValues'
import { normalizationOption, type DenominatorInfo } from './normalize'
import { useAppStore } from '@/store'

const count = (unit: string, additive = true): MeasureSpec => ({ kind: 'count', unit, scale: 1, sourceDecimals: 0, additive })

const crime = {
  id: 'crime-by-district', name: 'Crime by District', category: 'Crime & Safety', level: 'district' as const, unit: 'incidents',
  defaultMetric: 'Value', measure: count('incidents'), years: [2000, 2005, 2010],
}
const literacy = {
  id: 'literacy-rate-by-district', name: 'Literacy Rate by District', level: 'district' as const, unit: '%', defaultMetric: 'Value',
  measure: { kind: 'percent', unit: '%', scale: 1, sourceDecimals: 1, additive: false } as MeasureSpec,
}
const widgets = { id: 'widgets', name: 'Widgets Shipped', level: 'district' as const, unit: '', defaultMetric: 'Value', measure: count('') }

describe('valueMode resolution', () => {
  // One rule: 'auto' follows the decision, 'total' is always symbols, a valid option id picks that
  // rate, an unknown or unavailable one falls back to auto, and an existing rate has no choice.
  it.each<[string, typeof crime | typeof literacy | typeof widgets, ValueMode, string, string | null]>([
    ['auto follows the recommendation', crime, 'auto', 'normalized-choropleth', 'per-100k'],
    ['total draws symbols', crime, 'total', 'symbols', null],
    ['a listed option is selected', crime, 'per-1000', 'normalized-choropleth', 'per-1000'],
    ['an option the rule does not list falls back', crime, 'pct-area', 'normalized-choropleth', 'per-100k'],
    ['a rate ignores total', literacy, 'total', 'choropleth', null],
    ['a total without a denominator stays symbols', widgets, 'per-1000', 'symbols', null],
  ])('%s', (_label, entry, mode, display, option) => {
    const decision = resolveMapDecision(entry, 'Value', 'district')
    const resolved = resolveDisplay(decision, mode, 'district', entry === crime ? crime.years : undefined)
    expect(resolved.display).toBe(display)
    expect(resolved.option?.id ?? null).toBe(option)
  })

  // One rule: the menu lists available rates (recommended first) plus Total, is empty when there is
  // nothing to choose, and picking the recommendation stores 'auto' (so the URL stays clean).
  it.each<[string, typeof crime | typeof literacy | typeof widgets, string[]]>([
    ['incidents', crime, ['per-100k', 'per-1000', 'total']],
    ['already a rate', literacy, []],
    ['no denominator', widgets, []],
  ])('Show as menu: %s', (_label, entry, ids) => {
    const decision = resolveMapDecision(entry, 'Value', 'district')
    expect(showAsChoices(decision, 'district').map((c) => c.id)).toEqual(ids)
    if (decision.option) {
      expect(valueModeForChoice(decision.option.id, decision.option)).toBe('auto')
      expect(valueModeForChoice('total', decision.option)).toBe('total')
    }
  })
})

describe('denominatorCaption', () => {
  const pop = (basis: DenominatorInfo['basis'], year: number, bracket?: [number, number]): DenominatorInfo =>
    ({ kind: 'population', value: 1, year, basis, ...(bracket ? { bracket } : {}) })
  // One rule: the caption names the weakest basis on screen (nearest > interpolated >
  // share-interpolated > estimate-adjusted > estimate > census), with "(n of m)" when only some regions use it.
  it.each<[string, DenominatorInfo[], string | null]>([
    ['census', [pop('census', 2012), pop('census', 2012)], 'Population: 2012 census'],
    ['estimate', [pop('estimate', 2025), pop('estimate', 2025)], 'Population: 2025 official estimate'],
    ['adjusted estimate', [pop('estimate-adjusted', 2018, [2012, 2024]), pop('estimate-adjusted', 2018, [2012, 2024])], 'Population: 2018 official estimate, census-adjusted'],
    ['census shares, some regions', [pop('share-interpolated', 2001, [1981, 2012]), pop('census', 2001), pop('census', 2001)], 'Population estimated from census shares, 1981–2012 (1 of 3)'],
    ['census shares, widest bracket', [pop('share-interpolated', 2005, [2001, 2012]), pop('share-interpolated', 2005, [1981, 2012])], 'Population estimated from census shares, 1981–2012'],
    ['interpolated', [pop('interpolated', 1975, [1971, 1981]), pop('interpolated', 1975, [1971, 1981])], 'Population interpolated 1971–1981'],
    ['nearest', [pop('nearest', 2025), pop('share-interpolated', 2028, [2012, 2024])], 'Population: nearest figure (2025) (1 of 2)'],
    ['none', [], null],
  ])('%s', (_label, infos, expected) => {
    expect(denominatorCaption(normalizationOption('per-1000'), infos)).toBe(expected)
  })
})

describe('denominatorText', () => {
  const pop = (basis: DenominatorInfo['basis'], year: number, bracket?: [number, number]): DenominatorInfo =>
    ({ kind: 'population', value: 2_440_000, year, basis, ...(bracket ? { bracket } : {}) })
  // One rule: the tooltip names the basis and, where there is one, the census bracket.
  it.each<[DenominatorInfo, RegExp]>([
    [pop('census', 2012), /, 2012 census$/],
    [pop('estimate', 2025), /, 2025 official estimate$/],
    [pop('estimate-adjusted', 2018, [2012, 2024]), /, 2018 official estimate, adjusted to the 2012 and 2024 censuses$/],
    [pop('share-interpolated', 2005, [2001, 2012]), /, estimated from census shares 2001–2012$/],
    [pop('interpolated', 1975, [1971, 1981]), /, interpolated 1971–1981$/],
    [pop('nearest', 2012), /, nearest figure \(2012\)$/],
  ])('%o', (info, expected) => {
    expect(denominatorText(info)).toMatch(expected)
  })
})

describe('household denominators in tooltips and legends', () => {
  const homes = (basis: DenominatorInfo['basis'], year: number, bracket?: [number, number]): DenominatorInfo =>
    ({ kind: 'households', value: 661_822, year, basis, ...(bracket ? { bracket } : {}) })
  const option = normalizationOption('per-100-households')
  // One rule: households name their basis (census, or estimated from population and census household
  // sizes), and the legend caption names the weakest one on screen.
  it.each<[DenominatorInfo[], RegExp, string]>([
    [[homes('census', 2024), homes('census', 2024)], /households, 2024 census$/, 'Households: 2024 census'],
    [[homes('ratio-interpolated', 2018, [2012, 2024]), homes('census', 2018)], /households, from population and the 2012 and 2024 census household sizes$/, 'Households estimated from census household sizes, 2012–2024 (1 of 2)'],
    [[homes('ratio-carried', 2025, [2024, 2024])], /households, from population and the 2024 census household size$/, 'Households: 2025 estimate from the 2024 census household size'],
  ])('%o', (infos, text, caption) => {
    expect(denominatorText(infos[0])).toMatch(text)
    expect(denominatorCaption(option, infos)).toBe(caption)
  })
})

describe('legendFormatter', () => {
  const rate: MeasureSpec = { kind: 'rate', unit: 'per 1,000 residents', scale: 1, sourceDecimals: 1, additive: false }
  // R4.1 / R4.2: breaks show the nice step's decimals (no "20.0"); the ends keep the measure's precision.
  it.each<[{ breaks: number[]; step: number }, number, string]>([
    [{ breaks: [5, 20], step: 5 }, 20, '20'],
    [{ breaks: [0.5, 1.5], step: 0.5 }, 1.5, '1.5'],
    [{ breaks: [5, 20], step: 5 }, 3.37, '3.4'],
    [{ breaks: [5, 20], step: 5 }, 41.04, '41.0'],
  ])('%j formats %s as %s', (classes, value, text) => {
    expect(legendFormatter(classes, rate)(value)).toBe(text)
  })
})

describe('classes through playback', () => {
  // R5.1 / R5.5: breaks are fixed across applyMapYearFromSeries years and interpolated frames;
  // only the class counts move.
  it('keeps breaks across years and frames', () => {
    const regions = ['Colombo', 'Gampaha', 'Kandy', 'Galle', 'Jaffna', 'Kurunegala', 'Ratnapura', 'Badulla', 'Matara', 'Kegalle']
    const seriesData = Object.fromEntries(regions.map((r, i) => [r, { 2000: 100 + i * 40, 2005: 300 + i * 50, 2010: 900 + i * 90 }]))
    const entry = { ...crime, hasTime: true } as unknown as DatasetManifestEntry
    useAppStore.setState({ datasetManifest: [entry], currentDataset: crime.id, currentDatasetLevel: 'district', selectedMetric: 'Value', seriesData, valueMode: 'auto' })

    const snapshot = () => {
      const s = useAppStore.getState()
      const base = buildDisplayBase({ entry, metric: 'Value', level: 'district', rawMeasure: crime.measure, valueMode: s.valueMode, seriesData: s.seriesData, data: null, year: s.currentYear })
      return { base, frame: buildDisplayFrame(base, s.data, s.currentYear, s.mapFrame, 25) }
    }

    expect(useAppStore.getState().applyMapYearFromSeries(2000)).toBe(true)
    const early = snapshot()
    expect(useAppStore.getState().applyMapYearFromSeries(2010)).toBe(true)
    const late = snapshot()
    useAppStore.getState().applyMapInterpolatedFrame(2005, 2010, 0.4)
    const before = snapshot()
    useAppStore.getState().applyMapInterpolatedFrame(2005, 2010, 0.5)
    const mid = snapshot()

    expect(early.base.option?.id).toBe('per-100k')
    expect(late.base.classification).toEqual(early.base.classification)
    expect(mid.base.classification).toEqual(early.base.classification)
    expect(late.frame.classCounts).not.toEqual(early.frame.classCounts)
    expect(useAppStore.getState().mapFrame).toEqual({ y0: 2005, y1: 2010, t: 1 })
    // A frame between two data years shows the nearer year's published figure, never one in between.
    const at = (y: number) => late.base.series.values.Colombo[y]
    expect(before.frame.byName.get('colombo')!.value).toBe(at(2005))
    expect(mid.frame.byName.get('colombo')!.value).toBe(at(2010))
  })
})

describe('flagged values and the colour scale', () => {
  // One rule: a value the data-quality register flags never sets the breaks or
  // the legend's ends, but is still drawn (in the top class) and counted as suspect.
  const regions = ['Colombo', 'Gampaha', 'Kandy', 'Galle', 'Jaffna', 'Kurunegala', 'Ratnapura', 'Badulla', 'Matara', 'Kegalle']
  const seriesData = Object.fromEntries(regions.map((r, i) => [r, { 2000: 50 + i, 2005: r === 'Colombo' ? 9000 : 60 + i, 2010: 70 + i * 2 }]))
  const rows = regions.map((r) => ({ name: r, district: r, value: seriesData[r][2005] }))
  const entry = { ...literacy, years: [2000, 2005, 2010], hasTime: true } as unknown as DatasetManifestEntry
  const flagged = (region: string, year: number) => region === 'Colombo' && year === 2005
  const quality = (region: string, year: number) => (flagged(region, year)
    ? { action: 'flag' as const, kind: 'spike' as const, evidence: '9,000 in 2005', text: 'Suspect value: upstream value looks wrong (9,000 in 2005)' }
    : null)

  it.each<[string, boolean, number, number]>([
    ['with the flag', true, 88, 1],
    ['without it the typo sets the maximum', false, 9000, 0],
  ])('%s', (_label, withFlag, max, suspectCount) => {
    const base = buildDisplayBase({
      entry, metric: 'Value', level: 'district', rawMeasure: literacy.measure, valueMode: 'auto', seriesData, data: null, year: 2005,
      ...(withFlag ? { flagged, quality } : {}),
    })
    const frame = buildDisplayFrame(base, rows, 2005, null, 25)
    expect(base.classification?.max).toBe(max)
    expect(frame.suspectCount).toBe(suspectCount)
    // Still on the map, in the top class.
    const colombo = frame.byName.get('colombo')!
    expect(colombo.value).toBe(9000)
    expect(classIndexFor(colombo.value, base.classification!)).toBe(base.classification!.k - 1)
    expect(frame.qualityAt('Colombo')?.action ?? null).toBe(withFlag ? 'flag' : null)
  })
})

describe('"Show as" labels fit their segments', () => {
  const total = { id: 'total' as const, label: WHOLE_REGION_LABEL }
  it.each<[string, Array<{ id: never; label: string }>, string | null, string[], boolean]>([
    ['rates per residents share the noun', [{ id: 'per-100k', label: 'Per 100,000 residents' }, { id: 'per-1000', label: 'Per 1,000 residents' }] as never, 'residents', ['Per 100,000', 'Per 1,000', WHOLE_REGION_LABEL], false],
    ['per resident becomes per person', [{ id: 'per-capita', label: 'Per resident' }] as never, 'residents', ['Per person', WHOLE_REGION_LABEL], false],
    ['per person keeps the residents noun', [{ id: 'per-capita', label: 'Per person' }, { id: 'per-1000', label: 'Per 1,000 residents' }] as never, 'residents', ['Per person', 'Per 1,000', WHOLE_REGION_LABEL], false],
    ['land and residents mixed keep full labels, stacked', [{ id: 'per-1000', label: 'Per 1,000 residents' }, { id: 'per-km2', label: 'Per km² of land' }] as never, null, ['Per 1,000 residents', 'Per km² of land', WHOLE_REGION_LABEL], true],
    ['a long numerator noun stacks the rows', [{ id: 'per-1000', label: 'Arrivals per 1,000 residents' }] as never, 'residents', ['Arrivals per 1,000', WHOLE_REGION_LABEL], true],
    ['rates per households share the noun', [{ id: 'per-100-households', label: 'Per 100 households' }, { id: 'per-1000-households', label: 'Per 1,000 households' }] as never, 'households', ['Per 100', 'Per 1,000', WHOLE_REGION_LABEL], false],
    ['residents and households mixed keep full labels, stacked', [{ id: 'per-100-households', label: 'Per 100 households' }, { id: 'per-1000', label: 'Per 1,000 residents' }] as never, null, ['Per 100 households', 'Per 1,000 residents', WHOLE_REGION_LABEL], true],
  ])('%s', (_label, rates, noun, labels, stacked) => {
    const choices = [...rates, total]
    const r = compactShowAsLabels(choices)
    expect([r.noun, choices.map((c) => r.labels[c.id]), r.stacked]).toEqual([noun, labels, stacked])
  })
})

describe('the measure on screen is named the same way everywhere', () => {
  // One rule: a dataset with several metrics names the metric in the title and the rail line, "per resident"
  // reads "per person", and the whole-region choice never says "Total" (a metric name in many datasets).
  const perCapita = { id: 'per-capita', label: 'per resident' } as never
  it.each<[string, string, unknown, string | null, string, string | null]>([
    ['one metric: the dataset name and its unit', 'Population by District', null, null, 'Population by District', 'persons'],
    ['several metrics: the metric is named', 'NCD Prevalence by District', null, 'Diabetes', 'NCD Prevalence by District: Diabetes', 'Diabetes · %'],
    ['a per-resident rate reads per person', 'Provincial GDP by Sector', perCapita, 'Total', 'Provincial GDP by Sector per person: Total', 'Total · per person'],
  ])('%s', (_label, name, option, metric, title, subtitle) => {
    const unit = option ? shownAsSuffix(option as never) : metric ? '%' : 'persons'
    expect(measureTitle(name, option as never, metric)).toBe(title)
    expect(shownSubtitle(metric, unit)).toBe(subtitle)
    expect(WHOLE_REGION_LABEL.toLowerCase()).not.toContain('total')
  })
})
