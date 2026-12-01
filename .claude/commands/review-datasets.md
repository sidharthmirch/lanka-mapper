---
description: Review map decisions for new or changed datasets (src/data/map-decisions.json)
---

Review every mappable dataset × metric that has no reviewed map decision, or whose decision is stale or
rejected, and write a decision for each. Until reviewed, those pairs fall back to the rule table in
`src/lib/normalize.ts` (which never draws a raw total as a choropleth), so this improves maps; it never
unblocks a deploy.

1. Run `npm run review:datasets -- --json` and read the `pending` list (and `orphaned`). Each item has the
   dataset name, description, unit, resolved measure, level, years, the rule-table default with its
   reason, the denominators available at that level (`options`), a sample of the latest year's values
   (min / median / max and per-region values) and the current `signature`.
2. Read the rubric in `docs/cartography/map-decisions.md` and, for anything it does not settle, the
   rules in `docs/cartography/axis-maps-digest.md` (R1 when a choropleth is valid and which denominator,
   R2 classification, R6.2 diverging midpoints).
3. Make a real judgment call for each pair from its name, description, unit, metrics and values (when the
   latest-year sample is not enough, look at the whole series: `public/data/local/<id>.json` for curated
   datasets, or `fetchDatasetSeries` through `scripts/lib/offline-catalog.mjs` with `network: true`), not
   from the pattern alone:
   - already a rate / share / average → `"display": "choropleth"`;
   - an additive total with a denominator that answers the reader's question → `"display":
     "normalized-choropleth"` with one of the listed `options` as `normalization`;
   - distinct counts, too few cases for a stable rate, or no meaningful denominator → `"display": "symbols"`;
   - `midpoint` only for change / growth (0), base-100 indices (100) or two-way shares (50);
   - `note` (≤ 90 characters) only for a caveat a reader needs (boundary changes, partial coverage,
     stand-in denominators).
4. Write each decision into `src/data/map-decisions.json` under `decisions["<id>::<metric>"]` as
   `{ display, normalization?, midpoint?, note?, reason, signature }`, with `signature` copied from the
   review output and `reason` one plain sentence a non-specialist could read. Keep the envelope
   `{ "version": 1, "decisions": { … } }` and the keys sorted. Delete orphaned keys. Never edit data
   files to make a map look right.
5. Re-run `npm run review:datasets -- --check` until it reports 0 pending (exit code 0), then run
   `npx vitest run src/lib/normalize.test.ts` and `npm run validate`.
6. Summarise for the human, who approves the calls in the diff: a table of each new or changed decision
   (dataset · metric · display · normalization · midpoint · note) with a one-line reason, the calls you
   were least sure of, and any upstream values that look wrong (dataset, region, year, value, why).
