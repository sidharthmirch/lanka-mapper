# Interaction ideas, refined

This refines section 8 of [`dsci320-audit-checklist.md`](./dsci320-audit-checklist.md) after the
2026-11-25 audit ([`audit-report.md`](./audit-report.md)). Rule ids refer to
[`dsci320-principles.md`](./dsci320-principles.md) (D-rules) and
[`../cartography/axis-maps-digest.md`](../cartography/axis-maps-digest.md) (R-rules).

Each idea lists what the user does, what responds, the rule behind it, effort (S = under a day,
M = a few days, L = a week or more), and the existing code it builds on. None of these is built,
except linked hover (idea 0), which shipped with the audit and is the base several others reuse.

## What already exists to build on

| Piece | Where |
|---|---|
| Shared selection, year, dataset, tab, value mode (URL-synced) | `src/store/index.ts` (`selectedDistrict`, `selectedProvince`, `comparisonRegions`, `currentYear`, `plotYearRange`, `valueMode`), `src/hooks/useUrlSync.ts` |
| Transient hovered region (not persisted, not in the URL) | `src/store/hover.ts` (`hoverReducer`, `useHoveredRegion`, `useHoveredElsewhere`) |
| One displayed-value model per dataset + choice | `src/hooks/useDisplayedValues.ts`, `src/lib/displayedValues.ts` (`buildDisplayBase`, `buildDisplayFrame`) |
| Classes fixed over all years | `src/lib/classify.ts` (`classifySeries`), `displayed.classification` |
| Rankings scale pooled over all years | `src/lib/rankingScale.ts`, `rankingsScale` in `src/app/HomePage.tsx` |
| Per-year region model (rank, previous observation, province means) | `src/lib/regionModel.ts` |
| Series palette and assignment | `src/lib/seriesPalette.ts` |
| Text equivalents | `src/lib/viewSummary.ts` |

## 0. Linked hover (built)

- **User does:** points at a district on the map, a Top Regions row, a table row, a plot line (nearest line within 28 px) or a plot chip.
- **Responds:** the same region gets a neutral ink outline on the map (polygons and circles), an outlined row in Top Regions and the table, and a thicker, front-most line in the plot with the other lines at half opacity. Fills never change. Click still commits the selection.
- **Rules:** D64–D67, D69; R9.5.
- **Where:** `src/store/hover.ts`; consumers in `SriLankaMap.tsx`, `RankingsChart.tsx`, `DataTable.tsx`, `TimeSeriesChart.tsx`.
- **Follow-ups:** touch has no hover, so it degrades to tap-to-select (D73). During playback the map re-styles every frame; the echo effect re-runs on `polygonStyle`, which is cheap at 25 polygons but worth profiling at city level.

## Recommended order

1. Change-since highlighting after a year step (S–M)
2. Pinned comparison set with juxtaposed values (S)
3. Zoom to selected region (S)
4. Region-profile sparkline with a reference line (S–M)
5. Legend class as a selector (S–M)
6. Teaching default view: inspection questions (S, plus curation)
7. Year small multiples (L)
8. Brush a year range on the plot to drive a change map (M–L)
9. Map / ranked dot plot toggle (M)
10. Measure switch with a "message changed" note (M)
11. Provincial grouping (M)
12. Find unusual years (M–L)

The order puts the cheap fixes for the two biggest remaining DSCI 320 gaps first: change blindness during
playback (D38) and comparison by memory (D59). Small multiples (7) is the real fix for D59 but is the most
expensive; 1 and 2 reduce the gap while it waits.

## 1. Change-since highlighting after a year step

- **User does:** steps or scrubs the year, or playback lands on a data year.
- **Responds:** regions whose class changed since the previously shown year get a short outline (no motion, no fill change); the legend adds "4 districts changed class since 2011". Rankings rows that moved two or more places get a small up or down mark with the old rank in the tooltip.
- **Rules:** D38 (make changes visible), D72 (motion is not a highlight), R5.5 (classes snap).
- **Effort:** S–M.
- **Depends on:** `displayed.classification` and `classIndexFor` (`src/lib/classify.ts`) to compare a region's class at the previous and current year; `RegionRow.previous` (`src/lib/regionModel.ts`); the outline path already used by the hover echo in `SriLankaMap.tsx`; `MapColorLegend.tsx` for the count line. Suppress at playback speeds above 1x (`mapPlaybackSpeed` in `HomePage.tsx`).

## 2. Pinned comparison set with juxtaposed values

- **User does:** presses "Pin to compare" in the region profile (exists) for up to three regions.
- **Responds:** the inspector shows the pinned regions side by side (value, rank, change since the previous observation, with the year), the map keeps the dashed outline (exists), the plot draws them in the first hues with end labels (exists since the audit), and the table pins their rows to the top.
- **Rules:** D63 (selection semantics), D59 (eyes beat memory), D4 (cap at 3).
- **Effort:** S.
- **Depends on:** `comparisonRegions` / `toggleComparisonRegion` (cap is 6 in `src/store/index.ts`; lower it to 3), `RegionProfile.tsx`, `DataTable.tsx` sort.

## 3. Zoom to selected region

- **User does:** presses "Zoom to" in the region profile (a button, not double-click, which Leaflet uses).
- **Responds:** the map animates to the region's bounds; the reset-framing button returns to the island (exists).
- **Rules:** D71 (constrained navigation), D72.
- **Effort:** S.
- **Depends on:** the reset control and `SriLankaViewport` in `SriLankaMap.tsx`, `calculateMapSafeInsets` (`src/lib/mapViewport.ts`) so the region is framed clear of the rankings card and timeline.

## 4. Region-profile sparkline with a reference line

- **User does:** selects a region.
- **Responds:** the profile shows a small line of the region's series with the median of regions as a grey reference and the current year marked; clicking it opens Plots with that region selected.
- **Rules:** D35 (reference), D40 (state a fitted range), D22 (small, supplementary).
- **Effort:** S–M.
- **Depends on:** `displayed.series.values`, `lineSegments` (`src/lib/lineGaps.ts`) for gaps, `SERIES_REFERENCE` / `SERIES_MUTED` (`src/lib/seriesPalette.ts`), `RegionProfile.tsx`.

## 5. Legend class as a selector

- **User does:** hovers or clicks a class row in the map legend.
- **Responds:** regions outside the class fade to half opacity on the map (the no-data hatch stays), Top Regions outlines rows in the class, the legend row shows its active state, and a second click or Escape clears it.
- **Rules:** D64 (opacity preserves hue), D74 (active filter visible), D63 (one-step clear).
- **Effort:** S–M.
- **Depends on:** `classIndexFor`, `MapColorLegend.tsx` (rows are already a table with counts), a transient `highlightedClass` beside `src/store/hover.ts`.

## 6. Teaching default view

- **User does:** opens a dataset.
- **Responds:** a one-line inspection question under the map header, from the map decision ("Which districts sit above the median?"), with a generic fallback; the first-load hint (built) stays as is.
- **Rules:** D47 (topic title plus inspection question), D70.
- **Effort:** S for the slot; curation per dataset is the real cost.
- **Depends on:** an optional `question` field on `MapDecision` (`src/data/map-decisions.json`, `src/lib/normalize.ts`), shown by `CommandSurface.tsx` or the legend.

## 7. Year small multiples

- **User does:** chooses "Compare years" in the time card and picks 2–4 years (default: first, middle, last).
- **Responds:** the map area shows a grid of the same map with the pooled classes and one legend; clicking a panel sets the year.
- **Rules:** D59, D38, D43 (shared scale, said so).
- **Effort:** L.
- **Depends on:** `displayed.classification` (pooled, so one legend is honest), `displayed.series.values` for per-year rows, an SVG renderer of `public/data/sri-lanka-districts.geojson` (several Leaflet maps would be heavy), `MapTimeToolbar.tsx`. On phones, two stacked panels.

## 8. Brush a year range on the plot to drive a change map

- **User does:** drags across the plot's x axis.
- **Responds:** `plotYearRange` updates (the sidebar slider already drives it); the map can switch to "change over the range" on a diverging scheme with 0 as the midpoint, labelled in the header, and Top Regions ranks by change.
- **Rules:** D24 (diverging only with a midpoint), D42 (the window is a claim), D74.
- **Effort:** M–L.
- **Depends on:** `plotYearRange` / `setPlotYearRange` (store), `classifySeries` with `midpoint: 0`, `rankingScale(..., midpoint)` (already handles a diverging baseline). Rates change in percentage points; counts must not be shown as fill (R1.1).

## 9. Map / ranked dot plot toggle

- **User does:** toggles "Map / Ranked" in the map header.
- **Responds:** the canvas switches to a full-height ranked dot plot of all regions on the pooled scale, coloured by the same classes, keeping identity through an animated transition.
- **Rules:** D3, D20, D77, D72.
- **Effort:** M.
- **Depends on:** `RankingsChart.tsx` (its `dot` encoding and pooled `RankingScale` already exist), `mapClassColors` in `HomePage.tsx`. Hide the Top Regions card in this mode (D55).

## 10. Measure switch with a "message changed" note

- **User does:** switches "Show as" between a rate and the total (exists in the sidebar).
- **Responds:** a short note when the top-ranked region changes between the two ("Colombo leads by count; Mullaitivu by rate").
- **Rules:** D86.
- **Effort:** M.
- **Depends on:** `showAsChoices` / `valueModeForChoice` (`src/lib/displayedValues.ts`); the note needs both models, so build a second `buildDisplayBase` for the alternative choice.

## 11. Provincial grouping

- **User does:** toggles "Group by province" in Top Regions.
- **Responds:** rows group under province headers (ranked within), and hovering a header outlines the province on the map through the hover store.
- **Rules:** D36 (enclosure), D11.
- **Effort:** M.
- **Depends on:** `RegionRow.province`, `provinceMeans` (`src/lib/regionModel.ts`), `src/store/hover.ts` (province names already match the province echo in `SriLankaMap.tsx`).

## 12. Find unusual years

- **User does:** presses "Show unusual years" on the plot.
- **Responds:** points far from a region's own trend get a ring and a one-line note; clicking jumps the map to that year with the region selected.
- **Rules:** D15, D49.
- **Effort:** M–L.
- **Depends on:** the data-quality register already rings flagged points (`suspectPoints` in `TimeSeriesChart.tsx`, `src/lib/qualityRegister.ts`); keep statistical anomalies visually distinct from reviewed data-quality flags.
