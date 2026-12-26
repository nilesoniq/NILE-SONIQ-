-- Email verification fields for the isolated AI customer service.
ALTER TABLE ai_customers ADD COLUMN verification_token_hash TEXT;
ALTER TABLE ai_customers ADD COLUMN verification_expires_at TEXT;
CREATE INDEX IF NOT EXISTS idx_ai_customers_verification
  ON ai_customers(verification_token_hash);
