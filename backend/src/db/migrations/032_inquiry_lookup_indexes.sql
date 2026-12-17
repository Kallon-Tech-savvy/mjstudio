-- Inquiry de-duplication looks a client up by email or phone within a studio.
CREATE INDEX IF NOT EXISTS idx_clients_studio_email_lower ON clients (studio_id, lower(email)) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_clients_studio_phone ON clients (studio_id, phone) WHERE phone IS NOT NULL;
