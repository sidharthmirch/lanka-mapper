#!/usr/bin/env bash
# Run the lanka-mapper data pipelines, gate the output, commit only on change,
# and push. One code path for every host: GitHub Actions
# (.github/workflows/data-refresh.yml), a Linux VPS (systemd timer or cron)
# and the macOS LaunchAgent (via scripts/ceb-refresh.sh). See README.md here.
#
# Usage: scripts/pipeline/refresh.sh [all|ceb|catalogs|population[,...]]     (default: all)
#
# Environment (all optional):
#   LANKA_MAPPER_REPO    checkout to refresh (default: the repo containing this script)
#   LANKA_MAPPER_BRANCH  branch to refresh and push (default: main)
#   LANKA_MAPPER_REMOTE  remote to sync with (default: origin)
#   LANKA_MAPPER_PUSH    1 = push (default), 0 = commit locally only
#   LANKA_MAPPER_SKIP    comma list of jobs another host owns, e.g. "ceb"
#   LANKA_MAPPER_NODE    node binary (default: node on PATH)
#
# Safety: skips when the tree has uncommitted changes, when HEAD is not
# $LANKA_MAPPER_BRANCH, or when the branch has unpushed commits that are not
# its own. Syncs with --ff-only, never force-pushes, and on a rejected push
# drops only the commit this run made, then retries from the new tip.
#
# Exit: 0 all jobs fine, 1 a job failed (recorded in pipeline-status.json,
# last good data kept) or the run hit an error. With $GITHUB_OUTPUT set it
# also writes changed=, sha=, failed= and result= (ok|failed|error).
#
# Portable to macOS's bash 3.2: no associative arrays, no ${x,,}, and no
# empty-array expansion under set -u.
set -uo pipefail

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="${LANKA_MAPPER_REPO:-$(git -C "$SCRIPT_DIR" rev-parse --show-toplevel 2>/dev/null || true)}"
BRANCH="${LANKA_MAPPER_BRANCH:-main}"
REMOTE="${LANKA_MAPPER_REMOTE:-origin}"
PUSH="${LANKA_MAPPER_PUSH:-1}"
SKIP=",${LANKA_MAPPER_SKIP:-},"
NODE_BIN="${LANKA_MAPPER_NODE:-node}"
JOBS=",${1:-all},"
PATHS="public/data/ceb-generation.json public/data/pipeline-status.json public/data/snapshots"
# launchd and systemd start with a minimal PATH; add the usual node locations.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"

RESULT=error CHANGED=false FAILED="" LOCK=""
finish() {
  [ -n "$LOCK" ] && rmdir "$LOCK" 2>/dev/null
  if [ -n "${GITHUB_OUTPUT:-}" ]; then
    {
      echo "result=$RESULT"
      echo "changed=$CHANGED"
      echo "failed=$FAILED"
      echo "sha=$(git rev-parse HEAD 2>/dev/null || true)"
    } >>"$GITHUB_OUTPUT"
  fi
}
trap finish EXIT
die() { log "ERROR: $*"; RESULT=error; exit 1; }
skip() { log "skipping run: $*"; RESULT=ok; exit 0; }

case "$JOBS" in
  *,all,* | *,ceb,* | *,catalogs,* | *,population,*) ;;
  *) die "unknown job list '${1:-}'; use all, ceb, catalogs or population" ;;
esac

cd "$REPO" 2>/dev/null || die "repo not found: ${REPO:-<unset>} (set LANKA_MAPPER_REPO)"
command -v "$NODE_BIN" >/dev/null 2>&1 || die "node not found (set LANKA_MAPPER_NODE)"

# One run at a time. mkdir is atomic everywhere (macOS has no flock); a lock
# older than 2 hours is left over from a killed run.
lock_path="$(git rev-parse --absolute-git-dir)/lanka-mapper-refresh.lock"
if ! mkdir "$lock_path" 2>/dev/null; then
  if [ -n "$(find "$lock_path" -maxdepth 0 -mmin +120 2>/dev/null)" ] && rmdir "$lock_path" 2>/dev/null && mkdir "$lock_path" 2>/dev/null; then
    log "removed a stale lock"
  else
    skip "another refresh is running"
  fi
fi
LOCK="$lock_path"

current="$(git symbolic-ref --quiet --short HEAD || echo '(detached)')"
[ "$current" = "$BRANCH" ] || skip "on $current, not $BRANCH"
[ -z "$(git status --porcelain --untracked-files=no)" ] || skip "working tree has uncommitted changes"

UPSTREAM="$REMOTE/$BRANCH"

# Bring the branch to the remote tip with a fast-forward only.
sync_branch() {
  git fetch -q "$REMOTE" "$BRANCH" || die "git fetch $REMOTE $BRANCH failed"
  local ahead foreign
  ahead="$(git rev-list --count "$UPSTREAM..HEAD")"
  if [ "$ahead" -gt 0 ]; then
    # grep -c reads all input (grep -q could SIGPIPE git log and, with pipefail, hide a match).
    foreign="$(git log --format=%s "$UPSTREAM..HEAD" | grep -vc '^chore(data): ' || true)"
    [ "${foreign:-0}" -eq 0 ] || skip "$BRANCH has $foreign unpushed commit(s) that are not pipeline commits"
    log "dropping $ahead unpushed pipeline commit(s) left by an interrupted run"
    git reset -q --keep "$UPSTREAM" || die "could not reset to $UPSTREAM"
  fi
  git merge -q --ff-only "$UPSTREAM" || die "cannot fast-forward $BRANCH to $UPSTREAM"
}

wanted() {
  case "$SKIP" in *",$1,"*)
    log "job $1: skipped (LANKA_MAPPER_SKIP)"
    return 1
    ;;
  esac
  case "$JOBS" in *,all,* | *",$1,"*) return 0 ;; esac
  return 1
}

run_job() {
  local name="$1"
  shift
  log "job $name: start"
  if "$NODE_BIN" "$@"; then
    log "job $name: ok"
  else
    log "job $name: FAILED (status recorded, last good data kept)"
    FAILED="${FAILED:+$FAILED,}$name"
  fi
}

# Put pipeline files back to HEAD (used when the gate fails).
restore_paths() {
  local p
  for p in $PATHS; do
    git ls-files --error-unmatch -- "$p" >/dev/null 2>&1 && git checkout -q -- "$p"
  done
}

attempt=1
while :; do
  sync_branch
  start_sha="$(git rev-parse HEAD)"
  FAILED=""

  wanted ceb && run_job ceb scripts/build-ceb-generation.mjs
  wanted catalogs && run_job catalogs scripts/pipeline/snapshot-catalogs.mjs
  wanted population && run_job population scripts/pipeline/snapshot-population.mjs
  "$NODE_BIN" scripts/pipeline/status.mjs reevaluate >/dev/null || die "status re-evaluation failed"

  # Validation gate: nothing invalid is ever committed.
  if ! "$NODE_BIN" scripts/pipeline/validate.mjs; then
    restore_paths
    die "validation gate failed; restored pipeline files, nothing committed"
  fi

  for p in $PATHS; do
    [ -e "$p" ] && git add -A -- "$p"
  done
  if git diff --cached --quiet; then
    log "no data changes; nothing to commit"
    break
  fi

  changed_files="$(git diff --cached --name-only | sed 's#^public/data/##' | paste -sd ' ' -)"
  body="Changed: $changed_files"
  [ -n "$FAILED" ] && body="$body
Failed jobs (last good data kept): $FAILED"
  if git config user.email >/dev/null 2>&1 || [ -n "${GIT_COMMITTER_EMAIL:-}" ]; then
    git commit -q -m "chore(data): refresh pipeline data" -m "$body" || die "git commit failed"
  else
    git -c user.name="lanka-mapper pipeline" -c user.email="lanka-mapper-pipeline@users.noreply.github.com" \
      commit -q -m "chore(data): refresh pipeline data" -m "$body" || die "git commit failed"
  fi
  CHANGED=true
  log "committed $(git rev-parse --short HEAD): $changed_files"

  if [ "$PUSH" != 1 ]; then
    log "LANKA_MAPPER_PUSH=$PUSH: not pushing"
    break
  fi
  if git push -q "$REMOTE" "HEAD:$BRANCH"; then
    log "pushed to $REMOTE/$BRANCH"
    break
  fi
  # Someone pushed meanwhile. Drop only our own commit (the tree was clean
  # when we started) and redo the run on top of the new tip.
  git reset -q --hard "$start_sha"
  CHANGED=false
  [ "$attempt" -ge 2 ] && die "push rejected twice; dropped this run's commit, next run will retry"
  attempt=$((attempt + 1))
  log "push rejected; retrying on the new $UPSTREAM"
done

if [ -n "$FAILED" ]; then
  RESULT=failed
  log "done with failed job(s): $FAILED"
  exit 1
fi
RESULT=ok
log "done"
