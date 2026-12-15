#!/usr/bin/env python3
"""Exercise migration 0052 against the prior employment schema and retained records."""
from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "migrations" / "0052_employment_reapplication_history.sql"
PACK_MIGRATION = ROOT / "migrations" / "0053_employment_application_pack_snapshot.sql"

BASE_SCHEMA = """
CREATE TABLE employment_candidates (candidate_id TEXT PRIMARY KEY);
CREATE TABLE employment_vacancies (vacancy_id TEXT PRIMARY KEY);
CREATE TABLE employment_employers (employer_id TEXT PRIMARY KEY);

CREATE TABLE employment_applications (
  application_id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL,
  vacancy_id TEXT NOT NULL,
  application_ref TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'AWAITING_APPROVAL',
  approval_status TEXT NOT NULL DEFAULT 'PENDING',
  approved_at INTEGER,
  submission_channel TEXT,
  provider_reference TEXT,
  submitted_at INTEGER,
  last_checked_at INTEGER,
  outcome TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(candidate_id, vacancy_id),
  FOREIGN KEY (candidate_id) REFERENCES employment_candidates(candidate_id),
  FOREIGN KEY (vacancy_id) REFERENCES employment_vacancies(vacancy_id)
);

CREATE TABLE employment_application_events (
  event_id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_detail TEXT,
  evidence_reference TEXT,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (application_id) REFERENCES employment_applications(application_id)
);

CREATE TABLE employment_recruitment_audit (
  audit_id TEXT PRIMARY KEY,
  employer_id TEXT NOT NULL,
  application_id TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT,
  actor TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (employer_id) REFERENCES employment_employers(employer_id),
  FOREIGN KEY (application_id) REFERENCES employment_applications(application_id)
);

CREATE TABLE employment_candidate_notifications (
  notification_id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  candidate_id TEXT NOT NULL,
  notification_type TEXT NOT NULL,
  message_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  sent_at INTEGER,
  UNIQUE(application_id, notification_type, message_text),
  FOREIGN KEY (application_id) REFERENCES employment_applications(application_id),
  FOREIGN KEY (candidate_id) REFERENCES employment_candidates(candidate_id)
);
"""


def main():
    connection = sqlite3.connect(":memory:")
    connection.execute("PRAGMA foreign_keys = ON")
    connection.executescript(BASE_SCHEMA)
    connection.execute("INSERT INTO employment_candidates VALUES ('candidate-1')")
    connection.execute("INSERT INTO employment_vacancies VALUES ('vacancy-1')")
    connection.execute("INSERT INTO employment_employers VALUES ('employer-1')")
    connection.execute(
        """INSERT INTO employment_applications
        (application_id, candidate_id, vacancy_id, application_ref, status, approval_status, created_at, updated_at)
        VALUES ('application-old', 'candidate-1', 'vacancy-1', 'MR-OLD', 'SUBMITTED', 'APPROVED', 1, 2)"""
    )
    connection.execute(
        """INSERT INTO employment_application_events
        VALUES ('event-old', 'application-old', 'SUBMITTED', 'provider receipt retained', 'provider-1', 2)"""
    )
    connection.execute(
        """INSERT INTO employment_recruitment_audit
        VALUES ('audit-old', 'employer-1', 'application-old', 'VIEW', NULL, NULL, 'employer-user', 2)"""
    )
    connection.execute(
        """INSERT INTO employment_candidate_notifications
        (notification_id, application_id, candidate_id, notification_type, message_text, created_at, updated_at)
        VALUES ('notification-old', 'application-old', 'candidate-1', 'STATUS', 'Submitted', 2, 2)"""
    )

    connection.executescript(MIGRATION.read_text(encoding="utf-8"))
    connection.executescript(PACK_MIGRATION.read_text(encoding="utf-8"))
    pack_columns = {row[1] for row in connection.execute("PRAGMA table_info('employment_applications')")}
    assert {"application_pack_json", "application_pack_version", "application_pack_reviewed_at", "application_pack_sha256"} <= pack_columns

    connection.execute(
        """INSERT INTO employment_applications
        (application_id, candidate_id, vacancy_id, application_ref, status, approval_status, created_at, updated_at)
        VALUES ('application-new', 'candidate-1', 'vacancy-1', 'MR-NEW', 'AWAITING_APPROVAL', 'PENDING', 3, 3)"""
    )

    assert connection.execute("SELECT COUNT(*) FROM employment_applications").fetchone()[0] == 2
    assert connection.execute("SELECT application_ref FROM employment_applications WHERE application_id='application-old'").fetchone()[0] == "MR-OLD"
    assert connection.execute("SELECT COUNT(*) FROM employment_application_events WHERE event_id='event-old'").fetchone()[0] == 1
    assert connection.execute("SELECT COUNT(*) FROM employment_recruitment_audit WHERE audit_id='audit-old'").fetchone()[0] == 1
    assert connection.execute("SELECT COUNT(*) FROM employment_candidate_notifications WHERE notification_id='notification-old'").fetchone()[0] == 1
    assert connection.execute("PRAGMA foreign_key_check").fetchall() == []

    indexes = connection.execute("PRAGMA index_list('employment_applications')").fetchall()
    unique_columns = []
    for index in indexes:
        if index[2]:
            unique_columns.append(tuple(row[2] for row in connection.execute(
                "PRAGMA index_info('" + index[1].replace("'", "''") + "')"
            ).fetchall()))
    assert ("candidate_id", "vacancy_id") not in unique_columns
    assert ("application_ref",) in unique_columns
    print("Migrations 0052 and 0053 passed: prior records preserved, foreign keys valid, repeat application allowed, reviewed-pack columns present.")


if __name__ == "__main__":
    main()
