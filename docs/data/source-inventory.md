# Source inventory

The Sources tab will let a reader open a source and see three lists:

1. **Pulled**: the tables we ship.
2. **Withheld or flagged**: tables we pulled that the data-quality register purges, withholds, flags or notes, and rows the parser drops.
3. **Not pulled**: tables that exist upstream but are not in the app, each with a reason.

This page covers the data layer behind those lists and, at the end, the Sources tab view built on it (`src/components/tabs/SourceInventory.tsx`).

## Files

| File | What it is |
| --- | --- |
| `scripts/build-source-inventory.mjs` | The build (`npm run build:sources`). It runs offline by default. |
| `scripts/source-inventory/refresh-upstream.mjs` | Fetches upstream listings, only with `--refresh-upstream`. |
| `scripts/source-inventory/upstream-listings.json` | The listing snapshot that refresh writes and the offline build reads. |
| `src/data/source-notes.json` | Hand-written input: source descriptions and licences, the source of each curated dataset, upstream tables known only from documents, and reviewers' decisions. |
| `src/data/source-inventory.json` | Generated. One summary row per source (16 KB), bundled with the app. |
| `public/data/source-inventory/<sourceId>.json` | Generated. The per-table detail for one source, fetched when that source is opened. `nuuuwan.json` is the largest at about 640 KB uncompressed, because it lists every sub-series name. |
| `src/lib/sourceInventory.ts` | Types, the reason vocabulary and pure accessors for the UI. |
| `src/lib/sourceInventory.test.ts` | Table-driven tests of the accessors. |

The build loads the app's own `fetchDatasetCatalog` through `scripts/lib/offline-catalog.mjs`, over the committed snapshots. It builds the catalogue twice, once with the quality register off (so purged datasets are still visible) and once with it on. To learn what grouping did with every raw nuuuwan series, it reads a new diagnostic, `getNuuuwanSeriesDispositions()` in `src/services/dataService.ts`. It also reads `getParseDiagnostics()`.

Hand-written text lives only in `source-notes.json`, so a rebuild never loses it. To record a decision on a not-pulled entry, add `"<sourceId>/<entryId>": { "reason", "explanation", "decidedAt" }` under `decisions` and run the build. The build fails if a decision names an entry that does not exist.

The build is deterministic: two runs over the same inputs write identical bytes. Its only network step is `--refresh-upstream`. That step sends a generic User-Agent (`Mozilla/5.0 (compatible; open-data-inventory/1.0)`) and no credentials, and it always verifies TLS.

## Sources and counts

The counts are from the build of 2026-11-25. The listing snapshot was fetched the same day.

| Source | Pulled | Withheld or flagged | Not pulled | Upstream listing |
| --- | ---: | ---: | ---: | --- |
| `ldflk`: LDFLK/datasets | 57 | 6 (4 purge, 1 flag, 1 note) | 57 | complete |
| `nuuuwan`: nuuuwan/lanka_data_timeseries | 348 | 131 (1 purge, 32 withhold, 14 flag, 7 note, 77 parse-drop) | 159 | complete |
| `data-gov-lk`: data.gov.lk | 7 | 1 (withhold) | 1 | unavailable |
| `cbsl-ess`: CBSL Economic and Social Statistics | 2 | 1 (parse-drop) | 173 | partial |
| `dcs-census`: DCS census (via nuuuwan/lk_census_2001, nuuuwan/lk_census_2024) | 20 | 0 | 175 | partial |
| `denominators`: population and land area | 4 | 0 | 10 | partial |
| `ceb`: CEB / EDL generation summary | 1 | 0 | 0 | unavailable |
| `nada`: DCS National Data Archive | 1 (400 studies) | 0 | 1 | complete |
| `map-layers`: boundaries and overlays | 7 | 0 | 35 | partial |

Every one of the 433 catalogue datasets is in exactly one source's pulled list: 57 LDFLK, 348 nuuuwan, and 28 curated. The curated ones split 7 to data.gov.lk, 20 to the census and 1 to CBSL, as assigned in `source-notes.json` `localDatasetSources`. The 5 purged datasets are in the withheld lists, not the pulled lists. Their upstream files are recorded with them.

Not-pulled entries by reason:

| Source | Reasons |
| --- | --- |
| `ldflk` | unparseable-format 51 (PDF reports and budgets), non-numeric 4 (image folders), not-yet-reviewed 2 (people profiles, website scorecard CSV) |
| `nuuuwan` | no-usable-values 159 (World Bank 139, CBSL 20) |
| `data-gov-lk` | national-only 1 |
| `cbsl-ess` | unparseable-format 1 (older editions as whole-book PDFs), not-yet-reviewed 172 |
| `dcs-census` | not-yet-reviewed 171, failed-quality-audit 2 (2024 Tables 6.1.5 and 6.2.6), duplicate-of 1 (2024 Table 3.2), unparseable-format 1 (2024 Table 6.2.2) |
| `denominators` | unparseable-format 3, access-restricted 2, duplicate-of 2, superseded 1, failed-quality-audit 1, no-usable-values 1 |
| `nada` | link-only 1 (study data files, 400 studies) |
| `map-layers` | not-yet-reviewed 30, duplicate-of 2, superseded 1, out-of-scope-topic 1, failed-quality-audit 1 |

## How "not pulled" was established

**LDFLK (complete).** The pipeline snapshots the whole git tree of `LDFLK/datasets@main` (`public/data/snapshots/ldflk-tree.json`; `truncated: false`). `fetchLdfCatalog` reads every `data/statistics/<year>/<path>/data.json`. All 223 such files map to a catalogue dataset, and the build fails if one does not. Everything else under `data/` is listed as not pulled, with the path rule named: `data/sources` PDFs, `data/reports`, `data/people` and `data/website_scorecard`. Repository infrastructure (website, scripts, workflows) and metadata and hierarchy files are not tables, so they are left out. With `--refresh-upstream`, every year of the four district and province tables is parsed with the app's rules to look for dropped rows. None were found.

**nuuuwan (complete).** `all.json` is the repository's own index of every series. The snapshot holds 4,186 of the 4,346 rows at commit `c3adb49`. The other 160 rows have no point with both a year and a number, so the snapshot leaves them out. The refresh lists those 160 from the upstream file at the same commit, and they appear as no-usable-values (159 keys). Of the 4,105 series keys in the snapshot, `getNuuuwanSeriesDispositions()` places all 4,105 in a dataset. A national category with a single series (Total Tourist Arrivals, Merchandise Exports, the BOP balances and 14 others) becomes a one-series dataset named after that series. Leading zero runs that the parser reads as "not yet collected" are listed under withheld as `parse-drop` (77 series).

**data.gov.lk (unavailable).** The CKAN `package_list` call failed with `CERT_HAS_EXPIRED`, and the refresh does not bypass TLS. Only tables named in project documents are listed as not pulled. Note that `scripts/build-local-datasets.mjs` does fetch from this host, and from this host only, without verifying its certificate. That is how the 7 pulled tables were obtained.

**CBSL ESS (partial).** The refresh reads chapter pages 1 to 8 of the 2026 edition: 174 tables, each with its number, title and xlsx link. We pulled two: Table 3.21 in the 2026 edition, through the pipeline, and Table 2.13 in the 2026 edition, curated. Table 2.13's figures are identical to the 2025 edition's; the build now also keeps its 2019 column at the updated poverty line, as the "(updated line)" metrics of Poverty Indicators by District. All other tables are not-yet-reviewed. A hint marks the 32 whose titles name districts or provinces. The listing is partial for three reasons: the Key Economic Indicators page and earlier editions are not enumerated, and CBSL series published elsewhere reach the app through the nuuuwan source.

**DCS census (partial).** The refresh lists the table folders of `nuuuwan/lk_census_2024` (155) and `nuuuwan/lk_census_2001` (45) from their git trees. From 2024 we use Table 3.3 and 23 district tables (listed in `scripts/lib/census-2024-tables.mjs`, built into 18 `census-2024-*` datasets); from 2001, the district age distribution. Where DCS printed a percentage distribution, the structured counts are back-calculated from the one-decimal percentages, so the datasets keep the percentages and only the published totals as counts. Four 2024 district tables carry written decisions instead (Tables 3.2, 6.1.5, 6.2.2 and 6.2.6). The census-years CSV comes from data.gov.lk. These repositories structure only part of the DCS reports. DCS's own publication list was not enumerated.

**Denominators (partial).** This is not an upstream index. The not-pulled entries are the population series that were checked by hand and rejected in `docs/data/population-sources.md`, carried into `source-notes.json` with their reasons.

**CEB (unavailable).** The API has no public endpoint index. We know only the load-curve endpoint.

**NADA (complete).** The catalogue search asked for 2,000 studies per page and returned 400. Fewer than a full page means the list is complete as of the snapshot date, 2026-06-21. The studies' data files are not fetched (`link-only`).

**Map layers (partial).** The not-pulled entries come from the build scripts' own filters (rivers `KEEP_CODES`, the `clean-ceb-coords.mjs` confidence filters, and HydroRIVERS, which the Survey Department layer superseded) and from the layer list of `nuuuwan/lk_admin_regions`. HydroSHEDS, OpenStreetMap and the CSE power map were not enumerated. The origin of `sri-lanka-districts.geojson` is not recorded in the repository.

## Reason vocabulary

The vocabulary is defined once, in `INVENTORY_REASONS` in `src/lib/sourceInventory.ts`. The build rejects any other value.

| Reason | Meaning |
| --- | --- |
| `national-only` | Published for the whole country, with no district or province breakdown. |
| `no-region-column` | A table with no district or province column the parser can read. |
| `not-a-region` | Totals, subtotals or labels that are not one of the 25 districts or 9 provinces. |
| `unparseable-format` | PDF, image, raster, or a layout the pipeline cannot read as a table. |
| `non-numeric` | Text, lists, images or profiles with no numbers. |
| `no-usable-values` | All values are missing, placeholder zeros or constant, or no complete year can be formed. |
| `too-few-regions` | Covers fewer regions than a map layer needs. |
| `duplicate-of` | The same figures as another table we already use. |
| `superseded` | Replaced by a newer or better source. |
| `failed-quality-audit` | A reviewed data-quality finding removed or withheld the values. |
| `quality-note` | Kept and shown, with a reviewed note for readers. |
| `access-restricted` | Needs credentials or registration, or cannot be reached over verified TLS. |
| `licence` | The terms do not allow republishing. |
| `out-of-scope-topic` | Not regional statistics for Sri Lanka. |
| `link-only` | Listed in the app with a link to the publisher, but not downloaded. |
| `not-yet-reviewed` | Exists upstream, and nobody has decided whether to pull it. |

Reasons are only assigned from evidence: a file type, a code rule, a reviewed register entry, or a written verdict in a project document. Where nobody has decided, the reason is `not-yet-reviewed`, and it often carries a factual hint, for example that the title names districts. A not-pulled entry that a code filter excludes names that filter in `rule`.

Data-quality entries map to reasons by kind. Dead, constant and placeholder-zero series become `no-usable-values`, duplicates become `duplicate-of`, and notes become `quality-note`. The purged LDFLK news lists become `non-numeric`. Everything else becomes `failed-quality-audit`.

## Keeping it current

`npm run validate` runs `build-source-inventory.mjs --check`, which rebuilds the inventory in memory and compares it with the committed files. The check fails in these cases:

- a catalogue dataset is in no source's pulled list, or in more than one;
- a purge or withhold entry in `src/data/data-quality.json` is missing from the inventory;
- a reason is outside the vocabulary, or an entry has no explanation;
- a curated dataset has no source in `localDatasetSources`;
- a decision names an unknown entry;
- the committed files differ from the rebuild, and the difference comes from a repository input (`source-notes.json`, the register's reviewed entries, the local manifest, `nada-catalog.json`, `denominators.json`, the listing snapshot) or from build logic.

When only a pipeline snapshot changed (nuuuwan, LDFLK or CBSL, which the unattended daily job rewrites), the check warns instead of failing. It also checks the committed files against the new catalogue and lists any dataset that is missing. The pipeline cannot run this build, because the build needs `npm ci` and Node with type stripping, so failing would block every deploy after a catalogue refresh. Running `npm run build:sources` clears the warning.

To refresh the upstream listings, run `npm run build:sources -- --refresh-upstream`. It takes about a minute and makes roughly 20 requests: GitHub API, raw GitHub, cbsl.gov.lk, data.gov.lk, and the LDFLK tables.

## UI plan for the Sources tab

**Source list.** The tab opens with one row per source from `listSources()`. Each row shows the name, publisher, licence and the three counts (Pulled, Withheld or flagged, Not pulled). It also shows a listing badge: "complete", "partial" or "unavailable", with `listingNote` as the explanation. The existing agency cards and the NADA archive stay below the list. The NADA archive becomes the detail view of the `nada` source.

**Detail view.** Opening a source calls `fetchSourceDetail(id)` and shows three sections.

- **Pulled.** A table of title, level, years, rows and "appears in" chips. For a catalogue dataset, each surface chip (Map, Plots, Table) is a link. It sets the store's `currentDataset` and `currentTab` through the same actions the toolbar search uses, so the view opens with that dataset. The upstream id links to its URL. For nuuuwan, the sub-series names sit in an expandable row.
- **Withheld or flagged.** Rows grouped by action (purge, withhold, flag, note, parse-drop). Each shows the dataset, region and year scope, the reason label and the recorded evidence. Purged datasets also list their upstream files. A row links to the dataset when it is still in the catalogue.
- **Not pulled.** `groupByReason(detail.notPulled)` gives the groups in vocabulary order, with `not-yet-reviewed` last. Each group has a heading with its label, count and definition. Each entry shows the title, upstream link, explanation and, when present, the code rule and hints. Long groups collapse after about 20 entries and have a text filter.

**Deep links.** Add `source` (a source id) and optionally `section` (`pulled`, `withheld` or `not-pulled`) to `UrlAnalysisState`. That means editing `readUrlState`, `buildUrlSearch` and `sliceOf` in `src/hooks/useUrlSync.ts`, plus a `selectedSourceId` field and setter in `src/store/index.ts`. `?tab=sources&source=cbsl-ess&section=not-pulled` opens that section. Unknown ids are dropped, as the hook already does for other parameters.

**From a dataset to its source.** The inspector's provenance line (`DatasetSummary.tsx`) can link to `?tab=sources&source=<sourceIdForDataset(id)>`. On the detail view, it can scroll to `findPulledEntry(detail, id)` and show `withheldForDataset(detail, id)` beside it.

**Formatting.** Counts and years are numbers, so they go through `formatValue` as `AGENTS.md` requires.

## Existing files the UI phase will edit

- `src/components/tabs/SourcesContent.tsx`: the source list, the detail view, and the "Removed from the catalog" section, which becomes the purge rows of each source's withheld list.
- `src/components/tabs/NadaArchive.tsx`: becomes the `nada` detail view, or is embedded in it.
- `src/hooks/useUrlSync.ts`: the `source` and `section` parameters.
- `src/store/index.ts`: the selected-source state and `UrlAnalysisState`.
- `src/components/inspector/DatasetSummary.tsx`: the link from a dataset to its source.
- `src/lib/sourceLabels.ts`: optionally, map `DatasetSource` to inventory source ids by calling `sourceIdForDataset`.
