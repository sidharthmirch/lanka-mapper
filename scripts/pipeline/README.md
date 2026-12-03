# Data pipelines

Scheduled jobs that keep lanka-mapper's baked data fresh and say honestly when it is not.

| Job id | Output | Upstream | Schedule | Stale when |
| --- | --- | --- | --- | --- |
| `ceb-generation` | `public/data/ceb-generation.json` | `edlcare.edl.lk/api/gensum/load-curve` | every 3 h | CEB data (`dataAsOf`) older than 36 h |
| `catalog-nuuuwan` | `public/data/snapshots/nuuuwan-all.json` | `nuuuwan/lanka_data_timeseries@data:all.json` | daily 01:23 UTC | no successful check for 72 h |
| `catalog-ldflk` | `public/data/snapshots/ldflk-tree.json` | `LDFLK/datasets@main` git tree | daily 01:23 UTC | no successful check for 72 h |
| `population-cbsl` | `public/data/snapshots/cbsl-mid-year-population.json` | CBSL ESS Table 3.21 xlsx (newest edition) | daily 01:23 UTC | no successful check for 72 h |

Every run writes `public/data/pipeline-status.json` (`PipelineStatus` in `src/types/index.ts`). The UI should read it rather than call anything "live", and should treat a job as stale once its `dataAsOf` (CEB) or `lastSuccessAt` (catalogs) passes the threshold above, even when the file says `ok`: if the scheduler dies, nothing is left to rewrite the file.

## How a run works

`refresh.sh [all|ceb|catalogs]` is the only entry point, on every host:

1. It skips the run if the tree is dirty, HEAD is not `main`, or `main` has unpushed commits that aren't its own. It then fast-forwards (`--ff-only`) to `origin/main`.
2. It runs the jobs. Each job validates what it fetched *before* replacing anything. On failure it records `failed` plus a message in the status file and keeps the last good file.
3. `status.mjs reevaluate` flips jobs that weren't run to `stale` once they pass their threshold.
4. **Gate:** `validate.mjs` checks every pipeline file: schema, CEB plausibility (300–4,500 MW, shares sum to ~100%, no NaN), and that each snapshot's sha256 matches its manifest entry. If the gate fails, the files are restored and nothing is committed.
5. It commits only if something changed (`chore(data): refresh pipeline data`, no skip marker) and pushes. If the push is rejected, it drops its own commit and redoes the run on the new tip. It never force-pushes.

The population snapshot feeds `src/data/denominators.json`, which the pipeline does not rebuild, because that needs `npm ci`. When a new CBSL edition lands, `npm run validate` warns until someone runs `npm run build-denominators` (docs/data/population-sources.md).

Unchanged data never churns git. nuuuwan's `data` branch commits about twice an hour, but almost all of those commits only touch `update.log` or the timestamps in `summary.json`. `all.json` changes a few times a week, and some of those changes only reorder rows (80 CBSL series appear twice, as an annual and a quarterly table). The snapshot sorts rows into a fixed order (`lib/nuuuwan.mjs`), so a reordering writes identical bytes. Replaying 21 Oct–21 Nov 2026, 15 upstream changes would have given 15 snapshot commits before this and give 9 now, all of them carrying new or revised values. Status timestamps for an unchanged verdict are refreshed at most every 20 h, which works as a heartbeat. In practice that's one or two commits, and deploys, a day.

**Trigger chain to deploy:** On GitHub, `data-refresh.yml` pushes with `GITHUB_TOKEN`, which never fires `on: push`. Its `deploy` job therefore calls `nextjs.yml` through `workflow_call`, passing the pushed SHA. From a VPS or Mac, the push uses a deploy key, so `nextjs.yml` runs on `push` as normal. `nextjs.yml` runs `validate.mjs` before every build.

**Failure signal:** A failed job turns the workflow run red, and GitHub emails the owner, when the failure is new and then once a day while it persists. A script error (git, gate, push) turns it red every time.

## Run it by hand

```bash
node scripts/build-ceb-generation.mjs          # CEB only, no git
node scripts/pipeline/snapshot-catalogs.mjs    # catalogs only, no git
node scripts/pipeline/snapshot-population.mjs  # CBSL mid-year population only, no git
node scripts/pipeline/validate.mjs             # the gate
node scripts/pipeline/status.mjs print         # what the UI will see
node --test "scripts/pipeline/test/*.test.mjs"  # unit tests (no npm install needed)
LANKA_MAPPER_PUSH=0 scripts/pipeline/refresh.sh all   # full run, commit locally, no push
```

Only Node 18 or later and git are needed. The scripts use Node built-ins, so there's no `npm ci`.

## Hosts

**Default: GitHub Actions** (`.github/workflows/data-refresh.yml`). Non-Sri-Lanka IPs got real CEB data in November 2026: from a Canadian residential line (Cloudflare edge YVR) and a US datacenter fetcher. This is why GitHub-hosted runners are the primary host. If GitHub's IPs turn out to be blocked, the CEB job records a `failed` status with the reason (for example "returned no rows for the last 4 days (geo-filtered response ...)" or "HTTP 403 (HTML block or bot-challenge page)"). The catalogs keep working, and you move CEB to a Sri Lanka VPS:

**Update, December 2026:** GitHub's runners now get HTTP 403 from both edlcare.edl.lk (Cloudflare bot challenge, edges MSP, IAD and LAX) and cbsl.gov.lk (11-byte text/plain 403 where other hosts get 404 or the file). A residential line still gets both. Run `ceb,population` on a VPS or the macOS LaunchAgent below, and set `SKIP_PIPELINE_JOBS=ceb,population`. The population probe treats a failure on an edition newer than the held one as "not published yet" (`findNewestEdition` in `lib/population.mjs`), so only the held edition being unreachable fails the job.

### VPS with a systemd timer (recommended, about 5 minutes)

```bash
# On the VPS (Debian/Ubuntu), as root:
apt-get install -y git nodejs        # any Node >= 18
useradd -m lanka && install -d -o lanka /srv/lanka-mapper
sudo -u lanka ssh-keygen -t ed25519 -N '' -f /home/lanka/.ssh/id_ed25519
cat /home/lanka/.ssh/id_ed25519.pub   # GitHub repo > Settings > Deploy keys > Add, tick "Allow write access"
sudo -u lanka git clone git@github.com:sidharthmirch/lanka-mapper.git /srv/lanka-mapper
sudo -u lanka git -C /srv/lanka-mapper config user.name "lanka-mapper pipeline"
sudo -u lanka git -C /srv/lanka-mapper config user.email "lanka-mapper-pipeline@users.noreply.github.com"
sudo -u lanka LANKA_MAPPER_PUSH=0 /srv/lanka-mapper/scripts/pipeline/refresh.sh ceb   # dry run: must print "job ceb: ok"
cp /srv/lanka-mapper/scripts/pipeline/systemd/lanka-mapper-refresh.* /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now lanka-mapper-refresh.timer
journalctl -u lanka-mapper-refresh -n 50   # logs
```

Then set the repository variable `SKIP_PIPELINE_JOBS=ceb,population` (run `refresh.sh ceb,population` there), so the GitHub schedule stops attempting them and doesn't overwrite the VPS's status. Use a dedicated clone, since the runner resets only its own commits.

Without systemd, a cron line does the same: `23 */3 * * * LANKA_MAPPER_REPO=/srv/lanka-mapper /srv/lanka-mapper/scripts/pipeline/refresh.sh ceb >> /var/log/lanka-refresh.log 2>&1`

### Alternative: self-hosted Actions runner

Register a runner on the VPS (repo > Settings > Actions > Runners > New self-hosted runner; it needs runner 2.327.1 or later for the node24 actions) with a label such as `lanka-sl`, then set the repository variable `DATA_REFRESH_RUNNER=lanka-sl`. The whole refresh job then runs there. No deploy key is needed, and the deploy still runs on GitHub's runners.

**Security:** This repo is public. A fork's pull request can add a workflow targeting your runner label and execute code on the VPS. Use this only with Settings > Actions > "Require approval for all external contributors", and on a machine that holds nothing else. The systemd route above has no such exposure.

### macOS LaunchAgent (existing)

`scripts/com.lanka-mapper.ceb-refresh.plist` runs `scripts/ceb-refresh.sh`, which calls `refresh.sh ceb,population`. Installation steps are in the plist header. If you use it, set `SKIP_PIPELINE_JOBS=ceb,population` too.

## Adding a job

Register it in `JOBS` in `lib/status.mjs` (id, label, source, cadence, stale rule). Call `recordRun(id, outcome)` at the end of the job script. Add a validator in `lib/validators.mjs` and wire it into `validate.mjs`. Add the job to `refresh.sh` and to the output paths there (`PATHS`).

## Data quality register

Upstream snapshots are never edited. Values that look wrong are recorded in `src/data/data-quality.json`, and the data layer applies the register (`src/lib/qualityRegister.ts`):

| action | what the app does |
| --- | --- |
| `flag` | The value stays visible, with a suspect mark in the map tooltip, legend caption, plot point and table cell. It is left out of class breaks, the legend's min/max and the symbol scale. |
| `withhold` | The region-year is treated as no data, and the tooltip gives the reason. A year withheld for every region is dropped from the time axis. |
| `purge` | The dataset (or metric) is removed from the catalog and listed under "Removed from the catalog" in the Sources tab. Use this only when the series is entirely unusable: all zero, empty, or an exact duplicate. |
| `note` | The finding is shown in the Sources tab only, for example a real level shift. |

`npm run audit:data` runs the detector (`src/lib/dataQuality.ts`: isolated spikes, placeholder zero runs, dead/constant series, copied rows, duplicate datasets) over the offline catalog. Add `--network` to include the LDFLK per-year tables. The script rewrites `pending` and never touches the reviewed `entries` or `rejected` lists. To review, move each pending candidate into `entries` (with `action` and `reviewedAt`) or into `rejected` (with a `reason`). Hand-written entries carry `"origin": "manual"`. `npm run validate` warns about unreviewed candidates and entries the detector no longer finds. It fails only on a malformed entry. When you purge a mappable dataset, also delete its decision from `src/data/map-decisions.json`, then run `npm run review:datasets -- --check`.
