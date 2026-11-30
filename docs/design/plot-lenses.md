# Plot lenses

The Plots tab draws one form today: lines over time (`src/components/tabs/TimeSeriesChart.tsx`), at most
five coloured series picked in the sidebar, with a sorted bar chart when only one year exists. This note
records which datasets are better served by another form, which forms were kept and rejected, the default
rule, and the plan for the UI. Rule ids refer to [`dsci320-principles.md`](./dsci320-principles.md).

Phase 1 (this note) adds only the decision layer, with no UI:

| File | What it is |
|---|---|
| `src/lib/plotLens.ts` | `profilePlotData`, `lensOptions`, `availableLenses`, `defaultLens(Decision)`, `resolvePlotLens`, `parsePlotLens`, and the pure transforms each lens needs |
| `src/lib/plotLens.test.ts` | One table-driven test per rule (61 cases) |
| `src/lib/plotDecisions.ts`, `src/data/plot-decisions.json` | Reviewed "parts of a whole" overrides (3 entries) |
| `scripts/report-plot-lenses.mjs` (`npm run report:lenses`) | The survey below, reproducible |

## 1. What the Plots tab holds

The store's `seriesData` (`src/store/index.ts`, `loadDataset`) is the input: series name → year → value,
loaded for every `hasTime` entry through `fetchDatasetSeries`, with region names canonicalised. For district
and province datasets the series are regions. For national datasets they are whatever upstream sub-series the
entry groups: categories (countries, vehicle classes, age bands), months, or a mix of unrelated indicators.
When the reader picks a rate in "Show as", HomePage passes the rate series and a rate `MeasureSpec` instead,
so the lens rules see a non-additive measure. Only one metric is in memory at a time.

`profilePlotData` takes exactly that (`seriesData`, `level`, the plot year window and an optional reviewed
decision) and returns measure-free shape facts. The lens rules then combine them with the `MeasureSpec`.

## 2. Survey

`npm run report:lenses -- --network` (LDFLK per-year tables are not in `public/`, so offline it reports 368
pairs; with the cached network fetch, 410). 381 catalog entries have `hasTime`; across their metrics there are
410 dataset × metric pairs with series, plus 2 LDFLK entries with no values.

| Fact | Distribution (410 pairs) |
|---|---|
| Level | national 313, district 50, province 47 |
| Series kind | categories 308, regions 97, months 5 |
| Measure | count 146 (139 additive), currency 102 (85), quantity 73 (63), percent 38, rate 36, index 15 |
| Time points | 2: 10 · 3–5: 74 · 6–10: 29 · 11–20: 94 · 21+: 203 |
| Series | 1: 95 · 2–5: 113 · 6–12: 92 · 13–25: 80 · 26+: 30 |
| Value span (log10 max/min) | under 1: 134 · 1–2: 97 · 2–3: 83 · 3 or more: 96 |
| Grid coverage | ≥ 0.95: 285 · 0.8–0.95: 45 · under 0.8: 80 |
| Has negative values | 42 |
| Parts of one whole | regions 96 (all 25 or 9 present), months 5, categories with a checking total 9, reviewed 3; no evidence 297 |
| Parts sum to 100 | 1 (a count dataset; see 2.2) |

### 2.1 What the numbers say

- **Regional datasets (97)** are the clean case: districts and provinces tile the island, so an additive count
  over all of them is a part-of-whole. 42 of them have six or fewer years (crime 2010–12, poverty 2012/16/19,
  unemployment, labour force, accommodations, provincial GDP). A five-line chart shows 5 of 25 districts, which
  hides the question the reader most likely has: where does each district sit among the rest?
- **National category datasets with many series and few years** (20 pairs, all LDFLK): tourist arrivals by
  country (207 series, 4 years), deportations by nationality (59), ministry expenditure (69), SLBFE by country
  (58). Lines of four of 207 countries over four years answer nothing; a sorted cross-section does.
- **Months as series** (5 pairs: local arrivals and departures, foreign exchange earnings, tourist arrivals and
  occupancy by month). Month × year is a season and a trend at once.
- **National nuuuwan groups are not compositions.** Most are bags of related but different indicators:
  "Doctors; Nurses", "Power consumption; Power generation", "Mid Year Population-Female; Sri Lanka; Male".
  The measure being additive does not make the series parts: stacking "Total Fish Production" with marine and
  inland double-counts. Only 9 national groups contain a series that equals the sum of the others in every year
  all are recorded (fish, credit cards ×2, government expenditure, external debt, rural bank deposits,
  population, road network, IIP; IIP has negative values and is excluded). `cbsl-transport-motor-vehicles-national`
  shows the risk of guessing: four vehicle classes plus "Vehicle registrations", a different quantity.
- **Wide magnitude spans** (96 pairs span three or more orders of magnitude; 171 multi-series pairs span two or
  more). On one linear axis the small series lie flat on zero. D41 asks for indexing or aligned panels.
- **Two time points** (10 pairs: road accidents 2011–12 ×4 metrics, occupancy by month, remittances by region,
  staff of missions and ministry, SLBFE private sources).

### 2.2 Data issues found on the way (not fixed here)

- `ldflk-datasets-tourist-arrivals-by-sex` and `-by-age` are labelled counts of persons but each year sums to
  100: they are percentages. The lens layer refuses to stack them ("they look like shares; check the unit").
  They belong in the data-quality register.
- `nuuuwan-group-cbsl-labour-force-and-employment-employment-national-percent-1` sums to 200 in 2022–2024: the
  same three sector shares appear under two naming schemes in those years.
- Six LDFLK entries have series named by numbers (`annual-tourism-receipts`, `workers-remittances`,
  `slbfe-registration-by-gender`, both `slbfe-registration-by-manpower-level*`, `legal-division-performance`):
  `fetchSeriesPoints` picked a value column as the label column.
- Multi-metric local datasets where metrics are parts of a "Total" metric (provincial GDP by sector, road
  accidents by severity, crime by type) are compositions across metrics, which the Plots tab cannot see because
  it loads one metric. See 5.

## 3. Lenses kept

| Lens (`PlotLensId`) | Offered when | Task (D12) | Rules | Pairs offered | Default for |
|---|---|---|---|---|---|
| `line` | ≥ 2 years | trend, correlate over time | D17, D40, D58, D81 | 410 | 339 |
| `ranked` (sorted bars; dots for index points) | ≥ 2 series | find extremum, sort, at one year | D5, D11, D15, D21, D39, D60 | 315 | 20 |
| `slope` | ≥ 2 years and ≥ 2 series | compare change between two chosen years | D17, D35, D37 | 315 | 9 |
| `strip` (dot per region per year, median tick) | regions only, ≥ 6 regions, ≤ 25 years | characterise distribution, locate one region in it | D3, D18, D84 | 97 | 38 |
| `small-multiples` (one panel per series) | ≥ 4 series, ≥ 3 years | compare shapes across many series | D43, D56, D59, D60 | 225 | 0 |
| `heatmap` (series × year grid) | ≥ 6 series, ≥ 5 years | overview, find anomalies, see coverage | D15, D83, D85 | 157 | 4 |
| `stacked` (stacked area or bars) | additive non-negative measure, verified parts, ≥ 2 complete years | how the total is made up | D19, D34, D4 | 100 | 0 |
| `share` (100 % stack) | same as `stacked`; never on values that already sum to 100 | proportions over time; totals hidden, said so | D19 | 100 | 0 |
| `indexed` (each series = 100 at a base year) | ≥ 2 series, ≥ 3 years, not percent, no negatives, a common positive year | compare growth when sizes differ | D41 | 243 | 0 |

Examples, by dataset id:

| Lens | Examples |
|---|---|
| `ranked` (default) | `ldflk-datasets-tourist-arrivals-by-country` (207 × 4y), `ldflk-datasets-ministry-capital-expenditure` (69 × 5y), `ldflk-datasets-slbfe-registration-by-country` (58 × 4y), `ldflk-datasets-tourist-arrivals-by-purpose` |
| `slope` (default) | `road-accidents-by-district` (all four metrics, 2011→2012), `ldflk-datasets-occupancy-rate-by-month`, `ldflk-datasets-private-remittances-region-wise`; offered for `population-by-district-census` (e.g. 2001→2012) |
| `strip` (default) | `crime-by-district` (25 × 3y, all 24 metrics), `poverty-by-district` (3 metrics), `unemployment-by-district`, `labour-force-participation-by-district`, `province-gdp-by-sector`, `ldflk-datasets-accommodations-by-district` |
| `heatmap` (default) | `ldflk-datasets-tourist-arrivals-by-month`, `ldflk-datasets-local-arrivals`, `ldflk-datasets-local-departures`, `ldflk-datasets-monthly-foreign-exchange-earnings` |
| `heatmap`, `small-multiples` | `population-by-district-census` (25 × 15 census years), the 25-district road-kilometre (14 years) and bank-branch (13 years) groups, the 9-province paddy, tea, vehicle and provincial-council revenue groups (17–23 years) |
| `stacked`, `share` | every all-district or all-province count (crime counts, census population, paddy production by province, vehicles by province), `nuuuwan-group-cbsl-agriculture-fish-production-national-count-1`, `nuuuwan-group-cbsl-transport-road-network-national`, the three reviewed entries (vehicle population, new registrations, employment by sector) |
| `indexed` | `nuuuwan-group-cbsl-agriculture-minor-export-crops-*` (10 crops over 25 years, spanning almost 3 orders of magnitude), `nuuuwan-group-dmtlk-total-vehicle-population-national` (16 classes, 6.4 orders), the WB and ADB indicator groups with mixed magnitudes |

Notes on the kept lenses:

- **strip, not box plots.** With 9 or 25 regions every point can be drawn, so n is visible and nothing is
  summarised away (D84). It is withheld for categories: countries of origin or ministries are not a population of
  comparable units, so their spread means nothing. With raw counts the spread mostly reflects population; the
  map's rate default (`displayed.option`) usually hands the Plots tab a rate, which is what the strip should show.
- **stacked and share are never the default** (D19: only when totals or proportions are the task; D34: stacked
  comparisons avoided for the primary task). The layout puts at most five picked parts at the bottom in the
  picker's order, so the first has an aligned baseline, and folds every other part into one grey "Other" band
  (D4), so the top of the stack is still the whole. Years with any part missing are skipped and returned, never
  stacked short (D82). A rate in "Show as" withholds both, with the reason shown.
- **indexed** answers D41 for series of the same unit but very different size, without a second axis.
  Percentages are excluded (an index of a percentage confuses % and percentage points). The base is the first
  year where every drawn series is positive; series that never share one are named as omitted.
- **heatmap** cells are equal-sized, so the area bias of a choropleth does not apply, but colour is a weaker
  channel than position (D3), so it is offered for overview and anomalies, and as the default only for months,
  where it carries two time scales at once. Phase 2 must class colours with `classifySeries` pooled over the
  window (as the map does) because 104 of the 157 grid-eligible pairs span two or more orders of magnitude.

## 4. Lenses rejected

| Form | Why not | Rules |
|---|---|---|
| Pie or donut | Angle for comparison where a bar would do; categorical datasets have 6–207 slices | D7, D4 |
| 3D anything | No depth to encode | D8 |
| Dual y-axis | Forbidden; `indexed` and `small-multiples` cover mixed magnitudes | D41 |
| Bump chart (rank over time) | Rank throws away magnitude: districts a few incidents apart swap places and draw large crossings, a claim the data does not make (D48, D35). 25 crossing lines exceed the hue budget (D4, D58). Per-year rank is already shown by Top Regions and `ranked`, and the grid sorted by value shows persistence. Could be reconsidered for the 42 province datasets with 9 series and long histories. | D4, D35, D48, D58 |
| Box plot | 9 or 25 points: boxes hide n and the points themselves; `strip` draws every point | D84, D18 |
| Histogram / density | 9–25 regions is too few for a stable bin width; the strip is the honest form at this n | D18 |
| Scatter of two metrics | Only 4 local datasets carry several metrics, and their pairs are mostly part-of-total (road accident severities vs Total, GDP sectors vs Total, crime types vs Total) or the same construct (three poverty measures), i.e. related by definition (L5B). Labour-force rate vs participants is the only real pair, and participants track population. The Plots tab also holds one metric only. Deferred. | D12, L5B |
| Seasonal plot (x = month, a line per year) | Suits the 5 month datasets, but the grid already shows season and trend; not worth a ninth form for 5 pairs | D55 |
| Log scale | Not a lens; the store's `plotYScaleMode` was removed earlier. `indexed` and independent panels cover the same need with a stated base (D43). | D40, D43 |
| Stacking percentages that sum to 100 | Only one percent dataset composes to 100, and it is broken (sums to 200 in three years). AGENTS.md: non-additive measures never stack. | D19 |

## 5. Default rule

`defaultLensDecision(profile, measure)` in order; the first match wins, and it returns a one-line reason:

1. One year in the window → `ranked`.
2. Exactly two years and three or more series → `slope`.
3. All series are months and the grid is available → `heatmap`.
4. More series than the line chart can colour (> 5) and six or fewer years → `strip` for regions, `ranked`
   for categories.
5. Otherwise → `line`.

Stacks, shares, indexing, panels and grids (except for months) are never the default: they answer narrower
questions (D19, D70). Result on the survey: line 339, strip 38, ranked 20, slope 9, heatmap 4. 133 of the 339
line defaults have more than five series and more than six years; for those the line stays the default because
the trend is the primary question for a long series (D3, position), and the grid and panels are one click away.

`resolvePlotLens(requested, profile, measure)` keeps a requested lens while the data offers it and otherwise
returns the default with `fellBack: true` and the withheld lens's reason, so a URL like `lens=stacked` opened
under a rate says why it shows lines.

## 6. Reviewed overrides

`src/data/plot-decisions.json`, keyed `datasetId::metric` like the map decisions, holds
`{ partsOfWhole, seriesCount, reason }`. It exists because the heuristic withholds stacks for three named
datasets whose sub-series are exclusive parts with no published total to check against:

- `nuuuwan-group-dmtlk-total-vehicle-population-national` (16 DMT classes; they sum to 8.3 million in 2022, the
  DMT fleet total),
- `nuuuwan-group-dmtlk-new-vehicle-registrations-national` (the same 16 classes),
- `nuuuwan-group-cbsl-labour-force-and-employment-employment-national-count-1000-persons` (Services, Industry,
  Agriculture; about 8.2 million employed).

A decision lapses when the series count changes upstream, so a stale review never unlocks a stack. It cannot
override the measure rules: a reviewed decision on a rate, on negative values or on values summing to 100 still
withholds the stack. A `defaultLens` field could be added the same way if a named dataset needs it; none does
yet. If the list grows, `npm run report:lenses` is the review queue (filter `whole` empty and `measure` additive).

## 7. Phase 2 UI plan

### 7.1 State and URL

- Store (`src/store/index.ts`): add `plotLens: PlotLensId | null` (null = automatic default) and
  `setPlotLens`. Reset to null in `loadDataset` when the dataset or metric changes (not on a window change, so a
  chosen lens survives brushing). Persist it in `partialize` and bump the persist `version` with a migration
  that defaults it to null.
- URL (`src/hooks/useUrlSync.ts`): add `lens?: PlotLensId` to `UrlAnalysisState`; `readUrlState` parses it with
  `parsePlotLens`; `buildUrlSearch` writes `lens=` only when `tab=plots` and `plotLens` is not null;
  `applyUrlState` calls `setPlotLens`. Extend `src/hooks/useUrlSync.test.ts` with one row per new case.
- HomePage (`src/app/HomePage.tsx`): `useMemo` the profile from the series it already passes to the chart
  (`displayed.option ? displayed.series.values : seriesData`), the level, `plotYearRange` and
  `plotDecisionFor(id, metric, n)`; then `resolvePlotLens(plotLens, profile, measure)`. Pass `lens`, `profile`,
  `options` and the fallback reason to the Plots surface.

### 7.2 The switch

- A segmented control in the Plots header row, left of the provenance line, listing only lenses that are
  available plus the current one; withheld lenses are not hidden silently: an overflow "More views" menu lists
  them disabled with their `reason` as the item's description (D68, D74). On phones the control is a select.
- The default carries a small "auto" mark and its reason as the subtitle's first clause ("25 regions over only
  3 years: every region is shown"). Choosing the default again sets `plotLens` back to null.
- When `fellBack`, a one-line note under the title: "Stacked isn't available here: rates do not add up."

### 7.3 Shared behaviour every lens keeps

- **Selection and pins**: `selectedRegion` and `comparisonRegions` are drawn in the series hues on top
  (D64); everything else is grey. `onSelectRegion` on click in every lens.
- **Linked hover** (`src/store/hover.ts`): every lens calls `hoverEnter(name, 'plot')` / `hoverLeave` with
  nearest-mark targeting (D67): nearest dot in a strip column, the row under the pointer in the grid and ranked
  bars, the nearest band in a stack, the panel under the pointer. Each echoes `useHoveredRegion()` with an
  outline or weight, never a fill change. No new hover source is needed.
- **Year**: `currentYear` stays the shared year. Ranked shows it; strip and grid mark its column; slope uses the
  window ends by default (`slopeEndpoints`) and lets the reader drag either end; clicking a column or panel
  point calls `onYearChange`.
- **Series picker** (`PlotSeriesPicker`): meaning per lens. Line and indexed: the ≤ 5 drawn series. Stacked
  and share: the ≤ 5 coloured bottom bands (the rest form "Other"). Panels, grid, strip, ranked, slope: all
  series are drawn; the picker's choices are highlighted, not filtered (D65). The sidebar caption says which.
- **Formatting**: every number through `formatValue(value, measure, context)`; shares through `formatShare`;
  indexed values with `INDEXED_MEASURE`. No `toFixed` in components.
- **Text equivalent** (D89): add `summarizeLens` cases to `src/lib/viewSummary.ts` (spread: median and range by
  year; slope: how many rose and fell; grid: coverage and the largest cell; stack: total and the largest part's
  share).
- **Omissions and gaps**: every transform returns `omitted` / `missing` / `skipped`; each lens prints them in
  its caption (D60, D82, D83).

### 7.4 What each lens component needs

| Lens | Component | Transform | Notes |
|---|---|---|---|
| line | `TimeSeriesChart` (existing) | none | Becomes the `line` lens; its single-year bar branch moves to `ranked`. |
| ranked | `PlotRanked` | `rankedAt`, `rankedMark` | Reuse `RankingsChart` row styling; bars from zero, dots for index; "n more" row (D60). |
| slope | `PlotSlope` | `slopeEndpoints`, `slopePairs` | Direct labels both ends for selected/pinned and the extremes only; others grey. |
| strip | `PlotStrip` | `stripColumns` | Jittered dots per year column, median tick, n under each column; selected region's dots connected by a line. |
| small-multiples | `PlotPanels` | `smallMultiplePanels` | Shared/independent toggle labelled on the grid (D43); default shared, suggest independent when `spanDecades` ≥ 2. |
| heatmap | `PlotGrid` | `seriesYearMatrix`, `classifySeries` | Sequential classed ramp from `mapPalette`; hatched no-data cells; row order toggle (value / name / calendar). |
| stacked, share | `PlotStack` | `stackLayout` | Stacked bars when years are irregular or ≤ 6 (no interpolation, D17), area otherwise; share mode states "totals hidden". |
| indexed | `PlotIndexed` | `indexToBase` | Line chart with a reference line at 100 and the base year in the subtitle. |

New components go under `src/components/tabs/lenses/`; TimeSeriesChart's header, provenance, dataset note and
empty state should be extracted into a shared `PlotFrame` so every lens has the same title, subtitle and caption
(D46).

### 7.5 Existing files phase 2 edits

- `src/store/index.ts` — `plotLens` state, setter, reset, persist and migration.
- `src/hooks/useUrlSync.ts` and `src/hooks/useUrlSync.test.ts` — the `lens` param.
- `src/app/HomePage.tsx` — profile, resolve, pass the lens; render the chosen lens component.
- `src/components/tabs/TimeSeriesChart.tsx` — becomes the line lens; header and empty state move to `PlotFrame`.
- `src/components/ui/Sidebar.tsx` — picker caption per lens; year-range slider unchanged.
- `src/components/tabs/PlotSeriesPicker.tsx` — "highlight" vs "draw" wording per lens.
- `src/lib/viewSummary.ts` (and its test) — text equivalents per lens.
- `src/store/hover.ts` — no change expected; listed because every lens consumes it.

## 8. Not done, for later

- Composition across metrics (provincial GDP by sector, road accidents by severity, crime by type): needs all
  metrics loaded at once; a `stacked` view over metrics would then reuse `stackLayout` unchanged.
- The data issues in 2.2, for the data-quality register.
- The lens profile uses the stored measure in the survey; the app will pass the displayed one, so the counts of
  `stacked`/`share` offered in practice are lower wherever the map defaults to a rate.

## 9. Phase 2 as built

All nine lenses render in the Plots tab. `TimeSeriesChart` stays the frame (title, subtitle, provenance,
dataset note, text equivalent) and the line lens; every other lens is a component under
`src/components/tabs/lenses/` that receives the same `LensViewProps` (series, window years, measure, profile,
picked series and their hues, selection, pins, hover, shared year, short labels).

Every chart draws with d3: d3 computes the scales, paths, stacks and the nearest year under the pointer, and
React renders the SVG, so the charts still render in the static export and take the theme's CSS variables.
The shared pieces are in `src/components/charts/` (`chartScales.ts` for the maths, `chartKit.tsx` for the
size hook and the value grid); `niceTicks`, `stackLayout`, `rankingScale` and `symbolRadius` use d3-array,
d3-shape and d3-scale. Numbers still go through `formatValue`, never d3-format.

| Lens | Component | Example |
|---|---|---|
| line | `TimeSeriesChart` | `/?dataset=population-by-district-census&tab=plots` |
| ranked | `PlotRanked` | `/?dataset=ldflk-datasets-tourist-arrivals-by-country&tab=plots` |
| slope | `PlotSlope` | `/?dataset=road-accidents-by-district&tab=plots` |
| strip ("Spread") | `PlotStrip` | `/?dataset=crime-by-district&tab=plots` |
| small-multiples ("Panels") | `PlotPanels` | `/?dataset=population-by-district-census&tab=plots&lens=small-multiples` |
| heatmap ("Grid") | `PlotGrid` | `/?dataset=ldflk-datasets-tourist-arrivals-by-month&tab=plots` |
| stacked, share | `PlotStack` | `/?dataset=nuuuwan-group-dmtlk-total-vehicle-population-national&tab=plots&lens=stacked` |
| indexed | `PlotIndexed` | `/?dataset=nuuuwan-group-cbsl-agriculture-minor-export-crops-national&tab=plots&lens=indexed` |

Differences from the plan in section 7:

- `plotLens` is in the store and the URL (`lens=`, Plots tab only, omitted for Auto) but is not persisted to
  local storage; a link or Back/Forward restores it. It resets when the dataset changes.
- The switch lists Auto (naming the lens it resolves to) and the available lenses; Stacked and Shares are shown
  struck through and disabled, with their reason as the accessible description, when withheld. The other
  withheld lenses are not listed.
- Strip columns are data years in order, not to time scale, and the caption says so.
- Stacks draw only years in which every part is recorded. For the DMT vehicle classes that leaves 2018–2022,
  because some classes start late; the caption names the years left out.
- Panels open on the shared scale (D43); the reader can switch to each panel's own scale.
- Direct labels use `shortSeriesLabels`, which drops the phrase every series shares ("Total Vehicle Population
  - "), and `dodgeLabels`, which keeps 14px between labels. On phones the stack's labels become a list under the
  chart and the slope's left end shows values only.
