# Map decisions: the review rubric

Every mappable dataset × metric (district or province level) gets a reviewed **map decision** in
[`src/data/map-decisions.json`](../../src/data/map-decisions.json). The decision says how the map draws it
by default: a plain choropleth of a rate, a choropleth of a computed rate (normalised), or proportional
symbols on neutral polygons. This page is the distilled guide for making those calls; the reasoning
behind it is in the [Axis Maps digest](axis-maps-digest.md) (rules R1, R2, R6.2).

**Product direction:** default to a computed rate wherever a sensible denominator exists, because a raw
total just redraws the population map. Symbols are for the cases where no denominator answers a real
question, or where the rate would be noise.

## How decisions are applied

- Key: `decisionKey(datasetId, metric)` = `"<dataset id>::<metric>"`.
- Shape: `{ display, normalization?, midpoint?, note?, reason, signature }` (`MapDecision` in
  `src/lib/normalize.ts`). The UI imports them as `MAP_DECISIONS` from `src/lib/mapDecisions.ts`.
- `resolveMapDecision(entry, metric, level, MAP_DECISIONS)` applies a decision only when its `signature`
  equals `decisionSignature(entry, metric)` (dataset id, metric, name, unit, resolved measure, level) and it
  is valid: never a raw choropleth of an additive total or count, never a denominator outside the
  dataset's classification (below), never one that the level or the dataset's years lack (`optionAvailable`).
- **Until a pair is reviewed, or when its decision goes stale, the map falls back to the classification**
  (below): its first available option, or symbols. It never draws a raw total as a choropleth, so an
  unreviewed dataset is safe, just possibly not the best map.
- The queue of unreviewed and stale pairs: `npm run review:datasets` (also a warning in `npm run validate`
  and a job-summary table in the daily `data-refresh.yml` upstream check). Run the review with the
  `/review-datasets` command in Claude Code (`.claude/commands/review-datasets.md`).

## 0. What does it measure? (classification)

Before any denominator, every dataset × metric is classified by `profileDataset` in
[`src/lib/datasetProfile.ts`](../../src/lib/datasetProfile.ts), once per catalog entry, including entries a sync adds:

- **statistic**: `total` (sums across regions), `average` (already per unit: Rs per household per month),
  `rate` (%, index, ratio) or `distinct-count` (banks operating in a district).
- **subject**: who it is about: a government budget, households, utility customers, the economy,
  visitors, the land, service providers, residents.
- **entity**: what one unit of the numerator is: a person, a household, an account, a vehicle, a rupee,
  a GWh, a hectare, a km of road.
- **universes**: what that entity can fairly be divided by (residents, households, land area), most
  natural first.

The "Show as" options, and so the choices a decision may make, are the rates the entity takes against
each universe (`OPTIONS_BY_UNIVERSE` in `normalize.ts`). So "Provincial Council Expenditure - Total" (a
government budget: per resident only) and "Household Expenditure by District" (an average per household:
already comparable) can never be treated alike just because both say "expenditure". `review:datasets`
prints each pending pair's profile; if a profile is wrong, fix the rule in `datasetProfile.ts` (with a
row in its test table), not the decision. A total the classifier cannot place (entity `other`) may take
any available denominator: there the decision is the classification.

## 1. Is it already comparable?

If the measure is a percent, rate, index, yield or an average (non-additive), map it as-is:
`{ "display": "choropleth" }`. Examples: literacy %, unemployment %, poverty headcount, paddy yield
kg/ha, average household expenditure, occupancy rate.

## 2. Pick the denominator that answers the reader's question

Ask "what would a reader want to compare?" and pick the denominator that answers that (R1.3). Only use an
option `review:datasets` lists as available for the level and years.

| Subject | Default | Why / alternatives |
|---|---|---|
| Population itself | `per-km2` | Density. Dividing population by itself is meaningless. |
| Persons in a group (labour force, students) | `pct-population` | Share of residents. Prefer the published rate if a sibling metric has it, and say so in a note. |
| Flows of residents (registrations for work abroad, net change) | `per-1000` | Per 1,000 residents. |
| Incidents, crimes, casualties | `per-100k` | Per 100,000 residents; note "where it happened" for accidents. |
| Facilities serving people (bank branches, schools, hospitals) | `per-100k` (or `per-10k`) | Per resident access. Per km² only when coverage of land is the point. |
| Tourism capacity (rooms, hotels) | `per-10k` | Capacity relative to the local population. Arrivals stay labelled as arrivals (R1.4). |
| Vehicles | `per-1000` | Motorisation rate; `per-100-households` for ownership. Note they are counted where registered. |
| Service accounts (electricity, water consumers) | `per-100-households` | Reach into homes. It is **not** "% of households": accounts include businesses and can exceed 100, so say so in a note. `per-1000` residents is the alternative. |
| Housing units (occupied, vacant) | `per-100-households` | Below 100 occupied units per 100 households means households share a unit. |
| House-breaking | `per-100k` (or `per-1000-households`) | Households are the ones at risk; keep `per-100k` when comparing with other crimes. |
| Consumption (GWh, water) and utility bills | `per-capita` | Per resident in familiar units (kWh, Rs per person); `per-household` is offered beside it. |
| Public money (provincial council budgets, taxes) and GDP | `per-capita` | Per resident. A council budget covers devolved services only: say "not central government spending" in a note. |
| Population itself | `per-km2` | Density; `per-household` gives the average household size (persons per household). |
| Land extent (hectares) | `pct-area` | Share of land area. |
| Road and network length | `per-100km2` | Road density. Per capita penalises sparse rural areas and is not the usual measure. |
| Crop output, processing sites (tea factories) | `per-km2` / `per-100km2` | Concentration on the land. Note "per km² of all land", and point to yield datasets for productivity. |

## 3. When symbols instead

Use `{ "display": "symbols" }` (proportional circles on neutral polygons, R1.2) when:

- The value is a **distinct count** that does not add up across regions (number of different banks present).
- **Too few cases for a stable rate**: most regions record 0–5 in a year, so one case swings a small
  district to the top (riots, offences against the state, counterfeiting).
- **No usable signal**: upstream reports zeros almost everywhere (Road Kilometerage Class E), or the item
  is a tiny residual line whose rate reads as zero everywhere (Licence Fee – Others).
- No denominator answers a real question.

## 4. When a midpoint (diverging scheme)

Set `midpoint` only for a value with a meaningful centre (R6.2): `0` for change, growth or balance
(population change, growth rate, net migration), `100` for indices based at 100 or parity ratios, `50` for
two-way shares. Leave it out for every magnitude, density or share: those use a sequential scheme.

## 5. When to add a note

`note` is a short user-facing caveat (at most 90 characters) shown with the map. Add one when a reader
would otherwise draw a wrong conclusion:

- Boundaries changed: "Pre-1984 censuses used older, larger districts, so early densities are approximate".
- The numerator is partial or odd: "Western excludes Colombo City and LECO areas, so it reads low".
- The denominator is a stand-in: "Accounts, not households; includes businesses".
- The place counted is not where people live: "Counted where the crash happened, not where the victims live".
- Coverage gaps or breaks: "Northern Province districts are surveyed from 2011", "Reported as zero from 2010".

Do not use notes for things the legend already says (the denominator label, the unit, the year).

## 6. Writing the decision

- `reason`: one plain sentence a non-specialist could read ("Road km per 100 km² of land shows how well
  each area is covered, independent of its size.").
- `signature`: copy the current value from `npm run review:datasets -- --json`; never invent it.
- Keep keys sorted so diffs stay small.
- Do not alter data to make a map look right. If upstream values look wrong (an extra digit, a year
  that jumps tenfold), make the decision anyway and list the suspect values in your summary for the owner.

## Examples (as decided)

| Dataset · metric | Decision |
|---|---|
| Accommodations by Province | `per-10k`: tourist rooms per 10,000 residents |
| Population by District (Census) | `per-km2`, note on pre-1984 boundaries |
| Population Change 2012–2024 · Change % | `choropleth`, `midpoint: 0` |
| Population Change 2012–2024 · Change | `per-1000`, `midpoint: 0` |
| Banking Sector – Number of Banks | `symbols` (distinct count) |
| Electricity Sales – No. of Consumer Accounts | `per-100-households`, note: includes business accounts, Western partial |
| Provincial Council Expenditure – Total | `per-capita`, note: council budgets only, not central government spending |
| Occupied and Vacant Housing Units · Occupied units | `per-100-households` |
| Road Kilometerage – Total | `per-100km2` |
| Road Kilometerage – Class E | `symbols` (upstream zeros) |
| Paddy Production | `per-km2`, note pointing to the yield maps |
| Crime by District · Riot | `symbols` (too few cases) |
| Provincial GDP by Sector · Total | `per-capita` (GDP per resident) |
