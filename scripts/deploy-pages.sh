#!/usr/bin/env bash
# Build KOMA and publish the production bundle to the gh-pages branch (GitHub Pages).
set -euo pipefail
cd "$(dirname "$0")/.."

npm run build
TMP="$(mktemp -d "${TMPDIR:-/tmp}/koma-pages.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

cp -R dist/. "$TMP/"
touch "$TMP/.nojekyll"

NAME="$(git config user.name || echo tigerfan)"
EMAIL="$(git config user.email || echo tigerfan@users.noreply.github.com)"
REMOTE="$(git remote get-url origin)"

git -C "$TMP" init -q -b gh-pages
git -C "$TMP" add -A
git -C "$TMP" -c user.name="$NAME" -c user.email="$EMAIL" commit -qm "Deploy KOMA — 异界：逆位记忆 (production build)"
git -C "$TMP" remote add origin "$REMOTE"
git -C "$TMP" push -f origin gh-pages
echo "Deployed dist/ to gh-pages at $REMOTE"
