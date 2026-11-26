# River and river-basin sources

The map's two hydrography reference layers and where they come from:

| File | Built by | Source |
|---|---|---|
| `public/data/sri-lanka-rivers.geojson` | `scripts/build-rivers-geojson.mjs` | Survey Department of Sri Lanka 1:250,000 hydrography (RapidSL), rebuilt into named main stems |
| `public/data/sri-lanka-basins.geojson` | `scripts/build-basins-geojson.mjs` | HydroSHEDS HydroBASINS v1c level 12, dissolved to one polygon per river basin, named with the Irrigation Department's official basin names |

Build the basins first: the rivers script reads basin names and outlines from the basins file.

Reviewed 2026-11-25.

## Attribution to display

Show this line in the UI wherever the layers are credited (Sources tab, map credits):

> Rivers: Survey Department of Sri Lanka (1:250,000). River basins: HydroSHEDS/HydroBASINS © World Wildlife Fund, Inc.; basin names: Irrigation Department of Sri Lanka.

The HydroSHEDS v1 licence (Exhibit B) also requires this statement in the product's documentation or metadata. It can live on the Sources tab or in this repository's docs, as long as it ships with the app:

> This product (lanka-mapper) incorporates data from the HydroSHEDS version 1 database which is © World Wildlife Fund, Inc. (2006-2022) and has been used herein under license. WWF has not evaluated the data as altered and incorporated within lanka-mapper, and therefore gives no warranty regarding its accuracy, completeness, currency or suitability for any particular purpose. Portions of the HydroSHEDS v1 database incorporate data which are the intellectual property rights of © USGS (2006-2008), NASA (2000-2005), ESRI (1992-1998), CIAT (2004-2006), UNEP-WCMC (1993), WWF (2004), Commonwealth of Australia (2007), and Her Royal Majesty and the British Crown and are used under license. The HydroSHEDS v1 database and more information are available at https://www.hydrosheds.org.

Citation requested for HydroBASINS: Lehner, B., Grill, G. (2013): Global river hydrography and network routing: baseline data and new approaches to study the world's large river systems. *Hydrological Processes*, 27(15): 2171–2186.

OpenStreetMap was used only as a positional reference to measure the other sources. No OSM data ships in either file, so no ODbL credit is needed for these layers.

## Rivers

### Sources compared

Positional fit is measured against OpenStreetMap, which is where people expect a river to be. We sampled every 250 m along the OSM `waterway=river` ways named after one of the 23 tier-1 rivers (2,209 km) and measured the distance to the nearest line of each source. Lower is better.

| Source | Fit to OSM main stems (median / 90th pct) | Names | Main stems identifiable | Licence and attribution | Size |
|---|---|---|---|---|---|
| **Survey Department 1:250k (RapidSL), via HDX / nuuuwan/rivers_lk (chosen)** | **115 m / 312 m**; after the Kandawala→WGS84 shift the median offset vector is (0 m, −15 m), so there is no systematic shift | 79 names on rivers and canals, but smeared: every reach in a sub-network carries the main river's name (1,427 km of channel say "Mahaweli Ganga", against a river about 335 km long) | No attribute, but the network is cleanly noded (4,199 river reaches, every confluence an exact shared vertex), so stems can be traced | HDX licence "Other": legacy HumanitarianResponse.info terms; proprietary rights belong to the Survey Department of Sri Lanka. Credit the Survey Department | 5.8 MB shapefile / 30 MB GeoJSON |
| OpenStreetMap `waterway=river` (Overpass, one bounding-box query; mirror snapshot 2026-07-24) | Reference (0 m) | 7,817 km of river in the box; 4,193 km named, under 173 spellings (Kaluganga / Kalu Ganga, Galoya / Gal Oya, "Krindi Oya", "Walawe River") | Only 10 `type=waterway` relations; Mahaweli is complete (327 km), the rest are partial. Several main stems have long unnamed gaps (Maha Oya: 28 km named) | ODbL 1.0: "© OpenStreetMap contributors", and a derived database must be offered under ODbL | 7.5 MB Overpass JSON |
| HydroRIVERS v1.0 (the overlay before the Survey Department layer) | 255 m / 1,142 m; 32% of the OSM main-stem length had no line within 3 km in the order ≥ 4 subset we shipped | None | Yes (`MAIN_RIV`, `ORD_CLAS`, `ORD_STRA`) | HydroSHEDS v1 licence (attribution; no stand-alone redistribution) | 90.5 MB Asia zip |
| Irrigation Department "rivers" (ArcGIS Online, owner `irrigationgis`, item `84beba06d4974b9b958a0f612c5f6365`) | 216 m / 992 m | None (DEM-derived stream segments: `GRID_CODE`, `FROM_NODE`, `TO_NODE`) | No | No licence stated | 1.1 MB zip |

Not pursued: Global Map Sri Lanka rivers (same agency, 1:1M, four times coarser than the 1:250k layer); the UKCEH stream networks (Mundeni Aru, Maduru Oya and Miyangolla Ela only).

**Choice: the Survey Department 1:250k layer.** It sits closest to OSM of the non-OSM sources, it is the only one besides OSM with names, and its clean topology lets the script recover main stems and undo the name smearing. OSM fits best by definition, but its names are inconsistent, main stems are fragmented, and shipping it would put the file under ODbL share-alike. HydroRIVERS and the Irrigation Department streams are DEM-derived: 2–3 times further off, with no names.

The shipped layer, after simplification and routing through reservoirs, measures 135 m / 444 m against OSM main stems.

### How the layer is built

1. Graph of the CODE 1 reaches (rivers and streams). CODE 2 canals and CODE 3–12 standing water (tanks, lagoons, lakes, villus, salterns) are not drawn. Each reach belongs to the basin holding its midpoint; where reaches of two basins meet more than 4 km inland, the node is split, because a few 1:250k streams run across watersheds (the Kelani headwaters touch Walawe's).
2. Mouths: dangling ends within 1 km of the coast, or touching a lagoon or coastal lake that reaches the coast.
3. Reservoirs: the 1:250k centrelines stop at every tank shore (Victoria, Randenigala, Senanayake Samudra, Udawalawe…). A cut-off piece is joined to the downstream network's exit from the same tank, along a path routed through the tank and away from its shores. 217 such joins.
4. Flow direction from a shortest-path tree rooted at the mouths; channel length upstream of every node.
5. Main stems: from each mouth, go upstream along the branch with the most channel above it, unless a branch carries the stem's own name and at least a quarter of that channel (so the Mahaweli does not turn up the Amban Ganga). Every side branch starts its own stem, recursively. Each stem is one LineString, drawn source → mouth.
6. Names: the main stem of each named basin's largest river system takes the official basin name (basins named after a lake or tank, such as Bolgoda Lake, do not). Any other stem takes the Survey Department name covering at least 30% of it, unless that name is its basin's, an ancestor's, or held by a longer stem within 20 km. Those are signs of smearing. Spellings follow the Irrigation Department (Nilwala Gannga → Nilwala Ganga, Welawe → Walawe, Kambukkan → Kumbukkan, Malwatu Oya / Aruvi Aru → Malwathu Oya).

### Which rivers are drawn

| Tier | Count | What | Why |
|---|---|---|---|
| 1 | 23 | Main stems of the 21 basins over ~800 km², plus Amban Ganga (Moragahakanda and Kalu Ganga reservoirs) and Uma Oya (Uma Oya scheme, Rantembe), which feed the big Mahaweli schemes | The rivers people know; label first, heaviest line |
| 2 | 64 | Every other named river: main stems of the smaller named basins and tributaries with their own name (Badulu Oya, Ulhitiya Oya, Wey Ganga, Kuda Ganga, Maskeliya Oya, Heda Oya…) | Named, so worth a label at closer zoom |
| 3 | 161 | Unnamed channels at least 6 km long with at least 20 km of channel upstream of their mouth | Gives the drainage pattern at zoom 9+ without the noise; can be hidden at low zoom |

Headwater channels with less than 20 km of channel above them are dropped. Drawn at one weight, they were what made the old 3,098-line overlay read as noise. Totals: 2,662 km at tier 1, 2,319 km at tier 2, 3,632 km at tier 3.

Tier-1 rivers, with the basin each drains to (official Irrigation Department basin number) and the basin match:

| River | Basin (no.) | Traced length (km) | Basin km², ours / official | Basin IoU |
|---|---|---|---|---|
| Mahaweli Ganga | Mahaweli Ganga (60) | 315.1 | 10,161 / 10,266 | 0.97 |
| Malwathu Oya | Malwathu Oya (90, "Aruvi Aru") | 157.9 | 3,345 / 3,291 | 0.95 |
| Kala Oya | Kala Oya (93) | 142.2 | 2,873 / 2,526 | 0.86 |
| Deduru Oya | Deduru Oya (99) | 138.5 | 3,473 / 2,622 | 0.75 |
| Yan Oya | Yan Oya (67) | 134.7 | 1,661 / 1,518 | 0.88 |
| Maduru Oya | Maduru Oya (54) | 134.6 | 1,741 / 1,439 | 0.80 |
| Kelani Ganga | Kelani Ganga (1) | 127.8 | 2,325 / 2,340 | 0.96 |
| Maha Oya | Maha Oya (102) | 123.5 | 1,516 / 1,470 | 0.92 |
| Walawe Ganga | Walawe Ganga (18) | 119.4 | 2,513 / 2,424 | 0.94 |
| Amban Ganga | Mahaweli Ganga (60) | 116.5 | tributary | |
| Kumbukkan Oya | Kumbukkan Oya (31) | 112.6 | 1,229 / 1,227 | 0.94 |
| Kirindi Oya | Kirindi Oya (22) | 111.4 | 1,183 / 1,156 | 0.95 |
| Menik Ganga | Menik Ganga (26) | 110.1 | 1,402 / 1,301 | 0.90 |
| Gal Oya | Gal Oya (44) | 108.0 | 1,722 / 1,911 | 0.85 |
| Gin Ganga | Gin Ganga (9) | 105.9 | 928 / 915 | 0.91 |
| Mi Oya | Mi Oya (95) | 101.2 | 1,504 / 1,555 | 0.94 |
| Kalu Ganga | Kalu Ganga (3) | 99.6 | 2,942 / 2,839 | 0.90 |
| Mundeni Aru | Mundeni Aru (52) | 75.6 | 1,338 / 1,373 | 0.87 |
| Nilwala Ganga | Nilwala Ganga (12) | 75.6 | 1,041 / 1,043 | 0.93 |
| Uma Oya | Mahaweli Ganga (60) | 71.4 | tributary | |
| Ma Oya | Ma Oya (69) | 63.1 | 1,130 / 1,042 | 0.88 |
| Modaragam Aru | Modaragam Aru (92) | 62.6 | 999 / 1,001 | 0.95 |
| Attanagalu Oya | Attanagalu Oya (103) | 54.3 | 778 / 811 | 0.86 |

Traced lengths run shorter than commonly quoted figures (Mahaweli 315 vs 335 km, Kelani 128 vs 145 km, Kalu 100 vs 129 km). A 1:250k line straightens meanders, and the stem follows the network's largest branch, not always the traditional source.

## River basins

### Sources compared

| Source | Basins | Names | Licence | Verdict |
|---|---|---|---|---|
| Irrigation Department `river_basins` (ArcGIS Online, owner `irrigationgis`; feature service item `c244894ca3f64fac9170ad8ac5d7850f`, shapefile + KMZ item `91debf347c9745cbaf2be5ba11b792a7`) | The official 103 basins, numbered 1 (Kelani Ganga) to 103 (Attanagalu Oya), plus 14 coastal inter-basin groups (201–214). Raster-derived outlines (~90 m steps) | Official names, numbers, areas | **None stated.** Publicly shared, but not openly licensed | Best content; used for **names only**. `BASIN_GEOMETRY=irrigation` ships its polygons instead (tested: 117 features, 143 KB). Use it only with the department's permission |
| **HydroBASINS v1c level 12, dissolved by `MAIN_BAS` (chosen geometry)** | 131 river basins; Mahaweli is one 10,161 km² unit | None; official names transferred by overlap (55 of 103) | HydroSHEDS v1 License Agreement: free for commercial and non-commercial use, distribution only inside a derivative product, Exhibit B attribution | Shipped |
| HydroBASINS level 08, as shipped before | 80 Pfafstetter units; the Mahaweli basin split into several | Named after the smeared river name inside each, so the largest unit was "Pannela Oya" | as above | Replaced |
| HDX, data.gov.lk, IWMI, Survey Department, GitHub | HDX has no Sri Lankan basin dataset (CKAN search). data.gov.lk: none found, and its catalogue API did not answer. IWMI: no downloadable basin layer found (its Water Information System for Sri Lanka is a web portal). The Columbia IRI "Sri_Lanka_Sub_Catchments" layer (77 units) needs a login. UKCEH covers 3 basins. GitHub: `nuuuwan/lk_irrigation` holds gauge readings with basin names but no polygons; `nuuuwan/lk_rivers` holds HydroRIVERS extracts | | | Nothing open with official names |

**Why level 12 dissolved by `MAIN_BAS`:** `MAIN_BAS` is the ID of the sea outlet a unit drains to, and it is the same at every Pfafstetter level. Dissolving on it gives true river basins (all land draining to one mouth), however many units a level splits them into. Level 12 is the finest level, so it resolves the most small coastal basins before HydroBASINS lumps them into coastal units.

**Naming:** each official basin goes to the HydroBASINS basin it overlaps best, one to one, when the intersection-over-union is at least 0.55. All 21 basins over ~800 km² match (IoU 0.75–0.97). Two spellings are adjusted: Aruvi Aru → Malwathu Oya (basin 90; Aruvi Aru is the Tamil name of its lower course) and Telwatta Ganaga → Telwatta Ganga. The 76 unmatched units are named "Coastal drainage" with `named: false`. They are lumped coastal strips or islands, so do not label them.

**Known differences from the official set:** HydroBASINS merges Karambalan Oya (100) and Rathambala Oya (98) into Deduru Oya (3,473 vs 2,622 km²) and over-extends Kala Oya and Maduru Oya. 48 small official basins have no polygon of their own: Rathambala Oya, Karagan Oya, Sinimodera Oya, Bagura Oya, Helawe Ara, Pannela Oya, Tandiadi Ara, Koggala Lake, Telwatta Ganga, Ratgama Lake, Ambalam Oya, Mahasilawa Oya, Mandipattu Aru, Karambalan Oya, Namakada Ara, Kangikadichi Ara, Girikula Ara, Saymena Ara, Butawa Oya, Pathanthe Aru, Bambawe Ara, Rufus Kulam Aru, Thumpankeni Tank, Vett Ara, Madurankli Aru, Kalagamu Oya, Madu Ganga, Madampe Lake, Katupila Ara, Makarachchi Aru, Mandan Aru, Paladi Aru, Pullakutti Aru, Miyangolle Ela, Kirimechchi Odai, Bodigoda Aru, Kunchikumban Aru, Mee Oya, Churiyan Aru, Chavar Aru, Kodalikkallu Aru, Maruthaipilly Aru, Toravil Aru, Piramenthal Aru, Kalavalappu Aru, Mandekal Aru, Pallawarayankaddu Aru and Moongil Aru.

Basins are clipped to the app's own coastline (`sri-lanka-provinces.geojson`), so their outline meets the choropleth's coast. They are simplified on shared arcs (Douglas–Peucker, 0.004°), so neighbouring basins stay gap-free and draw one boundary, not two.

## Output schemas

`sri-lanka-rivers.geojson`: LineString features ordered tier 3, 2, 1 (major rivers draw on top), each

```
{ name: string | null, tier: 1 | 2 | 3, lengthKm: number, basin: string | null }
```

`name` is null exactly when `tier` is 3. `basin` is the `name` of a `named` basin in the basins file, or null for rivers in coastal drainage units. `lengthKm` is the traced length before simplification. 248 features, 200 KB.

`sri-lanka-basins.geojson`: Polygon or MultiPolygon features ordered largest first, each

```
{ name: string, areaKm2: number, named: boolean, rank: number, labelLon: number, labelLat: number }
```

`rank` 1 is the largest. (`labelLon`, `labelLat`) is the pole of inaccessibility of the largest part, so it always lies inside the polygon. The build warns if not. 131 features (55 named), 105 KB.

## Rebuilding

```sh
# Rivers source (Survey Department via nuuuwan/rivers_lk; the same file as
# https://data.humdata.org/dataset/cb9f7ddd-4379-4f0e-a809-93ff7f24a25d/resource/dc6a9a3a-ad4d-4fe1-8266-da4daf758e4e/download/lka_rapidsl_rvr_250k_sdlka.zip)
git clone --depth 1 https://github.com/nuuuwan/rivers_lk /tmp/rivers_lk

# HydroBASINS level 12, Asia (80 MB)
curl -sLO https://data.hydrosheds.org/file/HydroBASINS/standard/hybas_as_lev12_v1c.zip
unzip -o hybas_as_lev12_v1c.zip -d /tmp/hybas_lev12

# Irrigation Department river basins (names; shapefile zip containing River_Basins.kmz)
curl -sL -o /tmp/id_basins.zip https://www.arcgis.com/sharing/rest/content/items/91debf347c9745cbaf2be5ba11b792a7/data
unzip -o /tmp/id_basins.zip -d /tmp/id_basins && unzip -o /tmp/id_basins/River_Basins.kmz -d /tmp/id_basins/kml

node scripts/build-basins-geojson.mjs /tmp/hybas_lev12/hybas_as_lev12_v1c.shp /tmp/id_basins/kml/doc.kml
node scripts/build-rivers-geojson.mjs /tmp/rivers_lk/data/hdx/lka_rapidsl_rvr_250k_sdlka.geo.json
```

Both scripts are deterministic, so re-running on the same inputs reproduces the files. Tunables are environment variables, documented at the top of each script: `T3_MIN_ACC_KM`, `MIN_IOU`, `SIMPLIFY_TOL` and others.

The OSM comparison used one Overpass query: `waterway=river` ways, plus the ways of `type=waterway` river relations, in the bounding box 5.85,79.5,9.9,81.95. Run it against `overpass.private.coffee`, because `overpass-api.de` was at capacity and the `kumi.systems` area query came back clipped.

## Open questions

- **Survey Department licence.** HDX lists it as "Other", pointing to the legacy HumanitarianResponse.info terms, which could not be retrieved; HDX itself accepts only data that permits reuse. This is the same position the app has been in since it adopted this layer.
- **HydroBASINS redistribution.** The HydroSHEDS v1 licence forbids distributing the data "as a stand-alone product". The basins GeoJSON is served as part of the app, as the previous level-08 file was. The HydroSHEDS v2 product page states CC BY 4.0; a v2 basin layer, when one covers Sri Lanka, would remove this constraint.
- **Official basin geometry.** Shipping the Irrigation Department's own 103 polygons would need the department's permission. It would also fix the Deduru / Karambalan merge and give all 103 basins.
- Rekawa Oya basin has no traced main stem.
- Two same-named rivers less than 20 km apart keep only the longer name, so a few genuine repeats of generic names (Kuda Oya, "small river") lose their label.
