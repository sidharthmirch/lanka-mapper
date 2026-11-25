#!/bin/bash
# Refresh the CEB generation snapshot from this machine and push it. Kept for
# the macOS LaunchAgent (com.lanka-mapper.ceb-refresh.plist); the work is done
# by scripts/pipeline/refresh.sh, which every host shares (see its header and
# scripts/pipeline/README.md).
#
# Usage: scripts/ceb-refresh.sh [all|ceb|catalogs]   (default: ceb)
# Set LANKA_MAPPER_REPO to the checkout path when running from launchd.
REPO="${LANKA_MAPPER_REPO:-$HOME/Repos/lanka-mapper}"
export LANKA_MAPPER_REPO="$REPO"
exec /bin/bash "$REPO/scripts/pipeline/refresh.sh" "${1:-ceb}"
