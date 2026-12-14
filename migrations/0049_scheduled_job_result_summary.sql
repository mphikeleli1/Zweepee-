-- Store a small, allowlisted result summary for source-health reporting.
-- Never persist full provider payloads or candidate data in the scheduler audit table.
ALTER TABLE scheduled_job_runs ADD COLUMN result_summary_json TEXT;
