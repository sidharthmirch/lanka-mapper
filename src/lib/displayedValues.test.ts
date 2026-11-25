import { describe, expect, it } from 'vitest'
import type { DatasetManifestEntry, MeasureSpec } from '@/types'
import { resolveMapDecision } from './normalize'
import {
  buildDisplayBase,
  buildDisplayFrame,
  denominatorCaption,
  legendFormatter,
  resolveDisplay,
  showAsChoices,
  valueModeForChoice,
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
  // One rule: the caption names the weakest basis on screen (nearest > interpolated > estimate > census).
  it.each<[string, DenominatorInfo[], string | null]>([
    ['census', [pop('census', 2012), pop('census', 2012)], 'Population: 2012 census'],
    ['estimate', [pop('estimate', 2015), pop('census', 2015)], 'Population: 2015 estimate'],
    ['interpolated', [pop('interpolated', 2018, [2012, 2024]), pop('census', 2018)], 'Population interpolated 2012–2024'],
    ['nearest', [pop('nearest', 2024), pop('interpolated', 2028, [2012, 2024])], 'Population: nearest figure (2024)'],
    ['none', [], null],
  ])('%s', (_label, infos, expected) => {
    expect(denominatorCaption(normalizationOption('per-1000'), infos)).toBe(expected)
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
    useAppStore.getState().applyMapInterpolatedFrame(2005, 2010, 0.5)
    const mid = snapshot()

    expect(early.base.option?.id).toBe('per-100k')
    expect(late.base.classification).toEqual(early.base.classification)
    expect(mid.base.classification).toEqual(early.base.classification)
    expect(late.frame.classCounts).not.toEqual(early.frame.classCounts)
    expect(useAppStore.getState().mapFrame).toEqual({ y0: 2005, y1: 2010, t: 0.5 })
    // The frame interpolates displayed rates, so every value sits between its two data years.
    const colombo = mid.frame.byName.get('colombo')!
    const at = (y: number) => late.base.series.values.Colombo[y]
    expect(colombo.value).toBeGreaterThan(Math.min(at(2005), at(2010)))
    expect(colombo.value).toBeLessThan(Math.max(at(2005), at(2010)))
  })
})
