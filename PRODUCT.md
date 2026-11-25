# Product

<!-- impeccable:product-schema 1 -->

> Written on 2026-11-25 without an interview: the owner was away and asked not to be consulted.
> Every statement marked *(inferred)* comes from the repository and the session's instructions,
> not from a confirmed answer. Correct them freely.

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
- Four views of one shared state (dataset, metric, year, region, value mode), mirrored to the
  URL: Map, Plots, Table, Sources, plus an inspector sidebar.
- 25 districts, 9 provinces. Roughly 400 datasets, about 70 of them mappable.

## Capabilities and Constraints

- Every number is formatted by `formatValue` from the dataset's `MeasureSpec`.
- Map display per dataset comes from a reviewed decision (`src/data/map-decisions.json`);
  upstream data problems are recorded in `src/data/data-quality.json`. Upstream files are never
  edited.
- Cartography follows `docs/cartography/axis-maps-digest.md`; chart and table design follows
  `docs/design/dsci320-principles.md`.
- Owner preferences recorded in `AGENTS.md` are binding (time controls in one bottom card,
  step controls for playback speed, collapsed sidebar as a right rail, and so on).
- Dark and light themes both ship.

## Brand Commitments

- Name: Lanka Mapper.
- *(inferred, open)* The previous dark green-black and terracotta theme was written to share a
  base with the owner's dashboards on artifacts.mirch.me. On 2026-11-25 the owner asked for the
  generated-looking theme and typography to be replaced, so that parity is treated as released.
  If parity with that hub still matters, say so and the palette can be re-aligned.

## Evidence on Hand

- Real data only; no demonstration data is needed. Sources and licences are listed in
  `README.md` and the Sources tab.
- No logo, wordmark or brand typeface exists.

## Product Principles

1. The honest reading is the default reading: rates before totals, fixed classes, marked doubt.
2. Every figure can be traced to its source and its denominator.
3. Map, plot and table are one model seen three ways; they never disagree.
4. The interface recedes; the data carries the page.

## Accessibility & Inclusion

Colour-blind-safe data palettes, no information by hue alone, text equivalents for charts,
keyboard-operable map, WCAG AA text contrast in both themes.
