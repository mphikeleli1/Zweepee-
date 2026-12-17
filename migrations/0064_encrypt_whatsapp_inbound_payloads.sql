-- Inbound recovery payloads now use AES-GCM ciphertext. Purge historical plaintext
-- message bodies, sender numbers, button payloads and coordinates rather than
-- silently treating old plaintext as encrypted data.
UPDATE whatsapp_inbound_events SET payload_json = NULL WHERE payload_json IS NOT NULL AND payload_json NOT LIKE 'enc:v1:%';
