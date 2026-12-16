#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIGRATIONS_DIR="$ROOT/migrations"
DB_FILE="$(mktemp "${TMPDIR:-/tmp}/mrai-migrations-XXXXXX.sqlite")"
trap 'rm -f "$DB_FILE"' EXIT

if ! command -v sqlite3 >/dev/null 2>&1; then
  echo "sqlite3 is required for migration validation" >&2
  exit 2
fi

mapfile -t migrations < <(find "$MIGRATIONS_DIR" -maxdepth 1 -type f -name '*.sql' -printf '%f\n' | LC_ALL=C sort)
if (("${#migrations[@]}" == 0)); then
  echo "No SQL migrations found" >&2
  exit 2
fi

echo "Replaying ${#migrations[@]} migrations in filename order against a disposable SQLite database"
for name in "${migrations[@]}"; do
  file="$MIGRATIONS_DIR/$name"
  echo "  APPLY $name"
  {
    printf 'PRAGMA foreign_keys=ON;\n'
    cat "$file"
  } | sqlite3 -batch -bail "$DB_FILE"
done

violations="$(sqlite3 -batch "$DB_FILE" 'PRAGMA foreign_key_check;')"
if [[ -n "$violations" ]]; then
  echo "Foreign-key violations detected after migration replay:" >&2
  printf '%s\n' "$violations" >&2
  exit 1
fi

echo "PASS: all ${#migrations[@]} migrations applied; foreign_key_check is clean."
