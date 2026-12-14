-- Phase 1 is one WhatsApp number per candidate. Remove dormant helper,
-- assisted-session, and recovery-code/print-grant access infrastructure.
-- Candidate profiles, CV documents, applications and access audit history remain.
DROP TABLE IF EXISTS employment_assisted_sessions;
DROP TABLE IF EXISTS employment_assisted_access_grants;
DROP TABLE IF EXISTS employment_cv_print_grants;
DROP TABLE IF EXISTS employment_candidate_recovery_credentials;
