import { describe, expect, it } from 'vitest'
import { fitRegionsToLevel } from './index'

describe('selection and pins follow the dataset level', () => {
  // One rule: province data moves districts up to their provinces (pins deduplicated, never the selection);
  // district data drops provinces; national data drops everything; whatever moved or was cleared is said once.
  it.each<[string, string | null, string[], 'district' | 'province' | 'national', string | null, string[], RegExp | null]>([
    ['district to province: pins move up', 'Puttalam', ['Kegalle'], 'province', 'North Western Province', ['Sabaragamuwa Province'], /Kegalle → Sabaragamuwa Province/],
    ['a pin in the selected province merges into it', 'Puttalam', ['Kurunegala', 'Kandy', 'Matale'], 'province', 'North Western Province', ['Central Province'], /by province/],
    ['province to district: provinces are dropped', 'Northern Province', ['Kegalle', 'Central Province'], 'district', null, ['Kegalle'], /Northern Province and Central Province are not in this dataset; selection cleared, the other pins kept/],
    ['a name that is no region is dropped; the pins left are kept', 'Kandy', ['Galle', 'Nowhere'], 'district', 'Kandy', ['Galle'], /Nowhere is not in this dataset; removed from the comparison/],
    ['every pin dropped: the comparison is cleared', 'Kandy', ['Central Province'], 'district', 'Kandy', [], /Central Province is not in this dataset; comparison cleared/],
    ['to national: everything is dropped', 'Puttalam', ['Kegalle'], 'national', null, [], /whole country; selection and comparison cleared/],
    ['same level: nothing changes, nothing is said', 'Puttalam', ['Kegalle'], 'district', 'Puttalam', ['Kegalle'], null],
  ])('%s', (_label, selected, pins, level, nextSelected, nextPins, notice) => {
    const province = selected?.endsWith('Province') ? selected : null
    const fit = fitRegionsToLevel({ selectedDistrict: province ? null : selected, selectedProvince: province }, pins, level)
    expect(fit.selectedProvince ?? fit.selectedDistrict).toBe(nextSelected)
    expect(fit.comparisonRegions).toEqual(nextPins)
    if (notice) expect(fit.notice).toMatch(notice)
    else expect(fit.notice).toBeNull()
  })
})
