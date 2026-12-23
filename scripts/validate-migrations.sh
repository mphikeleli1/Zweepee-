#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIGRATIONS_DIR="$ROOT/migrations"
CORE_MIGRATIONS_DIR="$ROOT/migrations/core"
DB_FILE="$(mktemp "${TMPDIR:-/tmp}/mrai-migrations-XXXXXX.sqlite")"
CORE_DB_FILE="$(mktemp "${TMPDIR:-/tmp}/mrai-core-migrations-XXXXXX.sqlite")"
trap 'rm -f "$DB_FILE" "$CORE_DB_FILE"' EXIT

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

  # Seed linked legacy employment records immediately before migration 0060
  # rebuilds the application and dependent tables.
  if [[ "$name" == "0059_core_v2_inbound_event_payload.sql" ]]; then
    sqlite3 -batch -bail "$DB_FILE" <<'SQL'
PRAGMA foreign_keys=ON;
INSERT INTO employment_candidates
  (candidate_id, phone_number, full_name, target_role, location, profile_json, created_at, updated_at)
VALUES ('candidate-1', '27820000000', 'Migration Test Candidate', 'Store Manager', 'Sandton', '{}', 1, 1);
INSERT INTO employment_employers
  (employer_id, company_name, source_name, created_at, updated_at)
VALUES ('employer-1', 'Migration Test Employer', 'TEST', 1, 1);
INSERT INTO employment_vacancies
  (vacancy_id, employer_id, title, company_name, location, source_name, created_at, updated_at)
VALUES ('vacancy-1', 'employer-1', 'Store Manager', 'Migration Test Employer', 'Sandton', 'TEST', 1, 1);
INSERT INTO employment_applications
  (application_id, candidate_id, vacancy_id, application_ref, approved_snapshot_json, approved_snapshot_hash, created_at, updated_at)
VALUES ('application-1', 'candidate-1', 'vacancy-1', 'MR-TEST-1', '{"approved":true}', 'snapshot-hash-1', 1, 1);
INSERT INTO employment_application_events
  (event_id, application_id, event_type, event_detail, occurred_at)
VALUES ('event-1', 'application-1', 'APPROVED', 'Candidate approved pack', 2);
INSERT INTO employment_recruitment_audit
  (audit_id, employer_id, application_id, action, actor, occurred_at)
VALUES ('audit-1', 'employer-1', 'application-1', 'REVIEWED', 'TEST', 3);
INSERT INTO employment_candidate_notifications
  (notification_id, application_id, candidate_id, notification_type, message_text, created_at, updated_at)
VALUES ('notification-1', 'application-1', 'candidate-1', 'APPLICATION_UPDATE', 'Test notification', 4, 4);
SQL
  fi
done

# Confirm migration 0060 preserved the linked application history and its
# approved evidence, then prove the uniqueness restriction was removed.
assert_equal() {
  local actual="$1" expected="$2" label="$3"
  if [[ "$actual" != "$expected" ]]; then
    echo "FAIL: $label (expected '$expected', got '$actual')" >&2
    exit 1
  fi
}
assert_equal "$(sqlite3 "$DB_FILE" "SELECT COUNT(*) FROM employment_applications WHERE application_id='application-1';")" "1" "application row preserved"
assert_equal "$(sqlite3 "$DB_FILE" "SELECT COUNT(*) FROM employment_application_events WHERE event_id='event-1';")" "1" "application event preserved"
assert_equal "$(sqlite3 "$DB_FILE" "SELECT COUNT(*) FROM employment_recruitment_audit WHERE audit_id='audit-1';")" "1" "recruitment audit preserved"
assert_equal "$(sqlite3 "$DB_FILE" "SELECT COUNT(*) FROM employment_candidate_notifications WHERE notification_id='notification-1';")" "1" "candidate notification preserved"
assert_equal "$(sqlite3 "$DB_FILE" "SELECT approved_snapshot_json || ':' || approved_snapshot_hash FROM employment_applications WHERE application_id='application-1';")" '{"approved":true}:snapshot-hash-1' "approved application evidence preserved"
sqlite3 -batch -bail "$DB_FILE" <<'SQL'
PRAGMA foreign_keys=ON;
INSERT INTO employment_applications
  (application_id, candidate_id, vacancy_id, application_ref, created_at, updated_at)
VALUES ('application-2', 'candidate-1', 'vacancy-1', 'MR-TEST-2', 5, 5);
SQL
assert_equal "$(sqlite3 "$DB_FILE" "SELECT COUNT(*) FROM employment_applications WHERE candidate_id='candidate-1' AND vacancy_id='vacancy-1';")" "2" "candidate can reapply to same vacancy"
assert_equal "$(sqlite3 "$DB_FILE" "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name IN ('idx_employment_applications_queue','idx_employment_applications_ref','idx_employment_applications_candidate_vacancy','idx_recruitment_audit_application','idx_employment_notifications_queue');")" "5" "rebuilt employment indexes restored"
assert_equal "$(sqlite3 "$DB_FILE" "SELECT COUNT(*) FROM pragma_table_info('employment_applications') WHERE name IN ('application_pack_json','application_pack_version','application_pack_reviewed_at','application_pack_sha256');")" "4" "application-pack snapshot columns retained"

# Existing notification deduplication remains enforced after its table rebuild.
if sqlite3 -batch -bail "$DB_FILE" 2>/dev/null <<'SQL'
PRAGMA foreign_keys=ON;
INSERT INTO employment_candidate_notifications
  (notification_id, application_id, candidate_id, notification_type, message_text, created_at, updated_at)
VALUES ('notification-duplicate', 'application-1', 'candidate-1', 'APPLICATION_UPDATE', 'Test notification', 5, 5);
SQL
then
  echo "FAIL: notification uniqueness constraint was lost" >&2
  exit 1
fi

violations="$(sqlite3 -batch "$DB_FILE" 'PRAGMA foreign_key_check;')"
if [[ -n "$violations" ]]; then
  echo "Foreign-key violations detected after migration replay:" >&2
  printf '%s\n' "$violations" >&2
  exit 1
fi

echo "PASS: all ${#migrations[@]} Worker migrations applied; foreign_key_check is clean."

# Replay the isolated Core D1 chain against a second, empty disposable database.
# Never mix this chain with the Worker DB migration history.
if [[ ! -d "$CORE_MIGRATIONS_DIR" ]]; then
  echo "Core migration directory is missing: $CORE_MIGRATIONS_DIR" >&2
  exit 2
fi
mapfile -t core_migrations < <(find "$CORE_MIGRATIONS_DIR" -maxdepth 1 -type f -name '*.sql' -printf '%f\n' | LC_ALL=C sort)
if (("${#core_migrations[@]}" == 0)); then
  echo "No isolated Core SQL migrations found" >&2
  exit 2
fi

echo "Replaying ${#core_migrations[@]} isolated Core migrations against a separate disposable SQLite database"
for name in "${core_migrations[@]}"; do
  file="$CORE_MIGRATIONS_DIR/$name"
  echo "  CORE APPLY $name"
  {
    printf 'PRAGMA foreign_keys=ON;\n'
    cat "$file"
  } | sqlite3 -batch -bail "$CORE_DB_FILE"
done

for table in core_v2_journeys core_v2_approvals core_v2_tasks core_v2_inbound_events core_trades_providers core_trades_jobs core_v2_legacy_handover_receipts; do
  assert_equal "$(sqlite3 "$CORE_DB_FILE" "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='$table';")" "1" "Core table $table exists"
done

core_violations="$(sqlite3 -batch "$CORE_DB_FILE" 'PRAGMA foreign_key_check;')"
if [[ -n "$core_violations" ]]; then
  echo "Foreign-key violations detected after isolated Core migration replay:" >&2
  printf '%s\n' "$core_violations" >&2
  exit 1
fi

echo "PASS: all ${#core_migrations[@]} isolated Core migrations applied; Core foreign_key_check is clean."

# Replay the separately maintained Core V2 execution database chain. This is
# the chain used by the government portal session store and encrypted response
# outbox; it must never be mixed with Worker or Core trades migrations.
CORE_V2_MIGRATIONS_DIR="$ROOT/migrations-core-v2"
CORE_V2_DB_FILE="$(mktemp "${TMPDIR:-/tmp}/mrai-core-v2-migrations-XXXXXX.sqlite")"
trap 'rm -f "$DB_FILE" "$CORE_DB_FILE" "$CORE_V2_DB_FILE"' EXIT

if [[ ! -d "$CORE_V2_MIGRATIONS_DIR" ]]; then
  echo "Core V2 migration directory is missing: $CORE_V2_MIGRATIONS_DIR" >&2
  exit 2
fi
mapfile -t core_v2_migrations < <(find "$CORE_V2_MIGRATIONS_DIR" -maxdepth 1 -type f -name '*.sql' -printf '%f\\n' | LC_ALL=C sort)
if (("${#core_v2_migrations[@]}" == 0)); then
  echo "No isolated Core V2 SQL migrations found" >&2
  exit 2
fi

echo "Replaying ${#core_v2_migrations[@]} isolated Core V2 migrations against a third disposable SQLite database"
for name in "${core_v2_migrations[@]}"; do
  file="$CORE_V2_MIGRATIONS_DIR/$name"
  echo "  CORE V2 APPLY $name"
  {
    printf 'PRAGMA foreign_keys=ON;\\n'
    cat "$file"
  } | sqlite3 -batch -bail "$CORE_V2_DB_FILE"
done

for table in core_v2_response_outbox core_v2_government_portal_sessions; do
  assert_equal "$(sqlite3 "$CORE_V2_DB_FILE" "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='$table';")" "1" "Core V2 table $table exists"
done
assert_equal "$(sqlite3 "$CORE_V2_DB_FILE" "SELECT COUNT(*) FROM pragma_table_info('core_v2_response_outbox') WHERE name='response_ciphertext';")" "1" "Core V2 response outbox encryption column exists"

core_v2_violations="$(sqlite3 -batch "$CORE_V2_DB_FILE" 'PRAGMA foreign_key_check;')"
if [[ -n "$core_v2_violations" ]]; then
  echo "Foreign-key violations detected after isolated Core V2 migration replay:" >&2
  printf '%s\\n' "$core_v2_violations" >&2
  exit 1
fi

echo "PASS: all ${#core_v2_migrations[@]} isolated Core V2 migrations applied; Core V2 foreign_key_check is clean."

