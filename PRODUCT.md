# Product

<!-- impeccable:product-schema 1 -->

> First written on 2026-11-25 and refined on 2026-11-30, both times without an interview: the
> owner asked not to be consulted and will review later. Statements marked *(inferred)* come
> from the repository and session instructions. Statements marked *(owner, date)* are things
> the owner said directly. Correct anything freely.

## For review

Decisions made on the owner's behalf that are worth a second look:

1. **How much of the previous theme came back.** The neutrals did (warm paper by day, the
   old green-black at night). The accent, type and shapes did not. If the jump still feels
   too large, the next candidates are the corner radius (3px now, 7px before) and making dark
   the default again. See Brand Commitments.
2. **Terracotta.** It is no longer a shell colour. It remains the first plot series colour.
3. **Who the reader is.** Still inferred; see Users.
4. **Parity with artifacts.mirch.me.** The night board now shares that hub's ground colour
   again, but not its accent or type. Say if fuller parity matters.

## Platform

web

## Users

*(inferred)* People who want to see how Sri Lanka's districts and provinces compare on a
published statistic: students, journalists, researchers and curious residents, and the owner
himself as a data-science student. They arrive with a question ("where is unemployment
highest?", "how has this changed?"), usually on a laptop, sometimes on a phone. They are not
assumed to be statisticians.

## Product Purpose

Lanka Mapper aggregates open Sri Lankan datasets and shows them as an interactive map, time
series plots and tables. Success is a reader getting a statistically honest picture quickly:
which regions are high or low, how that has moved over time, and where the number came from.

## Positioning

One place that joins the Lanka Data Foundation (LDFLK) catalogue, nuuuwan's Lanka time-series
collection and a curated layer of district and provincial tables, and that refuses to draw a
misleading map: totals are shown as rates, class breaks hold across years, and suspect upstream
values are marked or withheld with the reason shown.

## Operating Context

- Static Next.js export deployed to GitHub Pages; data is snapshotted in `public/data` and
  refreshed by a daily GitHub Actions workflow.
- Four views of one shared state (dataset, metric, year, region, value mode, change base
  year), mirrored to the URL: Map, Plots, Table, Sources, plus an inspector sidebar.
- 25 districts, 9 provinces. 433 datasets in the catalogue as of 2026-11-30, 87 of them
  mappable; 198 have a reviewed map decision.

## Capabilities and Constraints

- Every number is formatted by `formatValue` from the dataset's `MeasureSpec`. The catalogue
  guarantees a measure on every entry.
- Each data source (LDFLK, nuuuwan, the curated local layer) is one provider behind
  `dataService`; a new source is a new provider, not a new branch in every fetcher.
- Province datasets are held as one row per province everywhere. District polygons take a
  province's value only when the reader shades a province dataset below province level.
- Map display per dataset comes from a reviewed decision (`src/data/map-decisions.json`);
  upstream data problems are recorded in `src/data/data-quality.json`. Upstream files are never
  edited.
- Every chart is drawn with d3 (scales, ticks, paths) and rendered by React.
- Cartography follows `docs/cartography/axis-maps-digest.md`; chart and table design follows
  `docs/design/dsci320-principles.md`.
- Owner preferences recorded in `AGENTS.md` are binding (time controls in one bottom card,
  step controls for playback speed, collapsed sidebar as a right rail, and so on).
- Dark and light themes both ship; light is the default.
- **Planned, not built:** a comparison viewer for up to four datasets at once (side-by-side
  maps, an overlay or a floating table). Its types, pure logic and store exist
  (`docs/comparison-viewer.md`) and nothing is wired to the UI yet. *(owner, 2026-11-30: "a
  good analysis tool", to be built on eventually.)*

## Brand Commitments

- Name: Lanka Mapper.
- Direction: "The Destination Board" (`DESIGN.md`). *(owner, 2026-11-30: "I really like this
  new branch's direction.")*
- Continuity with the previous theme. The app's first theme was a warm-dark terminal
  (green-black ground, terracotta accent, monospace figures) that shared a base with the
  owner's dashboards on artifacts.mirch.me. On 2026-11-25 the owner asked for that theme and
  its typography to be replaced. On 2026-11-30 the owner said the replacement was the right
  direction but "a huge visual jump" and asked for the previous theme to be worked in "a
  little bit". What was done: the neutrals of both themes now come from the previous theme
  (its warm paper by day, its green-black at night), so a returning reader finds the same
  ground under new paint. The blue rail, yellow plates, Barlow lettering, 3px corners and the
  no-monospace rule are unchanged.

## Evidence on Hand

- Real data only; no demonstration data is needed. Sources and licences are listed in
  `README.md` and the Sources tab.
- No logo, wordmark or brand typeface exists.

## Product Principles

1. The honest reading is the default reading: rates before totals, fixed classes, marked doubt.
2. Every figure can be traced to its source and its denominator.
3. Map, plot and table are one model seen three ways; they never disagree.
4. The interface recedes; the data carries the page.
5. Motion and focus effects earn their place: the map lifts the hovered region, and softens
   the rest only when enough layers are drawn to crowd it. *(owner, 2026-11-30.)*

## Accessibility & Inclusion

Colour-blind-safe data palettes, no information by hue alone, text equivalents for charts,
keyboard-operable map and line chart, WCAG AA text contrast in both themes.
