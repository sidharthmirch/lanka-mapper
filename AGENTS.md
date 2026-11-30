## Learned User Preferences

- For larger map and data changes, plan-first work may include explicit confirmations (for example prefetch behavior, tooltip number style, and whether the sidebar year tracks playback).
- Map time controls are expected together in one bottom floating card (year scrubber, play or pause, loop, speed), visually consistent with other map overlays.
- Map playback speed is preferred as step up and down controls rather than a dropdown.
- Random dataset selection is placed in the sidebar rather than only on the map or plot surface.
- Toolbar dataset search is separate from the sidebar dataset selector: search finds and applies a dataset for the current view; the sidebar dropdown shows the active dataset and lists only datasets compatible with that view.
- Province and district tags are capitalized in the search UI and in the sidebar where those labels appear.
- When the sidebar is collapsed, it stays a narrow right rail with expand, random dataset, and map layer toggles—reopening does not rely on a bottom-right FAB that would overlap Leaflet zoom.
- Sidebar width changes use a tweened layout transition rather than a spring so expand/collapse feels less bouncy.
- Opening a panel or switching a layer on must never move the map camera; on-demand panels (map layers, generation mix) start docked rather than floating.
- Change columns use a diverging scale: red for decreases, grey near zero, green for increases, keeping the +/− sign. Rank is written "#" (#1 = highest).
- New interactions are justified against the DSCI 320 rules (task, findability, worth the space); the record is `docs/design/interaction-tasks.md`.

## Learned Workspace Facts

- lanka-mapper is a Next.js TypeScript app that combines LDFLK datasets with a live nuuuwan-derived catalog; temporal datasets can preload series when `hasTime`, and map playback advances years via `applyMapYearFromSeries` using in-memory `seriesData` without refetching each tick.
- Leaflet zoom is positioned explicitly (for example bottom-right) so default top-left controls do not cover the Top Regions rankings panel.
- Dataset search can include manifest `searchHints` for nuuuwan sub-series; nuuuwan grouping normalizes empty or `()` categories for display and grouping.
- The Plots tab uses store-driven `plotYearRange`, `plotSeriesSelection`, and scale mode; catalog sync is available from the sidebar near last-sync text.
- Province choropleth uses `public/data/sri-lanka-provinces.geojson`, built from districts via `scripts/build-province-geojson.mjs` (`npm run build-provinces`). Province datasets stay one row per province (canonical name) in the store, series, playback frames and the region model; only the map fans them out onto district or city polygons, through `byDistrictOfProvince` (`src/lib/regionNames.ts`), when it is drilled below province level. `originalName` on provider rows is the source's spelling, for diagnostics only.
- On provincial datasets, province polygon tooltips show province-level values only; district names appear on centroid tooltips when centroids are enabled. Rankings, the table and the inspector read those province rows directly.
- Leaflet needs `invalidateSize()` when the shell resizes (sidebar open/close); combining a ResizeObserver on the map wrapper with staggered invalidates after toggle avoids blank untiled strips.
- Every number in every view goes through `formatValue(value, measure, context)` in `src/lib/formatDataValue.ts`; never call `toLocaleString`/`toFixed` in components. Precision comes from the dataset's `MeasureSpec` (`src/types/index.ts`), which the data layer resolves in `src/lib/measure.ts`; contexts are headline/inline/tooltip/axis/legend/table/delta. Non-additive measures never show a regional total.
- Selection, year, dataset and tab are one shared store model mirrored to the URL (`src/hooks/useUrlSync.ts`); map, plots, table and region profile all react to it.
- Region names are canonical (`src/lib/regions.ts`); totals/subtotal rows and placeholder zero runs are excluded and reported via `getParseDiagnostics()`.
- Data checks: `npm run validate` (offline, runs before every deploy) and `npm run validate:upstream` (daily in `data-refresh.yml`). Pipelines and the freshness file `public/data/pipeline-status.json` are documented in `scripts/pipeline/README.md`.
- Tests follow a small-suite policy: one table-driven test per rule, assert outcomes, every test must be able to fail; data-wide checks live in the validator, not unit tests.
- One catalog filter (`datasetFilters` in the store, `src/lib/datasetFilters.ts`) drives toolbar search, the inspector's picker, related datasets and the random pool. Topics come from dataset names first (`src/lib/datasetDomains.ts`; upstream categories only as a fallback). A dataset is overdue when its latest observation is older than its usual gap plus a year (`src/lib/datasetRecency.ts`); fetch time never counts as an update.
- Every view reports region clicks through `activateRegion` in `HomePage.tsx`: Shift+click pins (`src/lib/shiftActivation.ts`), a plain click selects. The inspector's Compare toggle widens it to `RegionCompare` (selection plus pins side by side).
- Map context layers (rivers, basins, plants, grid, generation mix) live in `MapLayersPanel`, docked under the legend. Only permanent overlays are in `FRAMING_OVERLAYS` (`SriLankaMap.tsx`), so on-demand panels never refit the island. Turning plants on also turns the grid on. Plant popups link to Global Energy Monitor wiki pages from `src/data/gem-wiki-links.json` (link only; the wiki text is GFDL/CC BY-NC-SA).
- nuuuwan's `all.json` reorders rows between runs (80 series appear as both annual and quarterly tables); the snapshot sorts rows (`scripts/pipeline/lib/nuuuwan.mjs`) so a reordering is not an update.
- Map pane order lives in `src/lib/mapPanes.ts`: choropleth canvas (400) < bed (420, the sea-coloured footprint under a lifted region) < lines (430) < labels (434) < plants (436, SVG) < symbols (437, SVG) < hovered-region lift (440, SVG) < markerPane. Panes above the choropleth ignore the pointer; plants and symbols draw in SVG so only their shapes take it (a full-size canvas there would swallow region hover). Hover never restyles or reorders the base polygons; the lift carries clipped line copies (`#region-lift-clip`), plants, the region's circle and redrawn names. Line layers are split into switchable parts (`REFERENCE_PARTS` in `src/lib/mapLayerPalette.ts`).
- Change is measured from `changeBase` in the store (null = previous observation; `base=` in the URL), applied in `buildRegionModel` and the indexed plot lens; `ChangeBaseSelect` is the one control.
- The table pools decimals across all years (`valueSeries`) and uses a fixed column layout so stepping years never shifts columns; the year plate on the map card and in the table opens a year list (`src/components/ui/YearControls.tsx`). Missing values render as `MISSING_VALUE` (en dash) from `formatDataValue.ts`.
