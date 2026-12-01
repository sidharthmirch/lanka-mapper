# Lanka Mapper

Lanka Mapper puts Sri Lanka's open district and provincial statistics on a map, in time-series plots
and in tables. All views share one state (dataset, metric, year, region), which is mirrored to the URL.
Totals are mapped as rates, class breaks stay fixed across years, and suspect upstream values are
marked or withheld with the reason shown.

It is a static Next.js 14 export, deployed to GitHub Pages. Data is snapshotted in `public/data` and
refreshed by a scheduled workflow.

## Data sources

| Source | What it provides | Licence |
| --- | --- | --- |
| [LDFLK datasets](https://github.com/LDFLK/datasets) ([site](https://ldflk.github.io/datasets/)) | Open datasets from the Lanka Data Foundation | Apache-2.0 ([LICENSE](https://github.com/LDFLK/datasets/blob/main/LICENSE)) |
| [nuuuwan/lanka_data_timeseries](https://github.com/nuuuwan/lanka_data_timeseries) ([Lanka Data Search](https://nuuuwan.github.io/lanka_data_search/)) | Consolidated Sri Lankan time series | See the repository |
| [data.gov.lk](https://data.gov.lk/) and CBSL | Curated district and provincial census, labour, poverty, crime and population tables | Not specified by the publisher; cited as the source |

The Sources tab in the app lists the upstream agencies behind each dataset. Population denominators
are documented in [docs/data/population-sources.md](docs/data/population-sources.md).

## Running it

```sh
npm ci
npm run dev        # development server on http://localhost:3000
npm run build      # static export to out/
npm start          # serve out/ on port 3000 (needs python3)
```

## Checks

```sh
npx tsc --noEmit
npm test                    # vitest unit tests
npm run lint
npm run validate            # offline data checks; also run before every deploy
npm run validate:upstream   # checks against upstream sources (run daily in data-refresh.yml)
npm run validate:catalog    # naming and search rules over the whole catalogue (daily; warns on deploy)
npx playwright test         # end-to-end specs in tests/; set PLAYWRIGHT_BASE_URL for a running server
```

## Refreshing data

Scheduled pipelines (CEB generation, the two catalogs and CBSL population) run through
`scripts/pipeline/refresh.sh` and write `public/data/pipeline-status.json`. See
[scripts/pipeline/README.md](scripts/pipeline/README.md).

- `npm run build-denominators`: rebuild `src/data/denominators.json` after a new CBSL edition.
- `npm run build-provinces`: rebuild the province GeoJSON from the districts.
- `npm run review:datasets`: review map decisions for new or changed datasets.
- `npm run audit:data`: audit upstream data quality.

## Documentation

- [PRODUCT.md](PRODUCT.md): who the app is for and what it must do.
- [AGENTS.md](AGENTS.md): working notes and owner preferences.
- [docs/cartography/axis-maps-digest.md](docs/cartography/axis-maps-digest.md): cartography rules (R ids).
- [docs/cartography/map-decisions.md](docs/cartography/map-decisions.md): how each dataset is mapped.
- [docs/design/dsci320-principles.md](docs/design/dsci320-principles.md): chart and table rules (D ids).
- [docs/design/colour.md](docs/design/colour.md): shell colours and data palettes.
- [docs/comparison-viewer.md](docs/comparison-viewer.md): the region comparison model.
- [scripts/pipeline/README.md](scripts/pipeline/README.md): data pipelines and freshness.
