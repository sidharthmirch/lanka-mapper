# Source review for stale datasets, November 2026

This review checks whether better upstream sources exist for the 279 datasets that are stale under the cadence-aware rule: the latest observation is older than the series' usual gap plus one year. The list (id, name, publisher, level, first and latest year, citation) was generated from the offline catalogue on 2026-11-25. Every candidate below was fetched on 2026-11-25 with a generic User-Agent (`Mozilla/5.0 (compatible; open-data-review/1.0)`), no credentials and verified TLS. Requests to cbsl.gov.lk were spaced 10 seconds apart, as its robots.txt asks (`Crawl-delay: 10`). Sites whose robots.txt disallows crawling were not fetched.

"Ours" means what the app ships today: the nuuuwan snapshot (`public/data/snapshots/nuuuwan-all.json`), the LDFLK tables on raw.githubusercontent.com, and the curated files in `public/data/local/`.

## Summary

The 279 stale datasets fall into **26 groups**: 17 map groups (the 64 district and province datasets) and 9 national groups (215 datasets).

| Verdict | Groups | Datasets |
| --- | ---: | ---: |
| SWAP | 3 | 42 (7 banking by district, 1 province population, 34 ADB) |
| ADD | 15 | 189 |
| KEEP | 5 | 45 |
| INVESTIGATE | 3 | 3 |

Datasets are counted under their group's verdict. A few series inside ADD groups simply ended and stay as they are: the liquor licence fee (G7), Class E roads (G5) and total vehicle population (N5).

Main findings:

- **The CBSL ESS 2026 workbooks carry nearly every stale CBSL map table through 2025.** Of the 55 stale CBSL district and province datasets, 46 extend from 2021 to 2025 in ESS 2026 workbooks, the 7 banking datasets extend to Q2 2026 from a separate CBSL file, and 2 series ended upstream (liquor licence fees in 2011, and Class E roads, which are zero since 2010). Where years overlap with nuuuwan, the values match exactly, except where the 2026 edition revised them. Each table holds only a window of recent years (2018–2025, 2019–2025, 2020–2025 or 2022–2025), so the older years stay with nuuuwan.
- **nuuuwan's CBSL feed has stopped moving.** The repository still builds daily (the last `data` commit, "Build CBSL", was at 2026-11-26 01:15 UTC), but its CBSL series end in 2020–2022. Waiting for it will not fix staleness.
- **The district banking series has a direct replacement from the same publisher.** CBSL's "Distribution of Banking Outlets (2008 – Latest)" workbook is the series nuuuwan scraped, with the same misspelt district names, and it now runs to Q2 2026.
- **The ADB series in nuuuwan are mislabelled.** In the labour-force and national-accounts groups, each value sits one label off; for example, the series labelled "Labor force participation rate Male" holds the female rate. ADB's own KIDB API has correctly coded series through 2024–2025.
- **The curated district tables have newer DCS editions, mostly as PDF.** The LFS annual reports (2014–2025) give district unemployment, labour force participation and literacy. The HIES 2019 Final Results give district household expenditure for 2016 and 2019. CBSL ESS Table 1.11 gives provincial GDP for 2016–2024. No newer district poverty exists: the HIES 2025 district results are not out yet.
- **Crime and road accidents by district have no reachable newer source.** police.lk serves `Disallow: /` to all robots, and DCS publishes only national totals.

### Top 5 actions for the map

Score = years gained × datasets affected ÷ effort (small = 1, medium = 2, large = 4).

| # | Action | Datasets | Years gained | Effort | Score |
| --- | --- | ---: | --- | --- | ---: |
| 1 | Add one ESS job for Tables 5.8 (provincial councils), 1.19 (crops), 1.41 (electricity), 1.42 (water) and 2.4 (motor vehicles), modelled on `population-cbsl` | 33 | 2021 → 2025 (+4) | medium | 66 |
| 2 | Swap district banking to CBSL "Distribution of Banking Outlets" (`Table4.0_<date>_e.xlsx`) | 7 | 2020 → Q2 2026 (+5) | small | 35 |
| 3 | Add ESS Tables 2.3 and 2.2 (road kilometrage by province and district), with quality-register entries for the rotated 2022 rows | 12 | 2021 → 2025 (+4) | medium | 24 |
| 4 | Transcribe the LFS annual reports 2015–2025 for district unemployment, participation and literacy | 3 | 2014 → 2025 (+11) | medium | 16.5 |
| 5 | Add provincial GDP 2016–2024 from ESS Table 1.11 as a new dataset, not spliced onto 2006–2011 | 1 | 2011 → 2024 (+13) | small | 13 |

Next in line: add HIES 2016 and 2019 district expenditure (score 6), and switch province mid-year population to the Table 3.21 snapshot the pipeline already holds (score 4, though the work is close to nil). Off the map, the most important fix is the ADB swap (34 datasets): the problem there is wrong labels, not only age.

## Overview

"Ours" years are the years present in the shipped dataset. "Exact" means every value compared matched to the published precision.

### Map groups (district and province)

| # | Group (datasets) | Our source, latest | Candidate, latest | Agreement check | Access | Effort | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G1 | CBSL principal crops by province: paddy ×4, tea ×2, rubber, coconut (8) | nuuuwan, 2005–2021 | ESS 2026 Table 1.19, 2018–2025 | Paddy production 2021 exact in all 9 provinces; tea factories 2018–21 exact except Central 2020 (213 vs 214); rubber 2021 revised; coconut Western 2020 is 35 in nuuuwan, 351 in ESS | xlsx, stable URL | small | ADD |
| G2 | CBSL electricity sales by province (3) | nuuuwan, 1999–2021 | ESS 2026 Table 1.41, 2019–2025 | 2019–2021 units, revenue and accounts exact | xlsx, stable URL | small | ADD |
| G3 | CBSL water consumption by province (4) | nuuuwan, 2000–2021 | ESS 2026 Table 1.42, 2019–2025 | 2019–2021 exact | xlsx, stable URL | small | ADD |
| G4 | CBSL motor vehicles by province (4) | nuuuwan, 1999/2006–2021 | ESS 2026 Table 2.4, 2019–2025 | 2019–2020 exact; 2021 revised (Western motor cycles 811,222 → 774,831) | xlsx, stable URL | small | ADD |
| G5 | CBSL road km by province (7) | nuuuwan, 2000–2021 | ESS 2026 Table 2.3, 2018–2025 (no Class E) | 2019 exact; 2020 revised in 4 of 5 provinces checked; 2021 3 of 5 exact | xlsx, stable URL | small | ADD (6); Class E ended, KEEP |
| G6 | CBSL road km by district (6) | nuuuwan, 2008–2021 | ESS 2026 Table 2.2, 2022–2025 | No overlap (both xlsx editions start at 2022). Labels for 5 districts rotate between years and editions | xlsx, stable URL | medium | ADD with register entries |
| G7 | CBSL provincial council revenue and expenditure (15) | nuuuwan, 1999–2021 | ESS 2026 Table 5.8, 2020–2025 | 2020–2021 exact | xlsx, stable URL | small | ADD (14); the liquor licence fee series ends in 2011, KEEP |
| G8 | CBSL banks, branches and other outlets by district (7) | nuuuwan, 2008–2020 | CBSL "Distribution of Banking Outlets", 2008–Q2 2026 | Banks and branches 2018–20 exact for Jaffna and Ampara; Colombo branches 2018/19 revised; three 2018 outlet counts differ, one an apparent typo in ours | xlsx, date-stamped URL, 2 sheets | small | SWAP |
| G9 | CBSL mid-year population by province (1) | nuuuwan, 2009–2021 | ESS 2026 Table 3.21, 2014–2025 (already in the pipeline) | 2021 exact in all 9 provinces; 2014–2020 revised | already snapshotted | small | SWAP (2014 on) |
| G10 | Provincial GDP by sector (1) | data.gov.lk (DCS), 2006–2011 | ESS 2026 Table 1.11, 2016–2024 (1.12 for detailed industries, 2021–2024) | No overlapping years; different base years | xlsx, stable URL | small | ADD (new dataset) |
| G11 | Unemployment and labour force participation by district (2) | data.gov.lk (DCS LFS), 2009/2010–2014 | DCS LFS Annual Reports 2014–2025 | 2014 exact (Colombo 3.7%, 50.9%, 1,024,750; Kandy 5.0%, 49.5%) | PDF only | medium | ADD |
| G12 | Literacy by district (1) | data.gov.lk (Census 2012, age 15+), 2012 | LFS Annual Reports, age 10+, 2014–2025 | Different age base; not comparable | PDF only | small with G11, else medium | ADD (separate series) |
| G13 | Household expenditure by district (1) | data.gov.lk (HIES 2012/13), 2013 | HIES 2019 Final Results: 2016 and 2019 | 2012/13 exact against the HIES 2012/13 Final Results (Colombo 63,030; Kandy 41,442; Mullaitivu 20,581) | PDF only (454 KB) | small | ADD |
| G14 | Poverty by district (1) | CBSL ESS 2026 Table 2.13, 2012–2019 | Nothing newer. HIES 2025 Q1 bulletin is national only | ESS 2.13 is what we already read | n/a | n/a | KEEP |
| G15 | Crime by district (1) | data.gov.lk (Police), 2010–2012 | Police PDFs by police division (robots-blocked); DCS Abstract is national only | not checked | police.lk robots.txt `Disallow: /` | large | INVESTIGATE |
| G16 | Road accident casualties by district (1) | data.gov.lk (Police), 2011–2012 | None found; DCS Abstract Ch. 7 is national or Colombo city only | not checked | as G15 | large | INVESTIGATE |
| G17 | Hotel occupancy by district (1) | LDFLK (SLTDA Year in Review), 2019–2021 | SLTDA Year in Review 2025, Table 20/21: 2024 | not checked | PDF only | medium | ADD |

### National groups

| # | Group (datasets) | Our source, latest | Candidate, latest | Agreement check | Access | Effort | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| N1 | CBSL national series (120) | nuuuwan, mostly 2020–2022 | ESS 2026 chapter tables, mostly to 2025; CBSL financial-sector quarterly files to Q2 2026 | Railways, co-op rural banks and new registrations exact on overlap; two nuuuwan series are different measures | xlsx | large (medium per chapter) | ADD |
| N2 | ADB Key Indicators (34) | nuuuwan, 2000–2021 | ADB KIDB SDMX API v5, to 2024/2025 | nuuuwan labels shifted by one row (see N2 notes) | JSON/CSV API, free reuse with attribution | medium | SWAP |
| N3 | World Bank (22) | nuuuwan, various | World Bank API v2 | Identical values; World Bank itself stopped these indicators | JSON API, CC BY 4.0 | small | KEEP |
| N4 | IMF (3) | nuuuwan, 2013–2023 | IMF APIs | not checked | | | KEEP |
| N5 | DMT new registrations and vehicle population (2) | nuuuwan, 2007–2022 | ESS 2026 Table 2.5 (new registrations), 2013–2025 | 2019–2021 exact; nuuuwan 2022 is a partial year | xlsx | small | ADD (registrations) |
| N6 | SLTDA monthly arrivals (1) | nuuuwan, to 2023-12 | LDFLK "Tourist Arrivals by Month" (2019–2024, already in the catalogue); SLTDA monthly PDFs | not checked | | small | INVESTIGATE |
| N7 | LDFLK tourism tables split by a rename (6) | LDFLK, 2019 or 2020–2023 | The same LDFLK tables under their later names, to 2024 | Same columns | GitHub raw | small | KEEP (merge names) |
| N8 | LDFLK tourism earnings, remittances and SLBFE (14) | LDFLK, 2019–2023 | CBSL monthly tables (to Sep 2026); ESS 3.29–3.31, 4.12, 4.13 (to 2025) | Workers' remittances 2023: US$ 5,970 mn vs 5,969.559 mn (exact at published precision) | xlsx, date-stamped URLs | medium | ADD |
| N9 | LDFLK foreign ministry and immigration administration (13) | LDFLK, 2019–2023 | None found | | | | KEEP |

## Map groups: notes

### Common to all CBSL ESS tables (G1–G7, G9, G10)

- **URL:** `https://www.cbsl.gov.lk/sites/default/files/cbslweb_documents/statistics/sheets/ess_{edition}_table{N}_e.xlsx`. The 2026 and 2025 editions exist. The 2024 edition returned 404 (probed with Table 2.2), as population-sources.md found for Table 3.21. The chapter pages listing every table are `https://www.cbsl.gov.lk/en/statistics/economic-and-social-statistics/chapter-{1..8}`. `scripts/source-inventory/upstream-listings.json` (`cbslEss`) already holds all 174 table URLs of the 2026 edition.
- **Format:** one worksheet per workbook, so `readFirstSheet` in `scripts/pipeline/lib/xlsx.mjs` reads them as they are. Layouts vary by table: year blocks down the sheet (1.19, 2.2, 2.3, 2.4, 5.8) or years across the columns (1.41, 1.42).
- **Cell quirks a parser must handle:** footnote markers on years ("2024(a)", "2023(b)(c)", "Year 2024(b)", "End 2021(a)", "2022(e)") and on values ("381(a)", "1,622 (a)", "149,107(c)", "2,361(c)"); "-", "–", "..." and "n.a." for none or negligible.
- **Windows:** each edition carries a fixed recent window. A pipeline should keep nuuuwan for the years before the window, use the newest edition for years inside it, and record revisions. Editions revise: PGDP Western 2022 is 10,574,954.8 in the 2025 edition and 10,657,140.8 in the 2026 edition.
- **Access rules:** the CBSL firewall returns 403 unless the User-Agent starts with `Mozilla/5.0` (population-sources.md), and robots.txt asks for 10 seconds between requests. `population-cbsl` already probes for the newest edition; the same probe can serve a list of tables.
- **Licence:** none stated (src/data/source-notes.json, `cbsl-ess`).

### G1. Principal crops by province (Table 1.19)

- Candidate: `ess_2026_table1.19_e.xlsx`, 2018–2025: tea production and tea factories, rubber production, coconut production (plus the 2023 coconut census area and producer prices), and paddy production, net extent harvested and both yields. It covers all 8 stale datasets.
- Agreement: paddy production 2021 is exact in every province (Western 144.6, Eastern 1,297.6, North Central 1,302.0; total 5,149.6). Tea factories 2018–2021 are exact except Central 2020 (nuuuwan 213, ESS 214). Tea production 2018–2021 is exact for Central and Uva (Central 2021 95.1); Sabaragamuwa 2021 is 77 in ours and 76.8 in ESS (rounding). Rubber 2021 is revised in the 2026 edition: Sabaragamuwa 41.3 → 39.954, North Western 1.3 → 0.965; 2018–2020 match except Uva 2020 (2.5 vs 2.6). **Coconut Western 2020 is 35 in nuuuwan and 351 in ESS.** Ours looks like a dropped digit (2019: 436, 2021: 471). It is not in the quality register.
- The ESS row headings say "Production, MT mn" and "Net Extent Harvested, mn Ha.", but the values are thousands (5,149.6 thousand tonnes in 2021). Keep nuuuwan's `'000` scale.

### G2. Electricity sales by province (Table 1.41)

- Candidate: `ess_2026_table1.41_e.xlsx`, 2019–2025: units (GWh), revenue (Rs. mn) and consumer accounts, by sale type and province. The source is CEB.
- Agreement: 2019–2021 exact, for example Western units 4,648.94 / 4,497.13 / 4,982.94, Uva accounts 399,578 / 407,782 / 419,112, and Colombo City revenue 34,734.66 / 30,812.14 / 30,629.47.
- Structure: Colombo City is its own block, and "Western Province (a)" excludes it. "Transmission Bulk Supply to LECO" (1,641 GWh in 2025) is not provincial. Handle both as the current datasets do.
- Suspect 2022 accounts: Northern 486,950 (397,311 in 2021, 413,888 in 2023) and North Western 836,875 (903,808 and 933,584). About 70,000 accounts appear to have moved from North Western to Northern for one year. This is a register candidate.
- The CEB Statistical Digest and PUCSL publications, the primary sources, were not checked.

### G3. Water consumption by province (Table 1.42)

- Candidate: `ess_2026_table1.42_e.xlsx`, 2019–2025: number of consumers, quantity (m³ mn), revenue billed and revenue collected, by consumer type. The source is NWSDB.
- Agreement: exact for 2019–2021, for example Western consumers 1,062,489 / 1,103,344 / 1,171,808, Northern consumers 2021 37,090, North Western revenue billed 2020 1,062.6, Western revenue collected 2021 17,047.6.
- NWSDB's own reports were not checked.

### G4. Motor vehicles by province (Table 2.4)

- Candidate: `ess_2026_table2.4_e.xlsx`, 2019–2025: vehicles with valid revenue licences by category and province. The source is the Provincial Departments of Motor Traffic.
- Agreement: 2019–2020 exact (Western motor cycles 847,929 / 797,077; Western dual purpose 156,681 / 147,231; North Central land vehicles 11,599 / 12,235). 2021 is revised in both the 2025 and 2026 editions: Western motor cycles 811,222 → 774,831, Western dual purpose 151,169 → 143,244, Central dual purpose 42,048 → 41,548. Northern land vehicles 2021 match (18,564).
- Suspect cells, the same in both editions: North Central 2021 goods transport vehicles 0 and three-wheelers 477; North Western three-wheelers 790 in 2022 and 28,563 in 2023 (about 100,000 in other years). In the 2026 edition only, Northern "Others" 2024 is 18,387 (about 200 in other years). One stale dataset is affected: goods transport, North Central 2021. The others are register candidates for categories we do not ship.

### G5. Road kilometrage by province (Table 2.3)

- Candidate: `ess_2026_table2.3_e.xlsx`, 2018–2025: Classes A–D, expressways and total, by province. The source is the RDA and the provincial RDAs.
- Agreement, province totals: 2019 exact (Western 3,686, Northern 3,379, Eastern 2,332, North Western 4,074, Sabaragamuwa 3,860). 2020 revised: Western 3,690 → 3,608, Northern 3,379 → 3,393, Eastern 2,138 → 2,373 (our 2020 Eastern is a dip), North Western 4,074 → 4,104; Sabaragamuwa matches. 2021: Western 3,613, Northern 3,393 and Sabaragamuwa 3,880 match; Eastern 2,404 vs 2,399 and North Western 4,132 vs 4,139 differ.
- ESS gives Sabaragamuwa expressways 2020 as 2 km. The register withholds that region-year as a placeholder zero.
- Class C and D steps, likely reclassification: Sabaragamuwa Class C 1,252 (2021) → 1,583.14 (2022), Class D 1,407 → 1,069.83; Uva Class C 1,689 (2022) → 1,959.77 (2023). These are `note` candidates (level shift).
- Class E is not in ESS. In nuuuwan it is zero in every region from 2010 (North Western had 39 km in 2005), so the province Class E dataset (2002–2021) stays as a historical series.

### G6. Road kilometrage by district (Table 2.2)

- Candidate: `ess_2026_table2.2_e.xlsx`, 2022–2025. The 2025 edition covers 2022–2024. Neither edition overlaps nuuuwan (2008–2021), so an exact check is impossible. The next years are plausible: Colombo 866 (2021) → 867.6 (2022), Kandy 2,005 → 2,005.
- **The labels are unstable.** In the 2026 edition, the 2022 totals for Mannar, Mullaitivu and Vavuniya (610, 540, 622) are rotated relative to both nuuuwan 2016–2021 (Mannar 540, Mullaitivu 621–622, Vavuniya 609–610) and the same edition's 2023–2025 (539.63, 621.48, 610.31). Ampara's and Trincomalee's 2022 Class A and B values are swapped. The 2025 edition labels Ampara and Trincomalee for 2023–2024 the other way round from the 2026 edition: Ampara is 678.53 in one and 1,064.81 in the other. nuuuwan 2021 (Ampara 1,064, Trincomalee 679) agrees with the 2026 edition's 2023–2025. The 2025 edition's 2024 Eastern total (1,340.16) does not equal its districts.
- Jaffna and Kilinochchi publish Class A and B combined ("381(a)", "277(a)") and a combined total ("1,622 (a)"). This matches how nuuuwan has no Jaffna or Kilinochchi total.
- Plan: take the newest edition, map rows by the 2023–2025 pattern, and add register entries for 2022 (withhold the five districts, or relabel with a written note).

### G7. Provincial council revenue and expenditure (Table 5.8)

- Candidate: `ess_2026_table5.8_e.xlsx`, 2020–2025, Rs. mn. It has two sections: "Revenue and Expenditure" (receipts: central government grant, revenue, total; expenditure: recurrent, capital, total) and "Analysis of Revenue Collection" (turnover tax, excise duty on liquor, licence fees for vehicles and others, other, stamp duty, total).
- Agreement: 2020–2021 exact. Western total revenue 32,673 / 33,287; Western total receipts 70,759 / 81,126; Northern total expenditure 26,883 / 28,118; Uva stamp duty 1,010 / 914.
- "Licence fee – liquor" (nuuuwan 1999–2011) has no ESS row. The series ended, so KEEP it as historical.
- The register already holds 13 entries on these datasets (spikes, placeholder zeros, a copied row, level shifts) for years before 2014. Nothing in 2020–2021 conflicts with ESS.

### G8. Banks, branches and other banking outlets by district

- Candidate: "Distribution of Banking Outlets (2008 - Latest)", `https://www.cbsl.gov.lk/sites/default/files/cbslweb_documents/statistics/sheets/Table4.0_20260930_e.xlsx`, listed on `https://www.cbsl.gov.lk/en/statistics/statistical-tables/financial-sector`. Sheet "LCBs" holds licensed commercial banks and sheet "LSB" licensed specialised banks. Each has four column blocks: No. of Banks, Branches, Other Banking Outlets, Total. Columns are annual 2008–2021, then quarterly Q1 2022–Q2 2026 with year-end columns 2022–2025. The latest quarters are marked "(b) Revised" and "(c) Provisional".
- This is the series nuuuwan scraped. The district spellings match our CBSL aliases in `src/lib/regions.ts` (BATTICOLOA, MANNER, MULATIVU, MONARAGALA). The same page links an older "Annual Statistics (1998 to 2021)" file (`table4.00_20220309_e.xlsx`, not downloaded), whose 1998 start matches nuuuwan's national banking series.
- Agreement, LCBs: number of banks 2018–2020 exact for Colombo (26/26/24), Jaffna (15/14/14) and Ampara (12/12/12). Branches exact for Jaffna (127/128/128) and Ampara (100); Colombo revised 638 → 642 (2018) and 648 → 652 (2019), 2020 exact (647). Other outlets: Colombo 2019–2020 exact (316); 2018 differs for Colombo (265 vs 261), Ampara (147 vs 104) and Jaffna (141 vs 341; ours jumps 141 → 344 in 2019, so 141 looks like a typo). LSBs: banks in Colombo 2018–2020 exact (7/6/6). All banks = LCB + LSB: Colombo branches 2020 sum to 647 + 67 = 714, against our all-banks 715.
- Access: the file name carries a date (`_20260930_`), so a job must read the listing page for the current link. The LSB sheet is the second worksheet, so `xlsx.mjs` needs a sheet-by-name reader (small change).

### G9. Mid-year population by province

- Candidate: Table 3.21, already snapshotted daily as `public/data/snapshots/cbsl-mid-year-population.json` (2014–2025).
- Agreement: 2021 exact in all 9 provinces (Western 6,219, Northern 1,165, Uva 1,400). The 2026 edition revised 2014–2020: Western 2019 6,149 → 6,139, Uva 2019 1,376 → 1,389, Central 2019 2,766 → 2,770, Western 2014 5,934 → 5,936.
- The published Northern rows for 2019 and 2020 are wrong (528 and 532). The snapshot already records this under `sourceIssues`, and the denominators use district sums. Do the same here, and keep nuuuwan for 2009–2013.

### G10. Provincial GDP

- Ours: DCS province-wise GDP 2006–2011 at current prices (data.gov.lk). Our "Total" is the sum of agriculture, industry and services, which excludes taxes less subsidies.
- Candidate: `ess_2026_table1.11_e.xlsx`, 2016–2024: GDP at market prices (Rs. mn), shares, and agriculture, industry and services by province. 2016–2018 are on base year 2010 and 2019 on are on base 2015. 2022 is revised and 2023–2024 provisional. The table's own note says the three sectors do not add up to GDP. `ess_2026_table1.12_e.xlsx` breaks 2021–2024 into about 50 industries. The CBSL PGDP press releases (for example `https://www.cbsl.gov.lk/sites/default/files/cbslweb_documents/press/pr/press_20251222_pgdp_2024_e.pdf.pdf`) give the same figures as PDF.
- Agreement: no overlapping years, so not checked. As a consistency check, ESS 1.11's national 2021 total (17,612,370.4) equals KIDB `NGDP_XDC` 2021 (17,612,370).
- Ship it as a new dataset (base 2010/2015, market prices) rather than extending the 2006–2011 series. The 2012–2015 gap is published only in older ESS editions, which are PDF.

### G11. Unemployment and labour force participation by district

- Candidate: the DCS Labour Force Survey Annual Reports, one per year with district tables. The text tables are Table 5.3 (unemployment by district) and Table 3.5 (participation by sex and district); appendix Table 12 holds the district counts.
  - 2014–2018: `https://www.statistics.gov.lk/Resource/en/LabourForce/Annual_Reports/{year}.pdf`
  - 2019–2025: `https://www.statistics.gov.lk/Resource/en/LabourForce/Annual_Reports/LFS{year}.pdf`
  - Index page: `https://www.statistics.gov.lk/LabourForce/StaticalInformation/AnnualReports`
- Agreement: the 2014 report's appendix Table 12 matches ours exactly. Colombo: 3.7% unemployment, 50.9% participation, 1,024,750 participants. Kandy: 5.0%, 49.5%, 508,302. Kilinochchi: 7.6%, 45.8%, 36,579. Batticaloa: 3.9%, 43.8%. The 2025 report gives Colombo 3.0% and 49.1%, a high of 6.6% in Hambantota and a low of 0.6% in Trincomalee. Its national 3.9% matches ESS Table 3.27 (3.92).
- Caveats: the reports mark some district figures as high-CV ("treated with caution"). DCS re-weighted the 2011-onward series in July 2016 (ESS 3.27 footnote), so our 2011–2014 values, taken from pre-revision reports, may differ from the revised series. ESS publishes unemployment by age, education and sex only, not by district.
- Access: PDF only. `pdftotext -layout` scrambles the appendix tables in the 2025 report; the main-text tables extract cleanly. Plan on transcribing 11 years by hand with a checksum against the national total. The ADB and ILO databases are national only. The 2024 census (`census-2024-labour-force`) gives one census-based year.

### G12. Literacy by district

- Ours: Census 2012, population aged 15 and over (Colombo 95.5%).
- Candidate: LFS Annual Reports, literacy for the household population aged 10 and over (2025: Table 10.2; 2014: Table 9.2). Colombo is 97.1% in 2025. In the 2025 PDF the text layer is shifted by one row, so check the values against the report's figure.
- These are not comparable with ours or with `census-2024-literacy` (10+, "at least one language", Colombo 98.6%). Add the LFS series as its own dataset. Census 2012 literacy for 10+, which would line up with the 2024 census, was not checked.

### G13. Household expenditure by district

- Candidate: HIES 2019 Final Results, `https://www.statistics.gov.lk/Resource/en/IncomeAndExpenditure/HouseholdIncomeandExpenditureSurvey2019FinalResults.pdf` (454 KB). Table 07 gives mean and median monthly household expenditure for 2019 and 2016 by district (Colombo 108,893 and 90,670; Mullaitivu 34,181 and 32,576). Table 10 gives total, food and non-food for 2019 (Colombo 108,893, 27,870, 81,023).
- Agreement: our 2013 values equal Table 6 of the HIES 2012/13 Final Results (`.../HouseholdIncomeandExpenditureSurvey2012-2013FinalResults.pdf`): Colombo 63,030, Kandy 41,442, Mullaitivu 20,581. Read these PDFs with `pdftotext -raw`, because `-layout` shifts the district rows of Table 6 by one.
- The 2016 food and non-food split needs the HIES 2016 Final Results (not checked). The full-year HIES 2025 will give district estimates later (see G14).

### G14. Poverty by district

- We already read ESS 2026 Table 2.13 (HIES 2012/13, 2016, 2019; old and updated lines). No newer district figures exist. The HIES 2025 bulletin (`https://www.statistics.gov.lk/Resource/en/IncomeAndExpenditure/HIES2025bulletin.pdf`) covers January–March 2025, nationally and by sector only (headcount index 16%), and says the full-year sample will give district estimates. A World Bank report, seen only as a search snippet, says HIES 2025 results come out in 2027.
- Verdict: KEEP, and check again in 2027.

### G15 and G16. Crime and road accidents by district

- `https://www.police.lk/robots.txt` and `https://police.lk/robots.txt` both read `User-agent: *` / `Disallow: /`. No Police page or PDF was fetched. Search results show district or division PDFs exist, for example "Distribution of Grave Crimes FROM 01.01.2022 TO 31.12.2022" under `https://www.police.lk/wp-content/uploads/2024/11/`. Police publish by police division, which our build already maps to districts.
- DCS Statistical Abstract 2025: Table 13.13 (`https://www.statistics.gov.lk/abstract2025/CHAP13/13.13.pdf`) gives grave crimes by type for 2024, national only (39,320). Chapter 7 tables 7.4–7.7 cover road accidents nationally and for Colombo city only.
- data.gov.lk, where our files came from, still fails TLS verification (`SEC_E_CERT_EXPIRED`, 2026-11-25), so we could not look for newer uploads there.
- Verdict: INVESTIGATE. The routes are a person downloading the Police PDFs by hand (robots.txt does not cover a human), or a data request to Police Headquarters. Either needs a decision on the police-division-to-district mapping. No automated pipeline is possible under the current robots.txt.

### G17. Hotel occupancy by district

- Ours: LDFLK, transcribed from SLTDA "Year in Review" PDFs, 2019–2021. Its `metadata.json` cites `https://www.sltda.gov.lk/storage/common_media/new%20year%20in%20review%20Update%2020213611163389.pdf`.
- Candidate: SLTDA Year in Review 2025 (January–June 2025 edition), `https://www.sltda.gov.lk/storage/common_media/Year_In_Review_2025_final.pdf`, Table 20 (monthly occupancy by district, 2024) and Table 21 (average, 2024). It is provisional and covers 221 graded establishments (48% of registered), with 1 to 3 hotels in several districts (Vavuniya 1, Kurunegala 2, Polonnaruwa 2). In the PDF text, Table 21's values are offset by one row, so use Table 20's last column. The "updated" edition (`Year_in_Review_2025_Final_updated_Report_2026_04_02.pdf`) and the Annual Statistical Report 2024 contain no occupancy text.
- Not checked: the 2022 and 2023 district tables (Year in Review 2022 and 2024 editions), and our 2021 values against SLTDA.
- SLTDA robots.txt allows crawling. Effort is medium (PDF, one table a year). Mark small-sample districts on the map.

## National groups: notes

### N1. CBSL national series (120 datasets)

These come from the same ESS chapters. The ESS 2026 tables checked reach 2025 unless noted: 1.13 tea, 1.14 rubber, 1.15 coconut, 1.16 minor export crops, 1.17 paddy, 1.18 subsidiary food crops, 1.21 fish and livestock, 1.39 electricity, 1.42 water, 2.1 road network, 2.4 motor vehicles, 2.5 new registrations, 2.6 SLTB, 2.7 railways, 2.19 general education, 2.28 university education (2024), 2.41 postal, 2.42 telecommunication, 3.21 population, 3.23 vital statistics, 3.28 public sector employment, 3.29 foreign employment, 4.7 trade indices, 4.11 balance of payments, 4.13 tourism, 5.8 provincial councils, 7.12 co-op rural banks.

- Agreement: railway passenger-km 2020 = 2,481 + 1,424 = 3,905, ours 3,905.6; 2021 = 2,158, ours 2,158.2. Freight ton-km 2020 114 vs 114.4. Co-op rural banks, number of banks 2020–2022, exact (2,333 / 2,342 / 2,387). New registrations: see N5.
- Not the same measure: ours "Tea Production" 2020 is 21.94, against ESS 1.13's 278.9 mn kg; ours looks like a monthly figure. Ours "Fixed telephone lines" 2019 is 1,223,773, against ESS 2.42's 1,245 thousand wireline phones; that suggests a different source, probably TRCSL (not checked).
- The listed URL for ESS 2.37 (Health Services, `ess_2026_table2.37_e.xlsx`) returns 404.
- Banking, national: the financial-sector page now offers "Q1 2022 to Latest" quarterly files (`Table1.0_20260930_e.xlsx` soundness indicators, `Table2.0_...` assets and liabilities, `Table3.0_...` earnings). They replace "Annual Statistics (1998 to 2021)" (`table4.00_20220309_e.xlsx`), which our series appear to come from. Not downloaded or compared.
- National accounts on base years 2002 and 2010 are superseded by base 2015. KEEP them as historical: those series will not get newer years.
- Not checked: central government finance (5.1–5.6), payment data, the international investment position, the FIPI and IIP (DCS), the housing approval index, and access to facilities.
- The CBSL eResearch data library (`https://www.cbsl.lk/eresearch/`) is an ASP.NET form with view state, so it does not suit a pipeline. It was not queried.

### N2. ADB Key Indicators (34 datasets): swap to the KIDB API

- API: `https://kidb.adb.org/api/v5/sdmx/data/ADB,{dataflow}/A.{indicators}.SRI?format=sdmx-csv`. Indicator lists are at `https://kidb.adb.org/api/dataflow/indicators/{dataflow}` and dataflows at `https://kidb.adb.org/api/v5/sdmx/structure/dataflow/all/all/+`. The limit is 20 queries per minute. robots.txt allows crawling. Terms (`https://kidb.adb.org/terms`): free reuse, including commercial, with attribution to "Asian Development Bank: Key Indicators Database Online (https://kidb.adb.org). Accessed on [date]".
- Recency: `DF_NA` for Sri Lanka has 110 indicators to 2025 (`NGDP_XDC` 2000–2025). `DF_LFE` runs to 2024.
- **nuuuwan's ADB labels are shifted by one row**, matched value for value against KIDB for 2019:
  - "LABOR Employed Agriculture forestry and fishing" = 60.90, which is KIDB `LE_PE_NUM_B_PS`, mining and quarrying. KIDB agriculture is 2,071.94.
  - "Employed Mining and quarrying" = 1,504.31, which is KIDB `C`, manufacturing.
  - "Employed Manufacturing" = 693.20, which is KIDB `D`.
  - "Employed Construction" = 1,134.50, which is KIDB `G`, wholesale and retail.
  - "Employed Wholesale and retail trade" = 514.47, which is KIDB `I`, transportation.
  - "Labor force participation rate (Pct.) Male" = 34.47, which is KIDB `LPR_RATE_F_PS`, female. KIDB male is 72.98.
  - In national accounts, "GDP by industrial origin … Manufacturing" = 99,421, while KIDB manufacturing at current prices is 2,571,341. KIDB agriculture at current prices (1,154,539.6) equals ESS Table 1.11's national 2019 figure.
- KIDB's own codelist names `LE_PE_NUM_D_PS` "Electricity, gas, steam…; water supply…", but the value (693,000 employed) is the size of construction employment, and Sri Lanka has no `F` (construction) values. Check against the LFS before labelling.
- Effort: medium. Map the 34 groups to KIDB codes (about 10 dataflows). Purge or withhold the nuuuwan ADB groups until then, since their labels are wrong.

### N3. World Bank (22): KEEP

- The nuuuwan values equal the World Bank API (`https://api.worldbank.org/v2/country/LKA/indicator/{code}?format=json`, last updated 2026-11-11). Rail lines `IS.RRS.TOTL.KM` 2019: 1,562. Railway passenger-km `IS.RRS.PASG.KM` 2015: 7,407.39. Renewable electricity excluding hydro `EG.ELC.RNWX.KH` 2021: 1,354,220,000 kWh. Alcohol per capita `SH.ALC.PCAP.LI` 2020: 2.91. Air freight `IS.AIR.GOOD.MT.K1` 2023: 278.50.
- These indicators are stale because the World Bank stopped updating them: older emission series were replaced by EDGAR-based "Mt CO2e" series, Doing Business ended in 2019, and the child-labour survey is from 2009. Some have fresher national equivalents in ESS (railways in 2.7).

### N4. IMF (3): KEEP

- The series are research indices: capital-account openness by asset class to 2013, export diversification and quality to 2014, gender indices to 2013, and an AI Preparedness Index for 2023. They were not checked against the IMF's APIs.

### N5. DMT vehicles (2)

- New registrations: ESS 2026 Table 2.5, 2013–2025, in ESS categories (buses and coaches, private cars, motor cycles, three-wheelers, lorries, dual purpose, land vehicles). 2019–2021 exact (cars 38,232 / 21,021 / 3,495; motor cycles 284,301 / 151,634 / 8,011; buses 1,613 / 578 / 281). **Our 2022 is a partial year**: buses 210, motor cycles 3,358 and cars 690, against ESS 404, 9,060 and 1,489. ADD ESS, and flag our 2022.
- "Total vehicle population" (cumulative registrations, for example 4,831,077 motor cycles in 2022) has no ESS equivalent: ESS 2.4 counts vehicles with valid licences (3,073,338 motor cycles in 2022). The DMT website was not checked.

### N6. SLTDA monthly arrivals (1): INVESTIGATE

- LDFLK "Tourist Arrivals by Month" (2019–2024) is already in the catalogue and probably supersedes this series. Not compared. SLTDA's monthly reports are PDFs (`https://sltda.gov.lk/en/monthly-tourist-arrivals-reports-2024`). ESS 4.13 gives annual arrivals to 2025 (1,487,303 in 2023).

### N7. LDFLK tourism tables split by a rename (6): KEEP, merge names

Upstream renamed these files. The app treats each name as a separate dataset, so each 2019-only dataset is stale while its continuation is current.

| Stale dataset (years) | Continues as (years) | Columns |
| --- | --- | --- |
| Tourist Arrivals by Age Group (2019) | Tourist Arrivals by Age (2020, 2023, 2024) | `Age Group` → `Age`, `Percentage` |
| Tourist Arrivals by Gender (2019) | Tourist Arrivals by Sex (2020, 2023, 2024) | identical (`Sex`, `Percentage`) |
| Tourist Arrivals by Purpose of Visit (2019) | Tourist Arrivals by Purpose (2020, 2022–2024) | 2024 adds `Number of Visitors` |
| Tourist Arrivals by Country of Residence (2019) | Tourist Arrivals by Country (2020–2023) | identical (`Country of Residence`, `Arrivals`) |
| Tourist Arrivals by Country (2020–2023) | 2024 only in "Tourist Arrivals by Country and Month" | different shape |
| Tourist Attractions Revenue and Visitors (2019) | Location vs/Vs Revenue vs/Vs Visitors Count (2020, 2023, 2024) | identical (`Type`, `Place`, `Foreign Number`, …) |

The 2024 "Location Vs Revenue Vs Visitors Count" carries float noise (32645.0001) that needs rounding. The catalogue already merges other renames, such as "Accommodation Capacity by District" into "Accommodations by District" (2019–2024), so the same alias mechanism should cover these.

### N8. LDFLK tourism earnings, remittances and SLBFE (14): ADD

- CBSL external-sector tables (`https://www.cbsl.gov.lk/en/statistics/statistical-tables/external-sector`): `table2.14.1_20261030_e.xlsx` (earnings from tourism, monthly, January 2009 to latest), `table2.14.2_20261030_e.xlsx` (workers' remittances, monthly, January 2009 to September 2026) and `workers_remittance_inflows_by_country_quarterly_20261104.xlsx` (Q4 2022 to latest). All file names are date-stamped.
- Agreement: LDFLK "Workers Remittances" 2023 is US$ 5,970 mn, and CBSL table2.14.2 gives 5,969.559. The others were not checked.
- SLBFE registrations: ESS 3.29–3.31 (departures for foreign employment by country, skill level, age and gender) run to 2025. ESS 3.32 gives departures by district, province and gender for 2008–2025, which is also a district dataset; we ship LDFLK "SLBFE Registration by District" for 2020–2024. Registrations and departures may differ in definition (not checked). The SLBFE annual statistical report was not checked.
- Resort-region occupancy and capacity, and arrivals by port: SLTDA reports, PDF. Not checked.

### N9. LDFLK administration tables (13): KEEP

Cadre management, ministry and mission staff, complaints received and resolved, legal division performance, raids, fake passports, fraudulent visas, asylum seekers, refused entry, and local arrivals and departures. No other publisher was found. The search was not exhaustive.

## Data issues found during the checks

These are candidates for `src/data/data-quality.json`; none has been entered.

| Where | Issue | Evidence |
| --- | --- | --- |
| nuuuwan coconut production, Western 2020 | 35, apparently a dropped digit | ESS 1.19: 351; ours 2019 436, 2021 471 |
| nuuuwan LCB other banking outlets, 2018 | Jaffna 141 (then 344 in 2019), Ampara 147, Colombo 265 | CBSL Table 4.0: 341, 104, 261 |
| nuuuwan road km, Eastern 2020 and Ampara 2020 | 2,138 and 829, dips | ESS 2.3: Eastern 2020 2,373 |
| ESS 2.2 (2026 edition), 2022 | Mannar, Mullaitivu and Vavuniya rows rotated; Ampara and Trincomalee Class A/B swapped | against nuuuwan 2016–2021 and ESS 2023–2025 |
| ESS 2.2, 2025 vs 2026 edition | Ampara and Trincomalee 2023–2024 labelled oppositely; 2025 edition's 2024 Eastern total ≠ its districts | 678.53 vs 1,064.81; 1,340.16 |
| ESS 2.4, both editions | North Central 2021 goods transport 0 and three-wheelers 477; North Western three-wheelers 790 (2022) and 28,563 (2023) | neighbouring years about 12,000, 57,000 and 100,000 |
| ESS 2.4, 2026 edition | Northern "Others" 2024 = 18,387 | about 200 in other years |
| ESS 1.41, 2022 | Northern accounts 486,950 and North Western 836,875 | 2021: 397,311 and 903,808; 2023: 413,888 and 933,584 |
| ESS 2.3 | Sabaragamuwa Class C/D 2022 and Uva Class C 2023 step changes | likely reclassification: `note` |
| ESS 1.19 | Unit labels say "MT mn" and "mn Ha." for values in thousands | 5,149.6 = 5.15 mn tonnes |
| nuuuwan ADB, all groups checked | Labels shifted by one row | N2 |
| nuuuwan DMT new registrations, 2022 | Partial year | N5 |
| nuuuwan CBSL "Tea Production" | 21.94 in 2020 is not annual production | ESS 1.13: 278.9 mn kg |
| LDFLK 2024 Location Vs Revenue Vs Visitors Count | Float noise (.0001) | N7 |

## Not verified

- **Police (crime and road accidents):** robots.txt disallows all robots, so no Police page or PDF was fetched. Whether the Police publish district rather than division tables after 2012 is unknown.
- **data.gov.lk:** the TLS certificate is still expired, so we could not re-check our curated source files or look for newer uploads.
- **ESS history:** only the 2025 and 2026 editions exist as xlsx; the 2024 edition of Table 2.2 returned 404. There is therefore no overlap check for district road km (G6), district branches through ESS 7.8, or provincial GDP (G10). Older editions are whole-book PDFs and were not read.
- **ESS 2.37 Health Services:** the listed URL returns 404.
- **LFS reports 2015–2024:** the URLs answer with PDF content (HTTP 206), but only the 2014 and 2025 reports were read.
- **HIES 2016 food and non-food by district, and Census 2012 literacy for 10+:** not checked.
- **SLTDA district occupancy for 2022 and 2023, and our 2021 values against SLTDA:** not checked.
- **KIDB:** only `DF_NA` and `DF_LFE` were fetched. The other ADB groups (prices, money, government finance, external trade, debt, energy, BOP, reserves) were not mapped or compared. The `D` code label in KIDB's employment data is unresolved.
- **IMF series:** not compared with any IMF API.
- **Primary sources behind ESS tables:** CEB Statistical Digest and PUCSL (electricity), NWSDB (water), DMT (vehicles), RDA (roads) and SLBFE: not checked.
- **CBSL "Annual Statistics (1998 to 2021)" (`table4.00_20220309_e.xlsx`):** not downloaded. That it is nuuuwan's national banking source is inferred from its title and years.
- **CBSL financial-sector quarterly files (Table1.0–3.0):** not downloaded.
- **CBSL licence:** no licence is stated on the pages fetched, as before.
- **The HIES 2025 release date (2027):** seen only in a search snippet of a World Bank report, not read in the report itself.

## Working files

The downloads and helper scripts are in the session scratchpad, not in the repository (`C:\Users\sid\AppData\Local\Temp\claude\fb4a4749dd18b7ae\5e7ccdbb-6362-423f-8c36-b439ef37f3d4\scratchpad\`):

- `dl\ess2026\` holds 52 ESS 2026 workbooks and `dl\ess2025\` holds 8 ESS 2025 workbooks.
- `dl\cbsl-fin\` holds `Table4.0_20260930_e.xlsx` and `table2.14.2_20261030_e.xlsx`.
- `dl\dcs\` holds the LFS 2014 and 2025 reports and the HIES 2012/13, 2019 and 2025 PDFs.
- `dl\sltda\` holds the Year in Review 2025 (two editions) and the Annual Statistical Report 2024.
- `dl\adb\` holds the KIDB CSV and JSON responses, and `dl\wb\` the World Bank API responses.
- `tools\xdump.mjs` dumps every sheet of an xlsx using the repository's `unzip`. `tools\nu.mjs` looks up nuuuwan snapshot series. `tools\years.mjs` lists each workbook's year span.
