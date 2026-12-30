#!/usr/bin/env bash
# Builds an isolated Laravel root for driver rehearsal: the application code is symlinked,
# the storage tree is real and disposable, and bootstrap/app.php is a copy whose basePath
# points at the test root (the real one resolves through the symlink and would put writes
# back into the developer's own server/storage).
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
T="$HERE/laravel"

rm -rf "$T"
mkdir -p "$T/storage/app/public" "$T/storage/framework/cache/data" "$T/storage/framework/sessions" \
         "$T/storage/framework/views" "$T/storage/framework/testing" "$T/storage/logs" \
         "$T/bootstrap/cache"

for d in vendor app config routes database lang public resources; do
  [ -e "$ROOT/server/$d" ] && ln -s "$ROOT/server/$d" "$T/$d"
done
for f in artisan composer.json composer.lock package.json; do
  [ -e "$ROOT/server/$f" ] && ln -s "$ROOT/server/$f" "$T/$f"
done
ln -s "$ROOT/server/.env" "$T/.env"

sed "s|basePath: dirname(__DIR__)|basePath: '$T'|" "$ROOT/server/bootstrap/app.php" > "$T/bootstrap/app.php"
grep -q "basePath: '$T'" "$T/bootstrap/app.php" || { echo "basePath patch failed"; exit 1; }

echo "isolated laravel root: $T (basePath patched, storage disposable)"
