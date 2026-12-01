# Comparison viewer (backend skeleton)

Compare up to four datasets at once: side-by-side maps, an overlay, or a
floating table. This phase ships only types, pure logic and a state slice;
nothing is wired into the main store, the URL or any component.

## Files

- `src/lib/comparison.ts`: types and pure functions (no fetching).
- `src/store/comparison.ts`: a small zustand store, separate from `src/store/index.ts`, not persisted.
- `src/lib/comparison.test.ts`: one table-driven test per rule.

## Data model

- **ComparisonSlot** `{ id, datasetId, metric?, year?, normalization? }` is what the user picked.
  `year` is a fixed year or `'linked'` (follow the shared `linkedYear`; unset means linked).
  `normalization` is an opaque id owned by `src/lib/normalize.ts` (for example per capita). This module never reads it.
- **ComparisonSeries** `{ slot, entry, measure, level, valuesByRegion, year }` is a slot after loading.
  The values are keyed by canonical region name and stored exactly as `measure` describes them (after any normalization).
  `year` is the year actually shown.
- **ComparisonTable** `{ regions, level, columns, rows[{ region, values, ranks }], totals }` holds the joined view.
  Every canonical region of the level gets a row. A missing value is `null`, and its rank is `null` too.
  Ranks are competition ranks (1 = highest, so a tie gives 1, 1, 3).
  A total is the sum only for an additive measure with every region present; otherwise it is `null`.
- Store state: `slots` (max `MAX_COMPARISON_SLOTS` = 4), `layout`, `linkedYear` and `syncViewport`.
  Actions: `addSlot` (returns `null` at the cap), `removeSlot`, `updateSlot`, `reorderSlots`, `setLayout`, `setLinkedYear`, `setSyncViewport` and `clear`.
- `LoadComparisonSeries(slot, { level, linkedYear, signal })` is the loader the UI injects.
  It fetches, normalizes, aggregates if needed and returns a `ComparisonSeries` or `null`. The store never fetches.

## Pipeline the UI will run

1. `checkCompatibility(entries, { metrics })` returns `ok`, `commonLevel`, `commonYears` and `issues`.
   - National or `hasGeo: false` entries cause an error (`not-geographic`).
   - District mixed with province resolves to province when every district entry is additive (`level-aggregated`, a warning).
     Otherwise it is an error (`level-mismatch`).
   - When no year is shared, each slot snaps to its nearest year (`no-common-years`, a warning that the UI must disclose).
2. For each slot, `resolveYear(slot.year, linkedYear, entry.years)` picks the nearest available year (a tie goes to the earlier year; no target gives the latest year).
3. Load the series via the injected loader. Use `aggregateToProvince(values, measure)` when `commonLevel` is province.
   It sums only additive measures. A province missing any district is `null` and listed in `incomplete`.
4. `buildComparisonTable(series)` joins the series. It throws if the levels still differ.
5. Optionally, `pairwiseAssociation(a, b)` returns `{ n, pearson, spearman }`, or `null` when fewer than 5 regions pair up.
   It is descriptive only: an ecological comparison across 9 or 25 regions, with no significance test.

## What each layout needs from this backend

| Layout | Needs |
| --- | --- |
| side-by-side | One `ComparisonSeries` per slot. Each map keeps its own colour scale from its own `measure`. `syncViewport` drives shared pan and zoom. Slot years come from `resolveYear`. |
| overlay | Exactly two series at `commonLevel`: one choropleth and one symbol layer (additive totals suit symbols, see `src/lib/mappability.ts`). Same region keys, so the table rows double as the join. |
| floating-table | `buildComparisonTable` output: rows, ranks and honest totals. Every number is formatted with `formatValue(value, column.measure, 'table')`. |

## Open questions for the UI phase

- Should `linkedYear` follow the main store's `selectedYear`, or be independent? URL mirroring needs a schema (for example `?cmp=id:metric:year,...`).
- When levels resolve to province, should the overlay also show the district map at its native level?
- Colour scales: one per slot, or shared when two slots have the same `measureSignature`?
- Rank direction: some measures are "lower is better" (poverty, unemployment). Should the direction be per slot or per measure?
- Where should association be shown, and with what caveat copy? Should it be hidden for `n < 9`?
- Loader caching: reuse `fetchDatasetSeries` results already in the main store for the active dataset?
- Persistence: should a comparison survive a reload (via localStorage or the URL)?
- Mobile: side-by-side becomes stacked maps or a swipe carousel?
