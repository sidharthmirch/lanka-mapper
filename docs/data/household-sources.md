# Household denominators: sources and method

Per-household rates ("per household", "per 100 households", "per 1,000 households") divide by the number
of households in the same region and year. The code is in `scripts/build-denominators.mjs`
(`CENSUS_HOUSEHOLDS`, `buildHouseholds`), which writes the `households` block of
`src/data/denominators.json`; `householdsFor` in `src/lib/normalize.ts` reads it. Population is
described in [population-sources.md](population-sources.md).

Sources were checked on 2026-11-25 with a generic User-Agent and no credentials.

## What we use

| Source | Coverage | How we use it |
| --- | --- | --- |
| **DCS Statistical Abstract 2025, Table 2.16** "Number of housing units, households and average household size by district, Census 1981, 2001, 2012, 2024" (`https://www.statistics.gov.lk/abstract2025/CHAP2/2.16.pdf`) | 25 districts, census years 1981, 2001, 2012, 2024 | Transcribed into `CENSUS_HOUSEHOLDS`. The build checks the district sums against the published Sri Lanka totals (1981: 3,048,598; 2012: 5,264,282; 2024: 6,111,315). |
| DCS Statistical Abstract 2024, Table 2.16 (1981–2012 edition) | same, without 2024 | Cross-check: its 1981, 2001 and 2012 columns match the 2025 edition. |
| DCS Census of Population and Housing 2024, Table 10.2 (households by district), as built into the `census-2024-household-type` local dataset | 2024 | Cross-check: its districts also sum to 6,111,315. (Table 10.5's own national row says 6,355,352, but its districts match 10.2.) |

Gaps are real and kept:

- **1981 Jaffna includes Kilinochchi** (created in 1984), so Jaffna and Kilinochchi have no household
  figures before 2012, the same as their population.
- **2001 covers the 18 districts the census enumerated.** Vavuniya's 2001 count (32,025) is marked
  incomplete and is left out, as its 2001 population is.

## Method

Households change more smoothly than they are counted, and the population is already known for every
year from 1981 (see the population page), so the years between censuses use the households per resident
of the censuses around them:

- **census**: a census year's own count, exactly.
- **ratio-interpolated**: that year's population times the households-per-resident ratio, interpolated in
  a straight line between the two censuses around the year (`bracket`). For a district missing from 2001
  the line runs 1981 to 2012.
- **ratio-carried**: after the last census (2025 for now), that year's population times the last
  census's ratio (`bracket` = `[2024, 2024]`).

A province is the sum of its districts in every year all of its districts have a figure, and takes its
weakest member's basis. Otherwise it uses its own census ratios: Northern Province from 1981 to 2011,
when Jaffna and Kilinochchi have no district figures.

The households-per-resident ratio uses the total census population, not the household population, so
the implied household size is slightly above DCS's published average (Colombo 2024: 3.59 against 3.5).
That is consistent across years and regions, and census years reproduce the published counts exactly.

At runtime `householdsFor` falls back the same way as `populationFor`: a straight line between stored
years, or the nearest stored year within 10 years.

## Checks

`npm run validate` (offline) checks that every district and province has household figures, census years
equal `CENSUS_HOUSEHOLDS`, brackets surround (or, carried, precede) their year, districts sum to their
province, and implied household size stays between 2.5 and 6.5 persons. `npm run report:denominators`
lists the datasets whose map decision divides by households and how much of each leans on the ratio
method.
