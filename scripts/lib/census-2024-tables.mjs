/**
 * Census 2024 Final Report tables the curated build pulls, by table number,
 * as folders of nuuuwan/lk_census_2024 under data/final-report-tables/.
 * Read by scripts/build-local-datasets.mjs (what to fetch) and
 * scripts/build-source-inventory.mjs (what to list as pulled), so the two
 * cannot drift.
 */
export const CENSUS_2024_TABLES = {
  '3.6': 'chapter-3/3.6-Population-Distribution-by-District-and-Sector-2024',
  '5.1.2': 'chapter-5/5.1.2-In-Out-and-Net-Lifetime-Migrants-by-District-2024',
  '5.1.5': 'chapter-5/5.1.5-In-migration-Out-migration-and-Net-Migration-by-District-',
  '5.2.1': 'chapter-5/5.2.1-Population-Temporarily-Living-Abroad-by-District-and-Sex-2024',
  '5.2.3': 'chapter-5/5.2.3-Population-Temporarily-Living-Abroad-by-District-and-Main-Reason-for-Living-in-Abroad-2024',
  '6.1.11': 'chapter-6/6.1.11-Distribution-of-Population-by-Ethnic-Group-and-District-2012-and-2024',
  '6.1.14': 'chapter-6/6.1.14-Distribution-of-Population-by-Religion-and-District-2012',
  '6.1.15': 'chapter-6/6.1.15-Distribution-of-Population-by-Religion-and-District-2024',
  '6.3.4': 'chapter-6/6.3.4-Prevalence-Rates-of-Non-Communicable-Diseases-by-District-2024',
  '7.4': 'chapter-7/7.4-Percentage-of-Children-Receiving-Preschool-Education-by-Age-Group-and-District-2024',
  '7.7': 'chapter-7/7.7-Percentage-Distribution-of-Population-Aged-25-and-Over-by-Educational-Level-and-District-2012-and-2024',
  '7.10': 'chapter-7/7.10-Language-Literacy-Rate-by-Language-and-District-2024',
  '7.13': 'chapter-7/7.13-Computer-and-Digital-Literacy-Rate-by-District-2024',
  '8.10': 'chapter-8/8.10-Employment-Rate-and-Unemployment-Rate-by-District-2024',
  '9.10': 'chapter-9/9.10-Mean-Age-at-Marriage-by-District-of-Usual-Residence-2012-and-2024',
  '10.2': 'chapter-10/10.2-Percentage-Distribution-of-the-Number-and-of-Households-by-Sector-District-and-Household-Type-2024',
  '10.5': 'chapter-10/10.5-Percentage-Distribution-of-the-Number-of-Household-Heads-by-District-Sex-and-Age-Group-2024',
  '10.9': 'chapter-10/10.9-Percentage-Distribution-of-Household-Heads-by-District-and-Highest-Educational-Qualification-Obtained-',
  '11.2': 'chapter-11/11.2-Number-of-Occupied-Housing-Units-Permanently-Closed-Vacant-Housing-Units-by-District-2012-and-2024',
  '11.4': 'chapter-11/11.4-Tenure-of-Housing-Units-by-Sector-and-District-2024',
  '11.10': 'chapter-11/11.10-Percentage-Distribution-of-Households-by-Availability-of-Drinking-Water-Facility-by-Sector-and-District-',
  '11.12': 'chapter-11/11.12-Percentage-of-households-Using-Firewood-and-gas-by-Sector-and-District-',
  '11.16': 'chapter-11/11.16-Percentage-Distribution-of-Type-of-Toilet-Used-by-households-by-Sector-and-District-2024',
}
