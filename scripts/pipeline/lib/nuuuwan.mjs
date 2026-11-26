/**
 * Put nuuuwan/lanka_data_timeseries all.json in a stable order before it is
 * snapshotted.
 *
 * Upstream commits about twice an hour, but almost every commit only touches
 * update.log or rewrites last-updated timestamps in summary.json; all.json
 * itself changes a few times a week. Even then, part of that churn is not new
 * data: 80 CBSL series appear twice (an annual table and a quarterly or
 * monthly one under the same source/category/sub_category), and upstream
 * emits rows in a different order from run to run. Over 21 Oct–21 Nov 2026,
 * 6 of 15 all.json changes were reorderings with every value identical.
 *
 * Row order carries no meaning (the app merges a series' frequencies per year,
 * published annual values first: finalizeGroup in src/services/dataService.ts),
 * so the snapshot sorts rows by identity and frequency. A reordering then
 * writes identical bytes: no commit, no deploy, and the job's `dataAsOf` only
 * moves when a value or a period changes.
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
