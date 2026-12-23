-- Encrypt sensitive WhatsApp response bodies in the isolated Core response outbox.
-- Requires 0003_core_v2_response_outbox.sql to have been applied first.
ALTER TABLE core_v2_response_outbox ADD COLUMN response_ciphertext TEXT;
