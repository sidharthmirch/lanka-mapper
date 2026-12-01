# DSCI 320 audit checklist for lanka-mapper

This checklist applies the D-rules in [`dsci320-principles.md`](./dsci320-principles.md), drawn from the owner's DSCI 320 lectures, to the actual views in this app. Each item can be answered yes or no. Rule ids are given in brackets.

Where the Axis Maps rules (`docs/cartography/axis-maps-digest.md`, R1–R10) already cover a check, the item cites both. Conflicts and extensions are listed in section 7.

**Status of this document.** No audit has been run yet. Notes marked **(code read)** describe what a quick read of the source showed on 2026-11-25. They are leads to verify in the running app, not findings.

## Views covered

| View | Main files |
|---|---|
| Map | `src/components/map/SriLankaMap.tsx`, `MapDataLayers.tsx`, `MapColorLegend.tsx`, `MapTimeToolbar.tsx`, `FloatingPanel.tsx`, `CebLivePanel.tsx` |
| Top Regions panel | `src/components/tabs/RankingsChart.tsx` |
| Plots tab | `src/components/tabs/TimeSeriesChart.tsx`, `PlotSeriesPicker.tsx` |
| Table tab | `src/components/tabs/DataTable.tsx` |
| Sources tab | `src/components/tabs/SourcesContent.tsx`, `NadaArchive.tsx` |
| Inspector | `src/components/inspector/DatasetSummary.tsx`, `SnapshotStats.tsx`, `RegionProfile.tsx` |
| Shell | `TabBar.tsx`, sidebar, URL sync (`src/hooks/useUrlSync.ts`) |

---

## 1. Whole app: cross-view checks

- [ ] **One colour, one meaning.** The accent or selection colour means "selected region" in every view: map outline, ranking row, plot line, table row, profile. It is never also used as a data colour. [D31, D57]
- [ ] **Accent colour is not a data colour.** The plot palette's first colour (`#e07d54` dark, `#b45830` light) is close to the selection and reference colour. Check that a series line can never be confused with the current-year reference line or the selection. [D31, D33]
  - **(code read)** `SERIES_COLORS_DARK[0]` equals `chrome.ref` in `TimeSeriesChart` (`#e07d54`), so the first-ranked series and the year marker share a colour.
- [ ] **Same field, same look.** The same dataset shows the same unit label, precision (`formatValue`), region order and region name in every view. [D57, D44]
  - Already enforced for numbers by AGENTS.md (`formatValue`, canonical regions).
- [ ] **Consistent selection semantics.** Click replaces the selection, pinning or comparing adds, and one action clears both. The behaviour is the same on map, rankings, plot chips and table rows. [D63]
- [ ] **Designed empty state.** With no region selected, every view looks deliberately neutral: nothing appears dimmed or "selected". [D62]
- [ ] **Bidirectional links.** Selecting in any of map, rankings, plot, table or profile selects in all of them. [D66]
  - **(code read)** Selection is shared through the store, which is good.
  - **(code read)** Hover is self-contained to the map: no shared hovered-region state exists. See Interaction ideas.
- [ ] **Few views at once.** On desktop the map tab shows map, legend, rankings, time card and inspector together. Count the data-carrying views and justify each. [D55, D56]
- [ ] **Text equivalent.** Each view can state its current message in text (what, where, when, unit, value range), e.g. in an `aria-label` or summary line. [D89]
- [ ] **Colour-vision safety.** Every palette (choropleth classes, symbols, series colours, no-data hatch, accent) passes deuteranope, protanope and tritanope simulation, in both themes. [D27, D28; R6.4]
- [ ] **Luminance contrast.** All text, thin lines and small marks have clear luminance contrast in light and dark themes, including mono axis ticks such as `#abb1a2` on `#161b18`. [D29]
- [ ] **Responsiveness.** Hover feedback is under 0.1 s. A year change or dataset switch updates linked views within about 1 s. A catalog sync or heavy load shows progress. [D69]
- [ ] **Active filters visible.** Year range, level and selected regions are visible as state and clearable in one action. [D74; R10.3]

## 2. Map (choropleth / proportional symbols)

### Encoding and colour

- [ ] **Normalized fill.** Polygon fill is a rate, share or intensive mean, never a raw count. Counts default to centroid symbols over a neutral base. [D75, D78; R1.1–R1.3]
- [ ] **Sequential and classed.** Sequential, segmented, luminance-ordered, darker = more. Diverging only where a midpoint is declared. No rainbow. Palette from a research source. [D24, D25, D26, D76; R6.1–R6.3]
- [ ] **Few classes.** The number of classes is small enough to tell apart on the map: 3–4 steps for small separated regions, a few more for large contiguous ones. [D4, D30; R3]
  - DSCI 320 gives only the discriminability argument, not a k per level. R3 sets k.
- [ ] **Saturation matched to area.** Large districts get muted fills, and small marks (centroids, the Colombo inset if any) get saturated ones. [D30]
- [ ] **Hue not carrying order.** The no-data hatch and true zero are distinguishable by more than hue. [D27, D82; R7.1]
- [ ] **Separable pair.** When choropleth and symbols are both on, the two variables use separable channels (fill colour + symbol size). Transparency is not used as a second encoding on the fill. [D9; R8.7]

### Area bias and the map's role

- [ ] **Map paired with a position view.** The map always sits beside a position-encoded view of the same values (Top Regions bars), so exact comparison doesn't rely on colour. [D3, D77]
- [ ] **"Where" is the question.** For datasets without a spatial question (national series, sub-series with one region), the app opens Plots or Table by default rather than an all-one-colour map. [D20]

### Symbols

- [ ] **Symbol area.** Area is proportional to value, and the maximum is pooled over all years. Overlap is acceptable but the largest are drawn first. [D6, D78; R8.1–R8.4]

### Legend and labelling

- [ ] **Header states the measure.** The map header or title states what, where, when, unit and denominator. Exploratory views carry an inspection question, e.g. "Which districts are above the national rate?", rather than a finding claim. [D46, D47; R9.6]
- [ ] **Legend next to the map.** It shows the unit, denominator, classes with counts, and a no-data swatch. Its year updates with the scrubber. [D50; R4]
- [ ] **Classing disclosed.** The classification and colour map are fixed per dataset and level, and stated (method caption for quantile and standard-deviation classes). Changing them counts as changing the story. [D80; R2.4, R4.6, R5]
- [ ] **Projection.** Web Mercator at Sri Lanka's latitude is acceptable for display. No area statistic is computed from it. [D79; R10.9]

### Interaction

- [ ] **Hover with a tap equivalent.** Hover shows details on demand (tooltip). The same details are reachable by tap or click on touch devices. [D73; R10.4]
- [ ] **Preservative highlight.** Hover and selection change the outline only, never the fill. The selected outline is drawn above neighbours. [D64; R9.5]
  - **(code read)** Hover sets `weight: 2.5` and the accent colour. Selection uses weight 3. Comparison is dashed. Check the z-order of the selected path.
- [ ] **Discoverable.** On first load there is a one-line cue ("Tap a district for details") or a cursor change. [D68; R10.6]
  - **(code read)** No such hint string was found in the map components.
- [ ] **Constrained navigation.** Reset-extent exists. Zoom-to-selected-region does not appear to: a candidate idea. [D71; R10.1]

### Playback (year scrubber, play, loop, speed)

- [ ] **Animation is not the only comparison.** There is also a side-by-side or small-multiple way to compare two or more years. Today the only cross-year comparison on the map is memory across frames. [D59, D38]
- [ ] **Year visible.** The current year is shown large during playback. [D72; R10.7]
- [ ] **Stable classes, snapped colour.** Classes stay stable across years, and colours snap rather than tween, so no out-of-palette colours appear. [D38, D72; R5.1, R5.5]
- [ ] **Changes made visible.** After each step, what changed is visible: for example, regions that changed class get a brief outline, or a "changed since previous year" count is shown. Without this, change blindness applies. [D38]
- [ ] **Window stated.** The playback range (first and last year) is shown on the scrubber. [D42]

### No data

- [ ] **No-data styling and wording.** No-data is hatched, counted in the legend, explained in the tooltip and excluded from classes. Regions missing in early years show no-data rather than a carried-back value. [D82, D83, D85; R7]

## 3. Top Regions (ranked bar panel)

- [ ] **Zero baseline.** Bars start at zero for non-negative data. For signed data the zero line is drawn. [D39, D5]
  - **(code read)** The floor is `min(0, scaleMin)`, which is good.
  - **(code read)** A 1.5% minimum bar width means a zero value still draws a sliver. Check that 0 is distinguishable from small values.
- [ ] **Ratio-only bars.** Bars are used only for ratio measures. For index or interval-like measures (index = 100 base, some temperatures if any), use dots or a bar from the base value, labelled. [D5]
- [ ] **Stable scale across years.** During playback the bar scale is fixed over all years (like R8.3 for symbols), so bar length means the same in every frame. [D57, D38]
  - **(code read)** `scaleMax` is the current year's top value, eased between frames. Bars therefore rescale every year, and a district's bar can shrink while its value rises.
- [ ] **Full ranking reachable.** Sorted by value, with rank numbers. The selected region is pinned when it falls outside the top 12. Always say "Top 12 of N", with the full list one click away. [D11, D15, D21]
- [ ] **Reference value.** The national value or mean is drawn as a reference line, so the many near-equal bars have a reference. [D35]
- [ ] **Exact values on demand.** Values appear as text beside bars. This is acceptable as precise lookup supplementing the length encoding, but check that the bars, not the text, carry the comparison. [D10]
- [ ] **Animation keeps identity.** Rank-order animation keeps row identity (rows move rather than relabel), so users can track a district. [D72]
- [ ] **Provincial datasets.** One row per province (AGENTS.md). No total row for non-additive measures. [D84; R9.7]
- [ ] **Title.** The title names the measure, unit, denominator and year. [D46]

## 4. Plots tab (time-series lines; bar fallback for single-year data)

### Axes and scales

- [ ] **True time spacing.** The x axis is linear in calendar years, with gaps where values are missing (`connectNulls={false}`) and markers on sparse series. [D17, D81]
  - **(code read)** Implemented.
- [ ] **Y-range disclosed.** For non-additive measures the y-axis is fitted, not zero-based. That is allowed only if the chart says so: e.g. the unit line reads "axis does not start at 0", or a zero-baseline toggle is offered. [D40, D42]
  - **(code read)** `niceTicks(lo, hi, 5, measure.additive && lo >= 0)` forces zero only for additive measures. No disclosure is shown.
  - The "scale mode" in the brief appears to have been removed (`plotYScaleMode never shipped` in `src/store/index.ts`). Verify.
- [ ] **No dual axes.** If two datasets or units are ever overlaid, index to a base year (base = 100) or use aligned panels. [D41]
- [ ] **Window stated.** The year range shown is stated ("n observations, 1981–2022"; implemented). The default range is the full series, not a chosen start year. [D42]

### Colour and lines

- [ ] **Line count limit.** At most 12 lines are drawn, with a "drawn of selected" note (implemented). [D58]
- [ ] **Distinct hues.** The palette has 10 colours. With 11–12 lines, colours repeat (`palette[i % palette.length]`). Cap lines at the number of distinct hues, or add dash or shape redundancy. [D4, D27]
- [ ] **Foreground the selection.** Selected and compared lines are foregrounded, and the rest dimmed with opacity, which preserves hue. Selected lines are drawn last (on top). [D64, D58]
  - **(code read)** Render order puts selected lines first. In SVG that means beneath. Verify.
- [ ] **Direct labels.** Line ends are labelled directly, at least for selected and compared lines. Today only the selected line gets an end label. The others rely on the chip legend. [D37, D50]

### Text

- [ ] **Title and subtitle.** The title is the dataset name (topic). Add a subtitle with measure, unit, denominator and coverage, and an inspection question for exploration. [D46, D47]
- [ ] **No-value explanation.** Tooltips explain years with no value (implemented). Missing series are noted. [D82, D83]

### Interaction

- [ ] **Click-to-year is discoverable.** Clicking the plot moves the year. The tooltip says so (good, explicit presence). [D68]
- [ ] **Year-range brush.** If a brush or range control for `plotYearRange` exists, it shows its active state and resets in one action. [D74]

### Single-year bar fallback

- [ ] **Bar fallback rules.** Horizontal bars, sorted, starting at zero, "Top 30 of N" stated, share of total only for additive measures. [D39, D11, D21, D84]

## 5. Table tab

- [ ] **Answers lookup questions.** The table is the place for "what is X's exact value" and "rank of X" (retrieve value), and the map and plots point to it. [D22]
- [ ] **Sortable, with default stated.** Sortable by rank, name, share and change. The default sort is stated. [D11]
- [ ] **Precision and unit.** One shared precision per column (`formatValue`, table context). Unit given once in the header. No redundant trailing zeros. [D51]
- [ ] **Explicit missing values.** Missing or placeholder rows show "No data" (with the reason when known), never 0 or a blank. [D82, D83]
- [ ] **Coverage line.** "N of 25 districts reported" is visible. [D85]
- [ ] **Change column caveats.** "Change since previous observation" names the previous year per row, because gaps vary. [D42, D84]
- [ ] **Context for a cross-tab.** If a region × year cross-tab view exists, it is offered as evidence for patterns that a single-year table hides. [D23]

## 6. Sources tab and inspector

### Sources

- [ ] **Provenance.** Producer, what each number counts, coverage years, last sync, and a citation or credit to the producing agency. [D87]
- [ ] **Recorded definitions.** Where the agency's definition differs from the label's plain meaning (registered vs resident, reported vs occurred), say so. [D87, D86]

### Snapshot stats

- [ ] **Coverage on aggregates.** Mean and median are shown with coverage ("18 of 25 districts reported"). Mean is labelled unweighted. No total for non-additive measures. [D84; AGENTS.md]
- [ ] **One figure per question.** Snapshot figures are numbers, which is right for single-value questions. Don't add a chart where a number answers. [D22]

### Region profile

- [ ] **Profile comparisons.** Rank "x of N reporting", comparison against the mean and the provincial mean, and change since the previous observation (with its year). [D35, D84]
- [ ] **Small groups flagged.** The provincial mean shows its group size (implemented: "n districts"). Flag when n is small (e.g. 2–3 districts). [D84]

### Dataset summary

- [ ] **Alternative measures.** If a rate and a count exist for the same thing, both are offered. When switching between them would reverse the message, say so. [D86]

---

## 7. Where DSCI 320 conflicts with or goes beyond the Axis Maps rules

| Topic | Axis Maps rule | DSCI 320 | Note |
|---|---|---|---|
| Classification method and k | R2, R3 give methods and k per level | Not covered; only "classes change the story" (D80) | No conflict. Axis Maps is more specific. |
| Choropleth role | R1, R9 | Colour is a weak magnitude channel; pair the map with a position view (D3, D77); use a map only when "where" matters (D20) | Beyond Axis Maps: D20 implies sometimes not opening on the map. |
| Area bias | Not explicit beyond normalization | Muted colours for large regions; offer a non-area view or cartogram (D30, D77) | Beyond. |
| Playback | R5, R10.7: stable classes, snap, visible year | Animation is poor for many-state comparison; provide small multiples or side-by-side; highlight what changed (D38, D59) | Beyond. Playback alone does not meet DSCI 320 for analysis tasks. |
| Ranking bar scale over time | Not covered (R8.3 pools only symbol size) | Consistency across frames (D57, D38) | Beyond: pool `scaleMax` like R8.3. |
| Highlight | R9.5: outline, not fill | Same, plus z-order on top and preservative channels (D64) | Agree. |
| Diverging palettes | R6.2: only with a declared midpoint | Same (D24); blue–white–orange preferred for colour-vision safety (D28) | Agree. |
| Colour-vision checks | R6.4: a ΔE threshold under deuteranopia | Also protanopia and tritanopia; never hue alone; luminance contrast for text (D27–D29) | Beyond: tritan simulation and non-map palettes (plot series). |
| Tooltip content | R9.1 specifies order and ≤ 4 lines | Tooltips count as a simple interaction; meaningful interactions must serve a task (D61) | Beyond: tooltips alone don't satisfy DSCI 320's interaction standard. |
| Titles | R9.6: descriptive what, where, when, unit | Finding titles for explanatory views; topic title plus inspection question for exploratory ones (D47) | Mild tension. For this exploratory app the DSCI 320 rule supports R9.6 plus an inspection question, not a finding title. |
| Proportional symbols | R8.1: area ∝ value, optional Flannery | Area is underestimated (Stevens); prefer position for precise comparison (D6) | Agree. DSCI 320 adds "don't rely on symbols for precise comparison". |
| Line y-axis | Not in Axis Maps | Fitted ranges allowed only if stated (D40) | Beyond. |
| Text equivalent | Not in Axis Maps | Text description that works without the chart (D89) | Beyond. |
| Keyboard | R10.1 | Not covered | Axis Maps only. |

---

## 8. Interaction ideas

Each idea lists the action, what responds, the motivating rule and lecture, rough effort (S/M/L) and risks. Ideas are ordered roughly by value for effort.

1. **Linked hover across map, rankings and plot.**
   - **User does:** hovers a district on the map, a ranking row, a plot line or a table row.
   - **Responds:** the same region gets an outline on the map, the row is emphasized in rankings, and the line is foregrounded in plots, all while hovering. Click still commits the selection.
   - **Motivation:** propagated spread and linked highlighting [D66, D65; L6B, L7A]. Nearest-mark hover [D67; L7B]. 0.1 s feedback [D69; L8A].
   - **Effort:** M. Needs a shared transient `hoveredRegion` in the store, and it must not be URL-synced.
   - **Risks:** re-render cost during playback; flicker when moving across many polygons (throttle); touch devices have no hover, so it degrades to click.

2. **Year small multiples ("compare years").**
   - **User does:** picks 2–4 years (or "every k-th year") from the time card.
   - **Responds:** the map area shows a small-multiple grid of the same map with shared classes and one legend. Clicking a panel sets the year.
   - **Motivation:** eyes beat memory, and small multiples beat animation for analysis [D59, D38; L6B, L8A, L11B]. Interactive small multiples [L6B].
   - **Effort:** L. Several Leaflet instances, or a lightweight SVG renderer for the multiples.
   - **Risks:** performance; tiny maps on phones (limit to 2 panels, or a stacked layout); legend consistency depends on R5 pooled breaks, which already exist.

3. **Change-since highlighting after a year step.**
   - **User does:** steps or scrubs the year, or playback advances.
   - **Responds:** regions that changed class since the previous shown year get a short-lived outline pulse, and the legend shows "k regions changed class".
   - **Motivation:** change blindness; highlight what changed [D38; L9A].
   - **Effort:** S–M.
   - **Risks:** noisy during fast playback (suppress at high speed); motion as a highlight is discouraged in a single view [D72], so use an outline, not motion.

4. **Brush a year range on the plot to drive the map.**
   - **User does:** drags across the plot's x-axis.
   - **Responds:** `plotYearRange` updates. The map can show change over the brushed range (end minus start, on a diverging scheme with 0 as midpoint), and the rankings re-rank by change.
   - **Motivation:** interval selection with propagated spread [L7A, L7B]. Reconfigure/encode intents [L8A]. Diverging only with a meaningful midpoint [D24].
   - **Effort:** M–L.
   - **Risks:** adds a "change" mode users must notice (label it in the header [D68]); change on non-additive or rate data must use percentage points; the brush must not hide the year-click behaviour.

5. **Zoom to selected region (constrained navigation).**
   - **User does:** double-clicks a district, or presses "Zoom to" in the region profile.
   - **Responds:** the map animates to the region's bounds. A breadcrumb shows "Sri Lanka › Western › Colombo", and reset returns to the whole country.
   - **Motivation:** constrained navigation is easier to follow [D71; L8A]. Animated transitions for tracking [D72].
   - **Effort:** S.
   - **Risks:** conflicts with Leaflet's default double-click zoom (disable it or use a button); must not change selection semantics.

6. **Teaching default view.**
   - **User does:** opens a dataset.
   - **Responds:** the view opens on the latest year with the national reference line in rankings and plots. A one-line inspection question ("Which districts sit above the national rate?") and a hint ("Tap a district for details") appear. The hint is dismissed after the first selection.
   - **Motivation:** stimulating default, invite the click [D70, D68; L11A]. Presence [L8A].
   - **Effort:** S.
   - **Risks:** inspection questions need curating per dataset (generic fallbacks are fine); copy clutter on phones.

7. **Legend class as a selector (highlight by class).**
   - **User does:** hovers or clicks a legend class.
   - **Responds:** regions in that class keep full opacity on the map and others fade. Ranking rows in that class are emphasized.
   - **Motivation:** indirect action through the legend; highlight that preserves colour (opacity) [D64; L7A]. Linked views [L6B].
   - **Effort:** S–M.
   - **Risks:** fading conflicts with the no-data hatch, so keep the hatch visible; must be clearable [D63]; on touch, click toggles.

8. **Region-profile sparkline with the national line.**
   - **User does:** selects a region.
   - **Responds:** the inspector profile shows a small line of the region's series against the national or mean series, with the current year marked. Clicking it opens Plots with that region pinned.
   - **Motivation:** details on demand [L7A]. Give the eye a reference [D35; L9A]. Overview linked to detail is faster [L8A].
   - **Effort:** S–M.
   - **Risks:** another view in an already busy shell [D56], so keep it tiny; a fitted y-range must be disclosed [D40].

9. **Map ↔ ranked dot plot toggle (re-encode).**
   - **User does:** toggles "Map / Ranked" in the map header.
   - **Responds:** the main area switches from choropleth to a full-height ranked dot plot (all 25 districts on a common scale, coloured by the same classes), with an animated transition that keeps region identity.
   - **Motivation:** encode intent [L8A]. Position beats colour for magnitude, and a map only when "where" matters [D3, D20, D77; L2B, L9B]. Animated transitions keep identity [D72].
   - **Effort:** M.
   - **Risks:** overlaps the Top Regions panel's job. Either merge them (the panel becomes the collapsed form) or keep only one visible [D55].

10. **Provincial grouping on hover (Gestalt enclosure).**
    - **User does:** hovers a province name in rankings, or toggles "group by province".
    - **Responds:** the map outlines the province boundary, and ranking rows of that province are grouped or bracketed.
    - **Motivation:** enclosure and proximity [D36; L9A]. Partitioning order decides which comparison is easy [L6B].
    - **Effort:** M.
    - **Risks:** rankings re-sorting under the pointer is disorienting, so group only on an explicit toggle.

11. **Measure switch with a "message changed" note.**
    - **User does:** switches between count and rate (or nominal and real money) for a dataset that has both.
    - **Responds:** the map changes encoding (symbols for count, choropleth for rate). A short note says when the top-ranked region changes between the measures ("Colombo leads by count; Mullaitivu by rate").
    - **Motivation:** the measure chooses the story [D86; L12A]. Normalization [D75; L9B].
    - **Effort:** M. Depends on the derived-rate pipeline (R1.3).
    - **Risks:** denominators must be same-year (R1.3); the note must not overclaim [D48].

12. **Pinned comparison set with juxtaposed values.**
    - **User does:** shift-clicks (or "compare") up to 3 regions.
    - **Responds:** the inspector shows the pinned regions side by side (value, rank, change). The map outlines them dashed (exists). Plots foreground them.
    - **Motivation:** multiple selection semantics [D63; L7A]. Eyes beat memory [L6B]. Separable highlight (dash) [D64].
    - **Effort:** S. Comparison regions already exist in the store and map.
    - **Risks:** shift-click is implicit, so it needs a visible "Compare" affordance [D68]; enforce a cap [D4].

13. **Brushed "find anomalies" mode on the plot.**
    - **User does:** clicks "Show unusual years".
    - **Responds:** points more than k MAD from each region's trend get a marker and an annotation. Clicking one jumps the map to that year with the region selected.
    - **Motivation:** anomalies need the pattern on screen [D15; L4A]. Annotations at the mark [D49; L11A].
    - **Effort:** M–L.
    - **Risks:** statistical choices are opinionated; it may surface parsing artefacts, which belong in `getParseDiagnostics()`, not on the chart; label it as exploratory.

---

## 9. Ten checks most likely to fail today

Ordered by likelihood, from the code read. Verify each in the running app.

1. **Top Regions bars rescale every year during playback.** `scaleMax` is the current year's maximum, not pooled. [D57, D38]
2. **No cross-year comparison except animation.** Playback is the only way to compare years on the map. No small multiples or side-by-side. [D59]
3. **Changes between years are not highlighted.** Change blindness applies during scrub and playback. [D38]
4. **Plots y-axis is fitted with no disclosure** for non-additive measures. [D40]
5. **Plot colours repeat** for 11–12 lines (10-colour palette, 12-line cap). The first series colour equals the current-year reference colour. [D4, D31]
6. **Hover is not linked across views.** Map hover doesn't highlight the ranking row or plot line, and the reverse. [D66, D65]
7. **No discoverability cue** ("Tap a district…") on first load. The comparison or pin interaction is implicit. [D68, D70]
8. **Titles are dataset names only.** No measure subtitle, inspection question or caption with n and coverage on the plot or map header. [D46, D47]
9. **Selected plot line may render beneath the others.** It is drawn first in SVG order. [D64]
10. **No text equivalent** summarising each view's current state for screen readers or non-chart readers. [D89]

Close behind:
- a zero value drawn as a 1.5% sliver in rankings [D39]
- bars used for index-type measures [D5]
- no tritan simulation of palettes [D28]
