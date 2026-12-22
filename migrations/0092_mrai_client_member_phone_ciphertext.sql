-- Keep member contact details encrypted at rest so the Worker can deliver
-- member-specific room links without exposing phone numbers in team listings.
ALTER TABLE mrai_professional_client_whatsapp_invitations
  ADD COLUMN phone_ciphertext TEXT;
ALTER TABLE mrai_professional_client_whatsapp_links
  ADD COLUMN phone_ciphertext TEXT;
