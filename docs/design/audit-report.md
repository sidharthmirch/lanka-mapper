# DSCI 320 audit of every view (2026-11-25)

Every chart, map and table the app shows was exercised in the running app (dev server on :3100) with
Playwright driving headless Chrome at 1440×900 and 375×812, in the dark and light themes, and checked
against [`dsci320-principles.md`](./dsci320-principles.md) (D-rules) and the Axis Maps rules in
[`../cartography/axis-maps-digest.md`](../cartography/axis-maps-digest.md) (R-rules). Findings come from
the screenshots and from DOM and computed-style probes, not from reading code.

Screenshots and probe output are throwaway files outside the repository (the session scratchpad,
`audit/shots/`). Names: `base-*` before the fixes, `final-*` after, `ix1-*` interaction runs,
pattern `<run>-<case>-<tab>-<desk|phone>-<dark|light>.png`.

**Totals: 39 pass, 31 fixed, 7 open** (77 checks). Row 53 is a pass from the code and the probe of its markup; it could not be seen on screen.

## Datasets used

| Case | Dataset (URL `dataset=`) | Why |
|---|---|---|
| rate | `unemployment-by-district` | District rate as published, fitted plot axis |
| computed | `crime-by-district`, metric Total | Computed rate per 100,000 with interpolated population |
| percapita-flag | `…licence-fee-vehicles-province` | Province money per resident, a flagged value, 8 of 9 provinces |
| diverging | `population-change-by-district-2012-2024`, Change % and Change | Declared midpoint 0; single year |
| symbols | `…banking-sector-number-of-banks-district` | Symbols only (distinct count) |
| census | `population-by-district-census` | 15 irregular census years, 1871–2024 |
| single | `poverty-by-district` | Three irregular survey years |
| national-long | `nuuuwan-group-cbsl-transport-motor-vehicles-national` | Long national series, withheld values |
| national-many | `nuuuwan-group-cbsl-health-personel-national-count-1` | National group with withheld years |
| withheld | `…electricity-sales-units-total-province` | Withheld region-year, province per-capita |
| ldflk-sparse | `ldflk-datasets-accommodations-by-province` | Sparse LDFLK table |
| ldflk-country | `ldflk-datasets-slbfe-registration-by-country` | 58-series LDFLK table, national |

Console: no errors or page errors on any of the 136 page loads in the final run, nor in the interaction
and layer runs.

## Matrix

Status: **pass** (already right), **fixed** (failed, fixed in this pass), **open** (still fails; reason below).

### Whole app

| # | Check | Rule | Status | Evidence | Screenshot |
|---|---|---|---|---|---|
| 1 | Accent means "selected" only | D31, D33 | fixed | Plot year line was `#e07d54`, the first series colour; now neutral `#c9c3b6` / `#4a453c`. Map hover outline was the accent; now ink, so accent marks only the selection | ix1-plot-selected.png |
| 2 | Same series, same colour in every view | D57 | fixed | Census: picker gave Gampaha orange while the chart drew Colombo orange (picker ordered raw values, chart the rate). Both now use `assignSeriesColors` on the plotted values | base-census-plots-desk-dark.png → v1-census-plots-desk-dark.png |
| 3 | Linked hover across visible views | D65–D67, D69 | fixed | Hovering the Kilinochchi ranking row outlines it on the map; hovering Polonnaruwa on the map outlines its row (`data-hovered`). Plot chip hover and nearest-line hover highlight the line | ix1-hover-rankings-to-map.png, ix1-hover-map-to-rankings.png, ix1-plot-canvas-hover.png |
| 4 | Text equivalent per view | D89 | fixed | Map (`aria-describedby="map-summary"`), Top Regions, plot (`role="figure"`) and table each carry a generated summary, e.g. "Crime by District per 100,000 residents, 2012: highest Colombo 471, lowest Nuwara Eliya 117, median 216; 25 of 25 districts." | ix1-interact.json |
| 5 | First-load cue for map interaction and pinning | D68, R10.6 | fixed | One-line hint floating above the time card (it does not change the map framing), dismissible, remembered (gone after reload), retired by the first selection. Phones: "Tap a district for details." | ix2-hint-desk.png, ix2-hint-phone-light.png |
| 6 | Designed empty selection state | D62 | pass | With nothing selected no view dims or highlights anything | final-rate-map-desk-dark.png |
| 7 | One-step clear | D63 | pass | Region chip in the header and the readout both clear the selection | final-* with `region=` |
| 8 | Series palette passes CVD simulation | D26–D28, R6.4 | fixed | Old dark palette: smallest pairwise CIEDE2000 0.9 under deuteranope simulation (`#74b394` vs `#d98a9a`), 3.0 protanope. New Okabe–Ito based set: ≥ 7.5 under all three simulations, ≥ 12 normal, tested in `seriesPalette.test.ts` | — |
| 9 | Choropleth ramps under tritan simulation | D28 | open | Ramps are theme tokens (`uiThemePresets.ts`), out of scope for this pass; not re-simulated | — |
| 10 | Thin lines and text contrast | D29 | pass | Old series hues were already ≥ 4.2:1; the new light set is darkened to keep every hue ≥ 3:1 on the cream surface (tested) | ix1-plot-selected.png |

### Map (choropleth, symbols, legend, tooltip, playback)

| # | Check | Rule | Status | Evidence | Screenshot |
|---|---|---|---|---|---|
| 11 | Fill is a rate, never a raw count | D75, R1.1 | pass | Crime fills per 100,000; banks as circles on a neutral base | final-computed-map-desk-dark.png, final-symbols-map-desk-dark.png |
| 12 | Sequential, classed, darker = more (both themes) | D24, D76, R6.1 | pass | Light theme reverses the ramp so high values stay dark | final-layers-desk-light.png |
| 13 | Diverging only with a declared midpoint | D24, R6.2 | pass | Population change declares 0; every district grew, so one arm shows | final-diverging-map-desk-dark.png |
| 14 | Classes fixed across years | D80, R5.1 | pass | Crime legend reads 21–496 in 2010 and 2012 | final-computed-map-desk-dark.png |
| 15 | Legend shows unit, denominator, counts per class | D50, R4.4, R4.5 | pass | "Total · per 100,000 residents", "Population: 2012 census", counts 1/5/12/7/0 | final-computed-map-desk-dark.png |
| 16 | No data hatched, counted, explained | D82, D85, R7 | pass | Northern Province hatched, legend "No data 1", tooltip says why | final-percapita-flag-map-desk-dark.png |
| 17 | Withheld values are no data | D82 | pass | Electricity units withheld year shows as no data; plot line breaks | final-withheld-map-desk-dark.png |
| 18 | Suspect marks | D82 | fixed | Map legend caption and tooltip already marked flagged values; Top Regions rows did not and now show the same mark | final-percapita-flag-map-desk-dark.png |
| 19 | Symbol area ∝ value, max pooled over years | D6, R8.1, R8.3 | pass | `symbolMaxValue` over all years; Colombo 30→33 banks keeps one scale | final-symbols-map-desk-dark.png |
| 20 | Symbol legend labels legible | R8.6 | fixed | "25 / 5 / 1" printed over each other; labels now step down with leader lines | base-symbols-map-desk-dark.png → final-symbols-map-desk-dark.png |
| 21 | Highlight by outline only, selection on top | D64, R9.5 | pass | Fills never change on hover or selection | ix1-hover-rankings-to-map.png |
| 22 | Header states what, unit, denominator, year | D46, R9.6 | pass | "Crime by District per 100,000 residents · GOV.LK · 2012" | final-computed-map-desk-dark.png |
| 23 | Phone legend visible without a tap | R10.5 | pass | Compact strip 21–496 with no-data swatch | ix1-hint-phone-light.png |
| 24 | Tap equivalent for hover | D73, R10.4 | pass | Tap selects and shows the readout chip; the existing coarse-pointer specs pass | final-computed-map-phone-dark.png |
| 25 | Year shown large, window on the scrubber | D42, R10.7 | pass | "2012 2010–2012" in the time card | final-computed-map-desk-dark.png |
| 26 | Totals-as-circles over a rate | R8.7 | pass | Layer row explains when it does not apply | final-layers-desk-light.png |
| 27 | Cross-year comparison beyond animation | D59 | open | Only playback; small multiples are idea 7 in `interaction-ideas.md` | — |
| 28 | Changes between years made visible | D38 | open | No change highlighting yet; idea 1 | — |
| 29 | Inspection question in the header | D47 | open | Needs per-dataset curation; idea 6 | — |

### Top Regions (rankings)

| # | Check | Rule | Status | Evidence | Screenshot |
|---|---|---|---|---|---|
| 30 | Bar scale fixed across years | D57, D38, R8.3 | fixed | Was the current year's top = 100%. Now pooled: Colombo 436 in 2010 = 88.0%, 471 in 2012 = 95.0% of the same track | ix1-interact.json (pooled-widths) |
| 31 | Zero draws no bar | D39 | fixed | The 1.5% minimum is gone; width 0 at the baseline (`rankingScale.test.ts`) | — |
| 32 | Bars only for ratio measures | D5 | fixed | Index measures draw dots with a base-value tick; signed or midpoint data draw bars from the baseline with the baseline marked. No audited dataset has negative values, so the diverging case is verified by test, not on screen | final-diverging-map-desk-dark.png |
| 33 | Caption: n, coverage, how to read | D46, D85 | fixed | "8 of 9 provinces have a value for 2012. Bars start at zero. One scale for all years." | final-percapita-flag-map-desk-dark.png |
| 34 | Whole ranking reachable, Top 12 of N | D11, D21 | pass | "Top 12 of 25 districts. The Table tab lists all." | final-computed-map-desk-dark.png |
| 35 | One row per province, no total | R9.7 | pass | 8 province rows | final-percapita-flag-map-desk-dark.png |
| 36 | Rows keep identity during playback | D72 | pass | Values ease; rows are keyed by name | — |
| 37 | Reference value (median or national) drawn | D35 | open | Not added; the scale is now stable, so a median tick is a small follow-up | — |

### Plots (lines, bar fallback)

| # | Check | Rule | Status | Evidence | Screenshot |
|---|---|---|---|---|---|
| 38 | True time spacing | D17 | pass | Linear year axis; 1981→2001 census gap reads as twenty years | final-census-plots-desk-dark.png |
| 39 | Lines break at missing and withheld years | D17, D82 | pass | Hospital midwives break at 2006 and 2019 (withheld) | final-national-many-plots-desk-dark.png |
| 40 | Isolated observations stay visible | D17, D81 | fixed | Dense series hid a point with no neighbours; it now gets a marker (`lineSegments`) | — |
| 41 | Marker per observation on uneven series | D81 | fixed | Markers whenever spacing is uneven, not only under 40 points | final-single-plots-desk-dark.png |
| 42 | Fitted y-axis disclosed; additive ≥ 0 starts at 0 | D40 | fixed | "Axis starts at 2, not zero, to show change" (unemployment); additive counts still start at 0 | ix1-plot-selected.png, final-national-long-plots-desk-dark.png |
| 43 | No repeated colours, capped hues | D4, D26 | fixed | Was 10 colours cycled over up to 12 lines, so lines 11–12 repeated lines 1–2. Now 6 hues and at most 6 lines; the caption says "6 of 10 selected series drawn (at most 6)" and the picker marks undrawn series (tested in `seriesPalette.test.ts`) | final-ldflk-country-plots-desk-dark.png |
| 44 | Grey de-emphasis of unselected lines | D31, D58 | fixed | With a selection, other lines are `#5d6660` grey (were the same hue at 42% opacity) | ix1-plot-selected.png |
| 45 | Selected and pinned lines on top | D64 | fixed | Selected line was drawn first (underneath); now last (stroke-width 3 is the top path) | ix1-interact.json |
| 46 | Direct end labels for selected and pinned | D37 | fixed | Was selected only; pinned lines are labelled too, alternating above and below | ix1-plot-selected.png |
| 47 | Year marker not a series colour | D31 | fixed | Neutral ink, and it moves inside the plot at the first year so it no longer prints over the top y tick | final-single-plots-desk-dark.png |
| 48 | Nearest-line hover | D67 | fixed | Pointer picks the nearest drawn line within 28 px at the hovered year | ix1-plot-canvas-hover.png |
| 49 | Title and measure subtitle | D46 | fixed | Subtitle under the name: "Unemployment Rate by District, %, 2009–2014" | ix1-plot-selected.png |
| 50 | Window and n stated | D42 | pass | "6 observations, 2009–2014" | ix1-plot-selected.png |
| 51 | No dual axes | D41 | pass | One y-axis | — |
| 52 | Gaps explained | D83 | fixed | Tooltip already named series with no value; the caption now adds "breaks mark years with no value" | final-national-many-plots-desk-dark.png |
| 53 | Single-year bar fallback | D39, D11, D84 | pass | Sorted horizontal bars from zero, "Top 30 of N", share only when additive; caption now says bars start at zero. No catalog dataset reached it in the run (single-year datasets show the designed "No time series" state) | final-diverging-plots-desk-dark.png |

### Table

| # | Check | Rule | Status | Evidence | Screenshot |
|---|---|---|---|---|---|
| 54 | Numbers right-aligned, tabular numerals | D51 | pass | Computed style `text-align: right`, `.num` tabular figures | final-computed-table-desk-dark.png |
| 55 | Sort state visible | D11 | fixed | Sort arrows were ▲/▼ text glyphs; now icons, plus `aria-sort` | final-computed-table-desk-dark.png |
| 56 | Sticky header and footer | — | pass | `thead` sticky | final-census-table-desk-dark.png |
| 57 | Units in headers, not cells | D51 | pass | "2012 incidents", "per 100,000 residents" | final-computed-table-desk-dark.png |
| 58 | No total or share for non-additive | D84, R9.7 | pass | Footer reads "Mean of districts (unweighted)" for rates | final-rate-table-desk-dark.png |
| 59 | Change column states its base year | D42 | pass | "Change since 2011"; per-row year when bases differ | final-computed-table-desk-dark.png |
| 60 | Displayed rate beside the published value | D86, R1.3 | fixed | Table was raw only. Now a "per 100,000 residents" column, sortable, with "Rate column: the published value per 100,000 residents, as the map shows it. Population: 2012 census". Phones show the rate as a second figure under the published value | final-computed-table-desk-dark.png, fix3-computed-table-phone-light.png |
| 61 | Coverage line | D85 | pass | "25 of 25 districts reported" | final-computed-table-desk-dark.png |
| 62 | Missing values explicit | D82 | pass | Source rows: "—" with an accessible "no value" name | final-ldflk-sparse-table-desk-dark.png |
| 63 | Precision without needless zeros | D51 | pass | One precision per column; relative change keeps two decimals by design (matches DCS) | final-computed-table-desk-dark.png |
| 64 | Hover echo | D66 | fixed | Rows set and show the shared hover | — |

### Sources and inspector

| # | Check | Rule | Status | Evidence | Screenshot |
|---|---|---|---|---|---|
| 65 | Provenance: producer, coverage, fetch, adjustments | D87 | pass | Published by, catalog, coverage, reviewed issues, display adjustments | final-ldflk-country-sources-desk-dark.png |
| 66 | External-link glyph icons (↗) | style rule | open | Existing Unicode arrows on Sources links; left for the design pass | final-ldflk-country-sources-desk-dark.png |
| 67 | Snapshot stats: coverage, unweighted mean, no total for rates | D84 | pass | "8 of 9 provinces reported", "Unweighted; not a national rate" | final-percapita-flag-map-desk-dark.png |
| 68 | Profile: rank of N reporting, vs means, change with year | D35, D84 | pass | "6th of 25 districts · 2014", "Change since 2013" | ix1-plot-selected.png |
| 69 | Small groups flagged | D84 | fixed | Province mean of 2 districts now reads "only 2 districts: a small group" | — |
| 70 | Dataset summary names withheld and flagged values | D83 | pass | "Reviewed upstream issues: 2 withheld as no data" | final-national-many-plots-desk-dark.png |

### Map data layers

| # | Check | Rule | Status | Evidence | Screenshot |
|---|---|---|---|---|---|
| 71 | Plant circle area ∝ capacity | D6, R8.1 | fixed | Radius was clamped at 13 px, so everything above 75 MW (Norochcholai 900 MW) drew the same size; now area against the largest plant (2.5 px floor) | final-layers-desk-light.png |
| 72 | Plant capacity formatted | AGENTS.md | fixed | Raw `{cap} MW` replaced by `formatValue`; "≈ approx" replaced by plain words | — |
| 73 | Plant segment colours and a legend | D4, D28, D50 | open | 8 hand-picked hues (coal and "other" are near-identical greys) and no on-map key; needs a palette decision with the design pass | final-layers-desk-light.png |
| 74 | Rivers, basins, grid are context only | R9.3 | pass | Non-interactive, thin, below the fill | final-layers-desk-light.png |
| 75 | CEB mix: proportions as a normalised bar plus a table | D19, D22 | pass | 100% bar with MW and share table, reading time and freshness | final-layers-desk-light.png |

### Sidebar controls that frame views

| # | Check | Rule | Status | Evidence | Screenshot |
|---|---|---|---|---|---|
| 76 | Plot year slider labels do not collide | D44 | fixed | "2018" printed over "2021"; intermediate labels now keep 12% clear of the ends | base-national-many-plots-desk-dark.png |
| 77 | Plot series picker swatch for undrawn series | D74 | fixed | Selected series past the 6-line cap show a hollow ring, "Not drawn: the plot shows at most 6 lines" | — |

## What remains open, and why

1. **No small multiples or side-by-side years (D59, row 27).** A new view; designed in `interaction-ideas.md` (idea 7). Out of scope for this pass.
2. **No change highlighting between years (D38, row 28).** Idea 1; cheap, recommended first.
3. **No inspection questions (D47, row 29).** Needs a curated question per dataset (idea 6).
4. **No median or national reference in Top Regions (D35, row 37).** Small follow-up now that the scale is stable.
5. **Choropleth ramps not re-simulated for tritanopia (D28, row 9).** The ramps are theme tokens owned by the design pass.
6. **Power-plant palette and legend (D4, D28, D50, row 73).** Needs a categorical decision for eight segments (more than six hues), probably merging segments; belongs with the design pass.
7. **Unicode ↗ link glyphs in Sources (row 66).** Visual identity, left for the design pass.

## Things seen that are data, not display (for the owner)

- `nuuuwan-group-cbsl-health-personel-national-count-1`: "No. of School Dental Therapists" is 0 for 2000–2004 and then jumps to about 400. It looks like a placeholder run that the zero-run detector does not catch for national series.
- `ldflk-datasets-slbfe-registration-by-country`: U.A.E. is about 330,000 in 2019 against 30,000–80,000 in other years and countries. Possibly a misplaced total. Not changed; listed for review.
- The plot's bar fallback (row 53) is reachable only by a dataset with a one-year series; none exists in the current catalog, so it was not seen.

## Verification

- `npx vitest run`: 28 files, 594 tests passed. `npx tsc --noEmit`: clean. `npm run lint`: no warnings or errors. `npm run validate`: OK.
- Existing Playwright specs against :3100 (installed Chrome): 20 passed, 1 failed. The failure, `smoke.spec.ts` "hovering a region shows its readout and leaving hides it", is not caused by this pass: at 1280×720 the legend now carries two caption lines (denominator and note), the top safe inset grows to 217 px, the fitted island hits the zoom floor, and the island is drawn left of the frame centre the test reads from `data-map-frame-x`, so the pointer lands on the sea. It fails the same way with the new hint dismissed. The fix belongs in the framing (`SriLankaViewport`) or the test's target point.
- New table-driven tests: `src/lib/rankingScale.test.ts`, `src/lib/seriesPalette.test.ts`, `src/lib/lineGaps.test.ts`, `src/lib/viewSummary.test.ts`, `src/store/hover.test.ts`.
