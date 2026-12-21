#!/usr/bin/env bash
set -euo pipefail

# Portable HEXVAULT release & GitHub Pages publisher.
# Usage:
#   ./scripts/release.sh v0.1.0 ["Release Title"] [--dry-run]
#
# Runs typecheck + unit/perf tests + Vite build, tags main, publishes dist/ to
# the gh-pages branch using pure git plumbing (no branch switching, no deletions
# in the working tree), and optionally creates a GitHub Release via `gh`.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

VERSION=""
RELEASE_TITLE=""
DRY_RUN="false"

for arg in "$@"; do
  if [[ "$arg" == "--dry-run" ]]; then
    DRY_RUN="true"
  elif [[ -z "$VERSION" ]]; then
    VERSION="$arg"
  elif [[ -z "$RELEASE_TITLE" ]]; then
    RELEASE_TITLE="$arg"
  fi
done

if [[ "$DRY_RUN" == "true" && -z "$VERSION" ]]; then
  VERSION="v0.0.0-dryrun"
fi

if [[ -z "$VERSION" ]]; then
  echo "Usage: ./scripts/release.sh <vX.Y.Z> [\"Release Title\"] [--dry-run]" >&2
  exit 1
fi

if [[ -z "$RELEASE_TITLE" ]]; then
  RELEASE_TITLE="HEXVAULT $VERSION"
fi

if [[ "$DRY_RUN" != "true" && ! "$VERSION" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9.]+)?$ ]]; then
  echo "Error: version must follow semver tag format vX.Y.Z (got: $VERSION)" >&2
  exit 1
fi

cd "$REPO_ROOT"

echo "[release] Repo root: $REPO_ROOT"
echo "[release] Version:   $VERSION (dry-run: $DRY_RUN)"

echo "[release] 1/4 Running typecheck..."
npm run typecheck

echo "[release] 2/4 Running Vitest suite..."
npm run test

echo "[release] 3/4 Building production bundle..."
npm run build

if [[ ! -d "$REPO_ROOT/dist" || ! -f "$REPO_ROOT/dist/index.html" ]]; then
  echo "Error: dist/index.html missing after build" >&2
  exit 1
fi

if [[ "$DRY_RUN" == "true" ]]; then
  echo "[release] Dry-run complete. Build verified cleanly; skipping git tag/push/gh-pages."
  exit 0
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Error: working tree is not clean. Commit changes before cutting a release." >&2
  exit 1
fi

CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [[ "$CURRENT_BRANCH" != "main" ]]; then
  echo "Error: releases must be cut from 'main' (currently on '$CURRENT_BRANCH')." >&2
  exit 1
fi

echo "[release] 4/4 Tagging $VERSION and publishing dist/ -> gh-pages..."
if ! git rev-parse -q --verify "refs/tags/$VERSION" >/dev/null; then
  git tag -a "$VERSION" -m "$RELEASE_TITLE"
else
  echo "[release] Tag $VERSION already exists; reusing existing tag."
fi

git push origin main --follow-tags

# Build orphan/incremental gh-pages commit directly from dist/ using an isolated temp index
TMP_INDEX_DIR="$(mktemp -d "${TMPDIR:-/tmp}/hexvault-ghpages.XXXXXX")"
export GIT_INDEX_FILE="$TMP_INDEX_DIR/index"
git read-tree --empty
git --work-tree="$REPO_ROOT/dist" add -A
TREE_HASH="$(git write-tree)"
unset GIT_INDEX_FILE

PARENT_SHA=""
if git rev-parse -q --verify refs/heads/gh-pages >/dev/null; then
  PARENT_SHA="$(git rev-parse refs/heads/gh-pages)"
elif git rev-parse -q --verify refs/remotes/origin/gh-pages >/dev/null; then
  PARENT_SHA="$(git rev-parse refs/remotes/origin/gh-pages)"
fi

if [[ -n "$PARENT_SHA" ]]; then
  COMMIT_HASH="$(git commit-tree "$TREE_HASH" -p "$PARENT_SHA" -m "Deploy HEXVAULT $VERSION to GitHub Pages")"
else
  COMMIT_HASH="$(git commit-tree "$TREE_HASH" -m "Deploy HEXVAULT $VERSION to GitHub Pages")"
fi
git update-ref refs/heads/gh-pages "$COMMIT_HASH"
git push origin gh-pages

if command -v gh >/dev/null 2>&1; then
  if gh auth status >/dev/null 2>&1; then
    if ! gh release view "$VERSION" >/dev/null 2>&1; then
      gh release create "$VERSION" --title "$RELEASE_TITLE" --generate-notes
    else
      echo "[release] GitHub release $VERSION already exists."
    fi
  else
    echo "[release] gh CLI not authenticated; skipped GitHub Release creation."
  fi
else
  echo "[release] gh CLI not installed; skipped GitHub Release creation."
fi

echo "[release] Done! Released $VERSION and updated gh-pages ($COMMIT_HASH)."
