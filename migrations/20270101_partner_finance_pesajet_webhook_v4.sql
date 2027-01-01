-- Additive hardening for signed PesaJet AI-partner invoice webhook idempotency.
-- Draft only: apply to isolated staging D1 after review; never production automatically.
CREATE UNIQUE INDEX IF NOT EXISTS idx_partner_payment_receipts_provider_transaction
  ON partner_payment_receipts(payment_provider, provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_partner_payment_receipt_events_provider_hash
  ON partner_payment_receipt_events(provider_event_hash)
  WHERE provider_event_hash IS NOT NULL;
