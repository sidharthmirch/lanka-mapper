# Population denominators: sources and method

Per-capita rates (per 1,000 residents, % of residents and the like) divide by a resident
population for the same region and year. This page lists the yearly population series we
checked, what we use, and how the years between censuses are filled. The code is in
`scripts/build-denominators.mjs` (inputs) and `src/lib/populationSeries.ts` (method). Both
write `src/data/denominators.json`, and `populationFor` in `src/lib/normalize.ts` reads it.

Everything below was fetched and inspected on 2026-11-25 with a generic User-Agent and no
credentials.

## What we use

| Source | Level, years | How we use it |
| --- | --- | --- |
| DCS census counts (`public/data/local/population-by-district-census.json`) | district, 1871–2024 (2001 covered 18 of 25 districts) | Census years are stored exactly. |
| **CBSL Economic and Social Statistics, Table 3.21 "Mid Year Population by Province and District"** (pipeline job `population-cbsl`, snapshot `public/data/snapshots/cbsl-mid-year-population.json`) | all 25 districts, 2014–2025 (2026 edition) | The official yearly estimates (Registrar General's Department), adjusted to the censuses around them. |
| CBSL "Mid-Year Population by Province" (nuuuwan snapshot, an older ESS edition) | province, 2009–2021 | Province estimates for 2009–2011 and 2013, the years Table 3.21 does not cover. |
| CBSL "Mid Year Population – Sri Lanka" (nuuuwan snapshot) | national, 1967–2021 | The national yearly control total for share interpolation, 1982–2008. |
| CBSL "Population (Census) – Sri Lanka" (nuuuwan snapshot) | national, census years | Only the 2001 national total (18,797.3 thousand). It includes DCS's estimates for the 7 districts it could not enumerate. |

## Candidates checked

| Source | Access (no credentials) | Coverage | Licence / terms | Verdict |
| --- | --- | --- | --- | --- |
| **CBSL ESS Table 3.21** `https://www.cbsl.gov.lk/sites/default/files/cbslweb_documents/statistics/sheets/ess_{edition}_table3.21_e.xlsx` | Yes, as an .xlsx with one sheet. The firewall returns 403 to User-Agents that don't start with `Mozilla/5.0`, so the pipeline sends `Mozilla/5.0 (compatible; lanka-mapper/1.0; open-data map)`. Only the 2025 and 2026 editions exist as xlsx; the probes for 2014–2024 and 2027 returned 404. | 25 districts + 9 provinces + total, 2014–2025, in '000. The footnote says 2014–2024 are based on CPH 2012 and 2025 on CPH 2024, and marks revised and provisional years. | No licence is stated on the pages we fetched; we cite the source. | **Used.** It is the only machine-readable yearly district series. The published province rows for Northern 2019 and 2020 (528 and 532) do not match their districts (1,142 and 1,149). The snapshot keeps them under `sourceIssues`, and we sum districts ourselves. |
| CBSL ESS editions 2009–2020 (`.../otherpub/econ_&_ss_20xx_e.pdf`, `ess_2019_e.pdf`, ...) | Whole-book PDFs | Would give district estimates before 2014 | Same as above | Rejected: PDF only. Their pre-2012 estimates are on the 2001 census basis anyway, which was missing the North and East. |
| DCS "Mid-year Population Estimates by District & Sex" `statistics.gov.lk/Resource/en/Population/Vital_Statistics/Mid-year_population_by_district_and_sex_2014_2024.pdf`, `..._2025-2026.pdf` | Yes (PDF) | 2014–2024 and 2025–2026, by district and sex | Government publication, no licence stated | Cross-check only. The figures match Table 3.21: Colombo 2024 is 2,446, Gampaha 2,402, 2025 identical. Text extraction of the 2014–2024 PDF scrambles the columns (`pdftotext -layout`). The 2026 figures are a provisional projection found only here. |
| statistics.gov.lk Vital Statistics pages | HTML pages that wrap PDFs in iframes; the "ByDistrictandSex" page returns "not found or approved" | as above | | No other machine-readable table. |
| data.gov.lk | The TLS certificate was expired on 2026-11-25, so automated fetches fail. We did not bypass it; the search index lists "Estimated Mid Year Population ('000) by Sex 1992–2011" (national) and "Population by District in Census Years" | national mid-year, census-year districts | "License not specified" | Rejected: nothing yearly by district, and the site is unreachable over verified TLS. |
| LDFLK datasets (`ldflk-tree.json` snapshot) | yes | no path contains "population" | | Nothing to use. |
| nuuuwan `lanka_data_timeseries` (`nuuuwan-all.json` snapshot) | yes | national mid-year 1967–2021, province 2009–2021, census totals, World Bank and IMF national series | upstream: CBSL, World Bank | Used as listed above. It has **no district mid-year series**. |
| World Bank `SP.POP.TOTL` `https://api.worldbank.org/v2/country/LKA/indicator/SP.POP.TOTL?format=json` | yes (JSON API) | national, 1960–2025 | CC BY 4.0 (World Bank Open Data; HDX lists the WB country files as cc-by) | Rejected as the control total. It is a splice of two series: 1960–2012 is a modelled de facto series (2012: 21,169,458, against a 2012 census count of 20,359,439), and 2013 onward is the DCS mid-year figure (2013: 20,585,000, equal to CBSL). That makes a −584,000 step between 2012 and 2013. The CBSL national series gives the same official figures without the splice. |
| World Bank "Subnational Population" (source 50) `https://api.worldbank.org/v2/sources/50/country/LKA_Northern_2740/series/SP.POP.TOTL/time/all?format=json` | yes | **9 provinces only, 2000–2016**, last updated 2017-09-21; no districts | CC BY 4.0 | Rejected: stale, province-only and modelled. CBSL province figures are official and cover the same years. |
| UN World Population Prospects data portal `population.un.org/dataportalapi/...` | **401**: needs a registered bearer token | national | | Rejected: needs credentials, and covers the nation only. |
| WorldPop `hub.worldpop.org/rest/data/pop/wpgp?iso3=LKA` | yes, but only as a list of GeoTIFF rasters (100 m / 1 km, 2000–2020; 2015–2030 R2025A). The zonal-statistics API `api.worldpop.org/v1/services/stats` now redirects to a 404. | gridded only; no admin-level CSV for Sri Lanka | CC BY 4.0 (2015–2030 release); older releases "hdx-other" | Rejected for now. District totals would need raster downloads and zonal statistics, and they are modelled by dasymetric redistribution of census-based admin totals, so they add no observation in the 2001 gap. Worth trying as a cross-check later. |
| GHS-POP R2023A (JRC) `jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_POP_GLOBE_R2023A/` | yes (global raster zips) | 5-year epochs 1975–2030, gridded | CC BY 4.0 (JRC) | Rejected: rasters only and five-year steps. |
| HDX COD-PS `cod-ps-lka` (UNFPA) | yes (CSV, XLSX) | adm0–2, **2023 only** (projected; one earlier file for 2022) | CC BY-IGO | Cross-check only. The district values are the DCS 2023 estimates (Kandy 1,482,003, Table 3.21 1,482 thousand); one year adds nothing. |
| Wikidata | yes | Mullaitivu District (Q1587508) has no population (P1082) claims | CC0 | Rejected (last-resort cross-check only, and empty). |

## Method

**Precedence, strongest first:** census count > official mid-year estimate (Table 3.21, then
the older CBSL province series) > share interpolation. At runtime `populationFor` also falls
back to a straight line between stored years, which now only happens for provinces before
1981. Beyond the stored range it uses the nearest year, within 10 years. Each stored figure
carries its `basis`, plus a `source` id for estimates and a `bracket` of two censuses where one
applies.

**Official estimates are adjusted to the censuses around them (`estimate-adjusted`).** DCS and
the RGD rebase their estimates after every census, so each run of estimates drifts away from
the next census. Over 2012–2024 the drift is large in places: Mullaitivu's 2024 estimate was
100 thousand against 122,619 counted, and Nuwara Eliya's was 779 thousand against 725,280.

Each estimate is multiplied by a factor that runs in a straight line from 1 at the census the
run was based on to C/E at the next census. C is the count and E is the run's own estimate for
that census year. When the run stops a year early, E is extrapolated one year from the run's
last two years. Census years themselves stay exact. Estimates after the last census, which is
2025 on the 2024 basis, are used as published (`estimate`).

Rebasing steps we found and reconciled this way:
- National, 2000 to 2001: 19,102 to 18,797 thousand.
- National, 2011 to 2012: 20,892 to 20,425 thousand.
- The province series has the same steps.
- Table 3.21, 2024 to 2025: the 2025 figures are the first on the CPH 2024 basis.

**Share interpolation fills the remaining years (`share-interpolated`).**
1. A region's share of its parent (a province's share of the nation, or a district's share of
   its province) is interpolated in a straight line between the two nearest censuses that
   counted it.
2. The share is multiplied by the parent's figure that year.
3. Regions that have no figure in a year split whatever the regions with a figure leave of the
   parent, in proportion to those shares. That way districts always add up to their province.

The parents' yearly totals come from:
- provinces: census sums, the sum of Table 3.21 districts, or adjusted CBSL province
  estimates;
- the nation, for 1982–2000 and 2002–2008: the CBSL national series, adjusted to the 1981,
  2001 and 2012 censuses.

**Boundary changes and gaps:**
- **Gampaha (1978) and Mullaitivu (1978):** the 1981 census is already on today's boundaries,
  so district series start in 1981. There are no district figures before 1981; earlier years
  keep the province census sums only.
- **Kilinochchi (split from Jaffna in 1984):** neither district has a census of its own
  before 2012. Jaffna's 1981 count includes Kilinochchi. For 1982–2011 the two take part in
  interpolation as one "Jaffna + Kilinochchi" unit, so Mannar, Vavuniya and Mullaitivu are
  constrained correctly. That unit is **not split**, so Jaffna and Kilinochchi have no stored
  figure before 2012. At runtime they get the 2012 census as a labelled "nearest figure" for
  2002–2011, and nothing earlier.
- **2001 census gap (North and East):** the 7 districts that were not enumerated are
  share-interpolated between 1981 and 2012. Their total is the 2001 national total minus the
  enumerated provinces and districts. That residual is why Batticaloa and Trincomalee dip
  slightly in 2001, because Ampara was counted that year. It is DCS's own national total
  speaking, not an artefact we smooth away.

**What the UI says** (`denominatorText` and `denominatorCaption` in `src/lib/displayedValues.ts`).
The legend caption names the weakest basis among the regions on screen and adds "(7 of 25)"
when only some regions use it.

| Basis | Legend caption | Tooltip |
| --- | --- | --- |
| census | "Population: 2012 census" | "2.32M residents, 2012 census" |
| estimate | "Population: 2025 official estimate" | "…, 2025 official estimate" |
| estimate-adjusted | "Population: 2018 official estimate, census-adjusted" | "…, 2018 official estimate, adjusted to the 2012 and 2024 censuses" |
| share-interpolated | "Population estimated from census shares, 1981–2012" | "…, estimated from census shares 1981–2012" |
| interpolated | "Population interpolated 1971–1981" | "…, interpolated 1971–1981" |
| nearest | "Population: nearest figure (2012)" | "…, nearest figure (2012)" |

## Coverage, before and after

These are the shares of district region-years from 1981 to 2024 (25 districts × 44 years = 1,100):

| Basis | Before | After |
| --- | --- | --- |
| census | 8.3% (91) | 8.3% (91) |
| official estimate, census-adjusted | — | 22.7% (250) |
| census shares × yearly control total | — | 63.4% (697) |
| straight-line interpolation | 86.1% (947) | 0% |
| nearest figure (Jaffna and Kilinochchi, 2002–2011) | 1.8% (20) | 1.8% (20) |
| none (Jaffna and Kilinochchi before 2002) | 3.8% (42) | 3.8% (42) |

For provinces over the same years, the straight line used to cover 64.1% and province
estimates 27.3%. Now census-adjusted estimates cover 31.8% and census shares 59.6%. Run
`npm run report:denominators` to see which mappable datasets still lean on modelled figures.

## Refreshing

`population-cbsl` runs with the daily catalog refresh (`scripts/pipeline/snapshot-population.mjs`):
1. It probes for the newest edition, from next year back to two years ago.
2. It parses the workbook with Node built-ins.
3. It validates the result: 25 districts, districts adding up to the published total, no
   year-on-year jump above 35%, and never an older edition.
4. It rewrites the snapshot only when the content changes.

The pipeline cannot rebuild `denominators.json`, because that needs `npm ci` for turf. A new
edition therefore makes `npm run validate` **warn** "population inputs changed since
denominators.json was built". It does not fail and block deploys, because the committed file
records digests of the inputs it was built from (`provenance.population.inputs`). After a new
edition, run `npm run build-denominators`. If CBSL rebases the 2014–2024 estimates on the 2024
census, the build stops and asks for `TABLE_BASIS` to be updated.

## Not done

- No district figures before 2012 for Jaffna and Kilinochchi: splitting the combined unit
  would need an assumption the data does not support.
- Provinces before 1981 still use the straight line between censuses. The CBSL national series
  starts in 1967, so share interpolation could extend back to 1967.
- The 2026 provisional district projection exists only in a DCS PDF, so it is not used.
- WorldPop zonal statistics as an independent cross-check.
