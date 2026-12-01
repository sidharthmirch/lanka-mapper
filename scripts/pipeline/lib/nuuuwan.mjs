/**
 * Puts nuuuwan/lanka_data_timeseries all.json in a stable order before it is snapshotted.
 *
 * Upstream emits rows in a different order from run to run, and 80 CBSL series appear twice (an annual
 * and a quarterly or monthly table under the same source/category/sub_category). Over 21 Oct-21 Nov 2026,
 * 6 of 15 all.json changes were reorderings with every value identical.
 *
 * Row order carries no meaning (the app merges a series' frequencies per year, annual values first:
 * finalizeGroup in src/services/dataService.ts), so rows are sorted by identity and frequency. A
 * reordering then writes identical bytes: no commit, no deploy, and `dataAsOf` moves only when a value or period changes.
 */

/** 'A' annual (YYYY keys), 'Q' quarter-end months only, 'M' anything finer. */
export function seriesFrequency(series) {
  const keys = Object.keys(series?.cleaned_data ?? {})
  if (keys.every((k) => /^\d{4}$/.test(k))) return 'A'
  if (keys.every((k) => /^\d{4}(-(03|06|09|12))?$/.test(k))) return 'Q'
  return 'M'
}

const FREQUENCY_ORDER = { A: 0, Q: 1, M: 2 }
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/** Rows sorted by (source, category, sub_category, scale, frequency); ties by content. Does not mutate. */
export function canonicalNuuuwanOrder(rows) {
  return rows
    .map((row) => ({ row, text: JSON.stringify(row) }))
    .sort((a, b) => compareText(a.row.source_id ?? '', b.row.source_id ?? '')
      || compareText(a.row.category ?? '', b.row.category ?? '')
      || compareText(a.row.sub_category ?? '', b.row.sub_category ?? '')
      || compareText(a.row.scale ?? '', b.row.scale ?? '')
      || FREQUENCY_ORDER[seriesFrequency(a.row)] - FREQUENCY_ORDER[seriesFrequency(b.row)]
      || compareText(a.text, b.text))
    .map(({ row }) => row)
}
