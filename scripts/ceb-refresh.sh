#!/bin/bash
# Refresh the CEB generation mix and CBSL population snapshots from this
# machine and push them (both sites block GitHub's runners with HTTP 403). Kept for
# the macOS LaunchAgent (com.lanka-mapper.ceb-refresh.plist); the work is done
# by scripts/pipeline/refresh.sh, which every host shares (see its header and
# scripts/pipeline/README.md).
#
# Usage: scripts/ceb-refresh.sh [all|ceb|catalogs|population[,...]]   (default: ceb,population)
# Set LANKA_MAPPER_REPO to the checkout path when running from launchd.
REPO="${LANKA_MAPPER_REPO:-$HOME/Repos/lanka-mapper}"
export LANKA_MAPPER_REPO="$REPO"
exec /bin/bash "$REPO/scripts/pipeline/refresh.sh" "${1:-ceb,population}"
