-- 003_coros_dcr.sql — Add encrypted storage for RFC 7591 Dynamic Client Registration credentials
ALTER TABLE oauth_connections ADD COLUMN IF NOT EXISTS dynamic_client_enc TEXT;
