-- NileSoniq AI partner billing, confirmed-cash royalties and artist payout foundation — v3
-- DRAFT ONLY. Apply only to an isolated D1 clone after review and explicit approval.
-- This migration is additive. It does not alter existing artist wallets, consumer earnings,
-- withdrawals, PesaJet records, catalogue data or production payment settings.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS partner_billing_invoices (
  id TEXT PRIMARY KEY NOT NULL,
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  schedule_id TEXT NOT NULL REFERENCES partner_commercial_schedules(id) ON DELETE RESTRICT,
  calculation_run_id TEXT REFERENCES partner_royalty_calculation_runs(id) ON DELETE RESTRICT,
  invoice_number TEXT NOT NULL UNIQUE,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  currency TEXT NOT NULL CHECK(length(currency)=3),
  amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK(status IN ('draft','issued','partially_paid','paid','void','disputed')),
  issued_at TEXT,
  due_at TEXT,
  paid_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  CHECK(period_end > period_start)
);
CREATE INDEX IF NOT EXISTS idx_partner_invoices_partner_status
  ON partner_billing_invoices(partner_id,status,created_at);

-- A receipt is not considered money received until a trusted provider webhook or
-- an approved bank-reconciliation action records status='confirmed'.
CREATE TABLE IF NOT EXISTS partner_payment_receipts (
  id TEXT PRIMARY KEY NOT NULL,
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  invoice_id TEXT NOT NULL REFERENCES partner_billing_invoices(id) ON DELETE RESTRICT,
  payment_provider TEXT NOT NULL
    CHECK(payment_provider IN ('pesajet','card_gateway','bank_transfer','manual_reconciliation')),
  provider_reference TEXT NOT NULL,
  provider_transaction_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  currency TEXT NOT NULL CHECK(length(currency)=3),
  amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','confirmed','failed','reversed','chargeback')),
  provider_event_hash TEXT,
  evidence_reference TEXT,
  verified_by TEXT,
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(payment_provider,provider_reference),
  CHECK(status!='confirmed' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL AND provider_transaction_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_partner_receipts_invoice_status
  ON partner_payment_receipts(invoice_id,status);

CREATE TABLE IF NOT EXISTS partner_payment_receipt_events (
  id TEXT PRIMARY KEY NOT NULL,
  receipt_id TEXT NOT NULL REFERENCES partner_payment_receipts(id) ON DELETE RESTRICT,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  provider_event_hash TEXT,
  actor_reference TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS trg_partner_receipt_events_no_update
  BEFORE UPDATE ON partner_payment_receipt_events BEGIN
    SELECT RAISE(ABORT,'partner payment receipt events are append-only');
  END;
CREATE TRIGGER IF NOT EXISTS trg_partner_receipt_events_no_delete
  BEFORE DELETE ON partner_payment_receipt_events BEGIN
    SELECT RAISE(ABORT,'partner payment receipt events are append-only');
  END;

-- Only allocations from an approved production calculation can be posted.
-- An invoice must be fully paid by confirmed receipts before a royalty posting exists.
CREATE TABLE IF NOT EXISTS partner_ai_royalty_postings (
  id TEXT PRIMARY KEY NOT NULL,
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  invoice_id TEXT NOT NULL REFERENCES partner_billing_invoices(id) ON DELETE RESTRICT,
  payment_receipt_id TEXT NOT NULL REFERENCES partner_payment_receipts(id) ON DELETE RESTRICT,
  calculation_run_id TEXT NOT NULL REFERENCES partner_royalty_calculation_runs(id) ON DELETE RESTRICT,
  allocation_id TEXT NOT NULL REFERENCES partner_royalty_allocations(id) ON DELETE RESTRICT,
  artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE RESTRICT,
  amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
  currency TEXT NOT NULL CHECK(length(currency)=3),
  status TEXT NOT NULL DEFAULT 'posted' CHECK(status IN ('posted','reversed','held')),
  reversal_of TEXT REFERENCES partner_ai_royalty_postings(id) ON DELETE RESTRICT,
  posted_at TEXT NOT NULL DEFAULT(datetime('now')),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(payment_receipt_id,allocation_id)
);
CREATE INDEX IF NOT EXISTS idx_partner_ai_postings_artist
  ON partner_ai_royalty_postings(artist_id,currency,status,posted_at);

CREATE TABLE IF NOT EXISTS partner_ai_artist_balances (
  artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL CHECK(length(currency)=3),
  available_amount_minor INTEGER NOT NULL DEFAULT 0 CHECK(available_amount_minor>=0),
  lifetime_earned_minor INTEGER NOT NULL DEFAULT 0 CHECK(lifetime_earned_minor>=0),
  lifetime_paid_minor INTEGER NOT NULL DEFAULT 0 CHECK(lifetime_paid_minor>=0),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(artist_id,currency)
);

CREATE TABLE IF NOT EXISTS partner_ai_artist_ledger (
  id TEXT PRIMARY KEY NOT NULL,
  artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL CHECK(length(currency)=3),
  entry_type TEXT NOT NULL CHECK(entry_type IN ('royalty_credit','payout_debit','reversal_debit','payout_return_credit','manual_adjustment')),
  source_reference TEXT NOT NULL,
  posting_id TEXT REFERENCES partner_ai_royalty_postings(id) ON DELETE RESTRICT,
  payout_request_id TEXT,
  amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
  direction TEXT NOT NULL CHECK(direction IN ('credit','debit')),
  balance_after_minor INTEGER NOT NULL CHECK(balance_after_minor>=0),
  status TEXT NOT NULL DEFAULT 'posted' CHECK(status IN ('posted','reversed','held')),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(entry_type,source_reference),
  CHECK((entry_type IN ('royalty_credit','payout_return_credit') AND direction='credit')
     OR (entry_type IN ('payout_debit','reversal_debit') AND direction='debit')
     OR entry_type='manual_adjustment')
);
CREATE INDEX IF NOT EXISTS idx_partner_ai_artist_ledger_history
  ON partner_ai_artist_ledger(artist_id,currency,created_at);

-- Store only provider-issued recipient references and masked labels here.
-- Encrypted destination data, if ever required by a provider, belongs in a separately
-- reviewed encrypted secret store; never store raw card or bank credentials in this table.
CREATE TABLE IF NOT EXISTS partner_ai_payout_methods (
  id TEXT PRIMARY KEY NOT NULL,
  artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE RESTRICT,
  payout_provider TEXT NOT NULL CHECK(payout_provider IN ('pesajet','card_gateway','bank_transfer')),
  method_type TEXT NOT NULL CHECK(method_type IN ('ug_mobile_money','bank_account','international_transfer')),
  country_code TEXT NOT NULL CHECK(length(country_code)=2),
  currency TEXT NOT NULL CHECK(length(currency)=3),
  provider_recipient_reference TEXT NOT NULL,
  masked_destination TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_verification'
    CHECK(status IN ('pending_verification','active','suspended','revoked')),
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(artist_id,payout_provider,provider_recipient_reference)
);
CREATE INDEX IF NOT EXISTS idx_partner_ai_payout_methods_artist
  ON partner_ai_payout_methods(artist_id,status);

CREATE TABLE IF NOT EXISTS partner_ai_payout_requests (
  id TEXT PRIMARY KEY NOT NULL,
  artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE RESTRICT,
  payout_method_id TEXT NOT NULL REFERENCES partner_ai_payout_methods(id) ON DELETE RESTRICT,
  amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
  currency TEXT NOT NULL CHECK(length(currency)=3),
  idempotency_key TEXT NOT NULL UNIQUE,
  provider_reference TEXT,
  provider_transaction_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK(status IN ('pending_approval','approved','processing','paid','failed','cancelled','reversed')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  paid_at TEXT,
  failure_reason TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_partner_ai_payout_requests_status
  ON partner_ai_payout_requests(status,created_at);

CREATE TABLE IF NOT EXISTS partner_finance_audit_events (
  id TEXT PRIMARY KEY NOT NULL,
  partner_id TEXT REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_reference TEXT NOT NULL,
  details_json TEXT CHECK(details_json IS NULL OR json_valid(details_json)),
  created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS trg_partner_finance_audit_no_update
  BEFORE UPDATE ON partner_finance_audit_events BEGIN
    SELECT RAISE(ABORT,'partner finance audit events are append-only');
  END;
CREATE TRIGGER IF NOT EXISTS trg_partner_finance_audit_no_delete
  BEFORE DELETE ON partner_finance_audit_events BEGIN
    SELECT RAISE(ABORT,'partner finance audit events are append-only');
  END;

-- A receipt must belong to the invoice's partner and use the invoice currency.
CREATE TRIGGER IF NOT EXISTS trg_partner_receipt_matches_invoice_insert
  BEFORE INSERT ON partner_payment_receipts BEGIN
    SELECT CASE WHEN NOT EXISTS (
      SELECT 1 FROM partner_billing_invoices i
      WHERE i.id=NEW.invoice_id AND i.partner_id=NEW.partner_id AND i.currency=NEW.currency
    ) THEN RAISE(ABORT,'payment receipt does not match invoice partner/currency') END;
  END;

-- Direct inserts cannot bypass the confirmed-cash requirement either.
CREATE TRIGGER IF NOT EXISTS trg_partner_invoice_paid_requires_cash_insert
  BEFORE INSERT ON partner_billing_invoices
  WHEN NEW.status='paid' BEGIN
    SELECT RAISE(ABORT,'invoice cannot be created as paid before confirmed receipts cover the full amount');
  END;

-- Marking an invoice paid requires the full invoiced amount in confirmed receipts.
CREATE TRIGGER IF NOT EXISTS trg_partner_invoice_paid_requires_cash
  BEFORE UPDATE OF status ON partner_billing_invoices
  WHEN NEW.status='paid' AND OLD.status!='paid' BEGIN
    SELECT CASE WHEN COALESCE((
      SELECT SUM(amount_minor) FROM partner_payment_receipts
      WHERE invoice_id=NEW.id AND status='confirmed' AND currency=NEW.currency
    ),0) < NEW.amount_minor
    THEN RAISE(ABORT,'invoice cannot be marked paid before confirmed receipts cover the full amount') END;
  END;

-- A royalty posting is rejected unless the exact invoice is fully paid and its receipt
-- is confirmed. Duplicate allocation postings are prevented by the unique constraint.
CREATE TRIGGER IF NOT EXISTS trg_partner_ai_posting_requires_confirmed_cash
  BEFORE INSERT ON partner_ai_royalty_postings BEGIN
    SELECT CASE WHEN NOT EXISTS (
      SELECT 1
      FROM partner_billing_invoices i
      JOIN partner_payment_receipts p ON p.invoice_id=i.id
      JOIN partner_royalty_calculation_runs r ON r.id=NEW.calculation_run_id
      JOIN partner_royalty_allocations a ON a.id=NEW.allocation_id AND a.calculation_run_id=r.id
      WHERE i.id=NEW.invoice_id AND i.partner_id=NEW.partner_id
        AND p.id=NEW.payment_receipt_id AND p.partner_id=NEW.partner_id
        AND p.status='confirmed' AND p.currency=NEW.currency
        AND i.status='paid' AND i.currency=NEW.currency
        AND r.partner_id=NEW.partner_id AND r.run_type='production'
        AND r.status IN ('approved','posted')
        AND a.allocation_status IN ('approved','payable','settled')
        AND a.net_allocation_minor>=NEW.amount_minor
    ) THEN RAISE(ABORT,'royalty posting requires a paid invoice, confirmed receipt and approved production allocation') END;
  END;

CREATE TRIGGER IF NOT EXISTS trg_partner_ai_postings_no_delete
  BEFORE DELETE ON partner_ai_royalty_postings BEGIN
    SELECT RAISE(ABORT,'partner AI royalty postings cannot be deleted; use reversal entries');
  END;
