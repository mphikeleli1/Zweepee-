#!/usr/bin/env python3
"""Integration check for migration 0051 using the repository's real prior schemas."""
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "migrations"

def apply(db, name):
    db.executescript((MIGRATIONS / name).read_text(encoding="utf-8"))

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
for name in (
    "0001_employment.sql",
    "0009_employer_recruitment_access.sql",
    "0010_employment_candidate_notifications.sql",
    "0023_employer_status_change_tokens.sql",
):
    apply(db, name)

db.execute("""INSERT INTO employment_candidates
    (candidate_id, phone_number, full_name, target_role, location, profile_json, created_at, updated_at)
    VALUES ('candidate-1', '+27123456789', 'Test Candidate', 'Store Manager', 'Sandton', '{}', 1, 1)""")
db.execute("""INSERT INTO employment_employers
    (employer_id, company_name, source_name, created_at, updated_at)
    VALUES ('employer-1', 'Test Employer', 'fixture', 1, 1)""")
db.execute("""INSERT INTO employment_vacancies
    (vacancy_id, employer_id, title, company_name, location, source_name, created_at, updated_at)
    VALUES ('vacancy-1', 'employer-1', 'Store Manager', 'Test Employer', 'Sandton', 'fixture', 1, 1)""")
db.execute("""INSERT INTO employment_applications
    (application_id, candidate_id, vacancy_id, application_ref, status_change_token, created_at, updated_at)
    VALUES ('application-1', 'candidate-1', 'vacancy-1', 'REF-1', 'token-preserve-me', 1, 1)""")
db.execute("""INSERT INTO employment_application_events
    (event_id, application_id, event_type, event_detail, occurred_at)
    VALUES ('event-1', 'application-1', 'CREATED', 'preserve this event', 1)""")
db.execute("""INSERT INTO employment_recruitment_audit
    (audit_id, employer_id, application_id, action, actor, occurred_at)
    VALUES ('audit-1', 'employer-1', 'application-1', 'CREATED', 'system', 1)""")
db.execute("""INSERT INTO employment_candidate_notifications
    (notification_id, application_id, candidate_id, notification_type, message_text, created_at, updated_at)
    VALUES ('notification-1', 'application-1', 'candidate-1', 'APPLICATION_CREATED', 'preserve this notice', 1, 1)""")
db.commit()

apply(db, "0051_employment_reapplication_attempts.sql")
db.commit()

expected = {
    "employment_applications": 1,
    "employment_application_events": 1,
    "employment_recruitment_audit": 1,
    "employment_candidate_notifications": 1,
}
for table, count in expected.items():
    actual = db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
    assert actual == count, f"{table}: expected {count} preserved row(s), got {actual}"

token = db.execute(
    "SELECT status_change_token FROM employment_applications WHERE application_id = 'application-1'"
).fetchone()[0]
assert token == "token-preserve-me", "status_change_token was lost"

fk_errors = db.execute("PRAGMA foreign_key_check").fetchall()
assert not fk_errors, f"foreign key violations after migration: {fk_errors}"

# Reapplying to the same candidate/vacancy is the purpose of this migration.
db.execute("""INSERT INTO employment_applications
    (application_id, candidate_id, vacancy_id, application_ref, created_at, updated_at)
    VALUES ('application-2', 'candidate-1', 'vacancy-1', 'REF-2', 2, 2)""")
db.commit()
count = db.execute(
    "SELECT COUNT(*) FROM employment_applications WHERE candidate_id='candidate-1' AND vacancy_id='vacancy-1'"
).fetchone()[0]
assert count == 2, f"expected two distinct application attempts, got {count}"

print("Migration 0051 passed: application history, event/audit/notification rows, status token and foreign keys preserved; reapplication allowed.")
