-- Persist the exact scope set requested for each single-use Google OAuth state.
-- This lets the callback record only scopes actually granted for that authorization.
ALTER TABLE mrai_google_oauth_states
  ADD COLUMN requested_scopes TEXT NOT NULL DEFAULT 'openid email profile';
