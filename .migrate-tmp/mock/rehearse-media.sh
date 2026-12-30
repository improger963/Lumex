#!/usr/bin/env bash
# Media-merge rehearsal for migrate_catalog.php against the throwaway schema.
#
#   scenario conflict — 8 production-owned media rows exercising every collision the
#                       additive merge must survive (identical, missing file, foreign
#                       path, foreign uuid, foreign bytes, squatted numeric id)
#   scenario plain    — only unrelated production assets (the likely live state)
#
# Each scenario runs preflight, apply, the independent preservation check and a
# standalone verify, and asserts the exit codes. Nothing outside lumex_mig_rehearsal
# and the disposable mock/laravel storage tree is touched.
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$HERE/out"
mkdir -p "$OUT"
DRV="$ROOT/.migrate-tmp/driver/migrate_catalog.php"
BUNDLE="$ROOT/.migrate-tmp/bundle"

stage() { # stage <logfile>
  env DB_DATABASE=lumex_mig_rehearsal APP_URL=https://lumex.am php "$DRV" \
    --bundle="$BUNDLE" --stage="$1" --site-origin=https://lumex.am \
    --laravel-root="$HERE/laravel" > "$OUT/$2.log" 2>&1
}

scenario() { # scenario <name> <simulate-arg>
  local name="$1" sim="$2" rc=0
  echo "=============================================================="
  echo "SCENARIO: $name"
  echo "=============================================================="
  php "$ROOT/.migrate-tmp/rehearsal.php" up >/dev/null
  bash "$HERE/mktestroot.sh" >/dev/null
  php "$HERE/simulate-prod.php" "$sim" > "$OUT/$name-simulate.log" 2>&1
  echo "  simulated: $(grep -c '^  id ' "$OUT/$name-simulate.log") production media row(s)"

  if stage preflight "$name-preflight"; then echo "  preflight      exit 0  OK"; else echo "  preflight      FAILED (expected 0)"; rc=1; fi
  grep -E '^  #[0-9]+ |media plan:|repointed|conflict\(s\)' "$OUT/$name-preflight.log" | sed 's/^/    /' || true

  if stage apply "$name-apply"; then echo "  apply          exit 0  OK"; else echo "  apply          FAILED"; rc=1; fi
  grep -E 'baseline|library row|file\(s\)|MIGRATION|LX codes|leak scan' "$OUT/$name-apply.log" | sed 's/^/    /' || true

  if php "$HERE/simulate-prod.php" check > "$OUT/$name-preserve.log" 2>&1; then
    echo "  preservation   exit 0  OK — $(tail -1 "$OUT/$name-preserve.log")"
  else
    echo "  preservation   FAILED"; cat "$OUT/$name-preserve.log"; rc=1
  fi

  if stage verify "$name-verify"; then
    echo "  verify         exit 0  OK — $(grep -E 'media_assets  ' "$OUT/$name-verify.log" | head -1 | tr -s ' ' || true)"
  else
    echo "  verify         FAILED"; grep -E '^  FAIL' "$OUT/$name-verify.log" | head -5 || true; rc=1
  fi
  return $rc
}

rc=0
scenario conflict build || rc=1
scenario plain plain || rc=1
echo
[ $rc -eq 0 ] && echo "MEDIA MERGE REHEARSAL: ALL SCENARIOS PASSED" || echo "MEDIA MERGE REHEARSAL: FAILURES ABOVE"
exit $rc
