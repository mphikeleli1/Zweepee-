INSERT INTO mrai_provider_capabilities
  (capability_key,action_key,provider_key,readiness,integration_type,authority_source,requires_human,
   execution_mode,verified_at,verification_expires_at,configuration_version,metadata_json,updated_at)
VALUES
  ('EMPLOYMENT','SEARCH','sa-job-board-search','NOT_CONFIGURED','DIRECT_API','PUBLIC_EMPLOYER_JOB_BOARDS',
   0,'READ_ONLY',NULL,NULL,1,'{"sources":[]}',0);
