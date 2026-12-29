-- NileSoniq Partner Platform — D1 migration v1
-- DRAFT ONLY: reviewed against the current production schema on 2026-12-30.
-- This file creates NEW partner_* tables only. It does not alter existing tables,
-- indexes, triggers, artist balances, rights records, downloads, withdrawals or PesaJet data.
-- DO NOT APPLY to production until the migration is reviewed, tested on a clone/staging
-- database, backed up, and explicitly approved by NileSoniq.

-- Existing referenced parent tables confirmed in D1:
-- songs(id), artists(id), song_rightsholders(id)
-- All IDs are TEXT in the existing schema.

CREATE TABLE IF NOT EXISTS partner_accounts (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  registration_country TEXT,
  registration_number TEXT,
  website_url TEXT,
  primary_contact_name TEXT,
  primary_contact_email TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','active','suspended','terminated')),
  approved_by TEXT,
  approved_at TEXT,
  suspension_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS partner_credentials (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  credential_label TEXT NOT NULL,
  credential_hash TEXT NOT NULL UNIQUE,
  environment TEXT NOT NULL CHECK (environment IN ('sandbox','production')),
  scopes_json TEXT NOT NULL CHECK (json_valid(scopes_json)),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked','expired')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT,
  last_used_at TEXT,
  revoked_at TEXT,
  revoked_by TEXT,
  key_version TEXT
);

CREATE TABLE IF NOT EXISTS partner_agreements (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  agreement_version TEXT NOT NULL,
  agreement_type TEXT NOT NULL CHECK (agreement_type IN ('master_partner','service_addendum','other')),
  document_reference TEXT NOT NULL,
  document_hash TEXT NOT NULL CHECK (length(document_hash) = 64),
  signed_at TEXT NOT NULL,
  effective_at TEXT NOT NULL,
  expires_at TEXT,
  terminated_at TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','executed','expired','terminated','disputed')),
  signed_by_partner TEXT NOT NULL,
  accepted_by_nilesoniq TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (partner_id, agreement_type, agreement_version)
);

CREATE TABLE IF NOT EXISTS partner_commercial_schedules (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  agreement_id TEXT NOT NULL REFERENCES partner_agreements(id) ON DELETE RESTRICT,
  schedule_version TEXT NOT NULL,
  pricing_model TEXT NOT NULL
    CHECK (pricing_model IN ('per_event','revenue_share','fixed_fee','minimum_guarantee','hybrid')),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  effective_at TEXT NOT NULL,
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','approved','active','expired','superseded')),
  gross_basis_definition TEXT,
  deduction_rules_json TEXT NOT NULL CHECK (json_valid(deduction_rules_json)),
  fx_rule_json TEXT CHECK (fx_rule_json IS NULL OR json_valid(fx_rule_json)),
  rounding_rule TEXT NOT NULL,
  reporting_frequency TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (partner_id, schedule_version)
);

CREATE TABLE IF NOT EXISTS partner_schedule_rules (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  schedule_id TEXT NOT NULL REFERENCES partner_commercial_schedules(id) ON DELETE RESTRICT,
  use_type TEXT NOT NULL CHECK (use_type IN ('ai_playback','ai_training')),
  event_type TEXT,
  rate_amount_minor INTEGER CHECK (rate_amount_minor IS NULL OR rate_amount_minor >= 0),
  rate_basis TEXT CHECK (rate_basis IS NULL OR rate_basis IN ('per_event','per_second','per_minute','per_unit')),
  revenue_share_bps INTEGER CHECK (revenue_share_bps IS NULL OR revenue_share_bps BETWEEN 0 AND 10000),
  fixed_amount_minor INTEGER CHECK (fixed_amount_minor IS NULL OR fixed_amount_minor >= 0),
  minimum_amount_minor INTEGER CHECK (minimum_amount_minor IS NULL OR minimum_amount_minor >= 0),
  maximum_amount_minor INTEGER CHECK (maximum_amount_minor IS NULL OR maximum_amount_minor >= 0),
  allocation_rule_json TEXT NOT NULL CHECK (json_valid(allocation_rule_json)),
  effective_at TEXT NOT NULL,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS partner_catalogue_grants (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  agreement_id TEXT NOT NULL REFERENCES partner_agreements(id) ON DELETE RESTRICT,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('all_eligible','song','artist','approved_collection')),
  song_id TEXT REFERENCES songs(id) ON DELETE RESTRICT,
  artist_id TEXT REFERENCES artists(id) ON DELETE RESTRICT,
  collection_reference TEXT,
  use_type TEXT NOT NULL CHECK (use_type IN ('ai_playback','ai_training')),
  territory TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','suspended','revoked','expired')),
  approved_by TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (
    (scope_type = 'all_eligible' AND song_id IS NULL AND artist_id IS NULL AND collection_reference IS NULL)
    OR (scope_type = 'song' AND song_id IS NOT NULL AND artist_id IS NULL AND collection_reference IS NULL)
    OR (scope_type = 'artist' AND song_id IS NULL AND artist_id IS NOT NULL AND collection_reference IS NULL)
    OR (scope_type = 'approved_collection' AND song_id IS NULL AND artist_id IS NULL AND collection_reference IS NOT NULL)
  )
);

-- Persist point-in-time decisions separately from rights state-change audit events.
-- A decision never creates or grants an underlying song permission.
CREATE TABLE IF NOT EXISTS partner_rights_decisions (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE RESTRICT,
  use_type TEXT NOT NULL CHECK (use_type IN ('ai_playback','ai_training')),
  territory TEXT NOT NULL,
  eligible INTEGER NOT NULL CHECK (eligible IN (0,1)),
  decision_code TEXT NOT NULL,
  rights_snapshot_hash TEXT NOT NULL CHECK (length(rights_snapshot_hash) = 64),
  checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  valid_until TEXT,
  request_id TEXT
);

CREATE TABLE IF NOT EXISTS partner_playback_sessions (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE RESTRICT,
  permission_type TEXT NOT NULL CHECK (permission_type = 'ai_playback'),
  rights_decision_id TEXT NOT NULL REFERENCES partner_rights_decisions(id) ON DELETE RESTRICT,
  territory TEXT NOT NULL,
  client_request_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'authorised'
    CHECK (status IN ('authorised','expired','revoked','denied')),
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  media_token_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (partner_id, client_request_id)
);

CREATE TABLE IF NOT EXISTS partner_usage_report_batches (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  report_id TEXT NOT NULL,
  report_version INTEGER NOT NULL CHECK (report_version > 0),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  payload_reference TEXT NOT NULL,
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','processing','accepted','partially_accepted','rejected','reconciliation_required')),
  event_count INTEGER NOT NULL DEFAULT 0 CHECK (event_count >= 0),
  accepted_count INTEGER NOT NULL DEFAULT 0 CHECK (accepted_count >= 0),
  rejected_count INTEGER NOT NULL DEFAULT 0 CHECK (rejected_count >= 0),
  correction_of_batch_id TEXT REFERENCES partner_usage_report_batches(id) ON DELETE RESTRICT,
  processing_summary TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (partner_id, report_id, report_version),
  CHECK (period_end > period_start),
  CHECK (accepted_count + rejected_count <= event_count)
);

CREATE TABLE IF NOT EXISTS partner_usage_events (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  report_batch_id TEXT NOT NULL REFERENCES partner_usage_report_batches(id) ON DELETE RESTRICT,
  partner_event_id TEXT NOT NULL,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE RESTRICT,
  playback_session_id TEXT REFERENCES partner_playback_sessions(id) ON DELETE RESTRICT,
  rights_decision_id TEXT REFERENCES partner_rights_decisions(id) ON DELETE RESTRICT,
  use_type TEXT NOT NULL CHECK (use_type IN ('ai_playback','ai_training')),
  event_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  territory TEXT,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  measurement_json TEXT CHECK (measurement_json IS NULL OR json_valid(measurement_json)),
  validation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (validation_status IN ('pending','accepted','rejected','held')),
  rejection_code TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (partner_id, partner_event_id)
);

CREATE TABLE IF NOT EXISTS partner_royalty_calculation_runs (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  schedule_id TEXT NOT NULL REFERENCES partner_commercial_schedules(id) ON DELETE RESTRICT,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  calculation_version TEXT NOT NULL,
  run_type TEXT NOT NULL CHECK (run_type IN ('dry_run','production')),
  status TEXT NOT NULL
    CHECK (status IN ('calculated','review_required','approved','rejected','posted')),
  source_batch_ids_json TEXT NOT NULL CHECK (json_valid(source_batch_ids_json)),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  fx_reference TEXT,
  gross_amount_minor INTEGER NOT NULL CHECK (gross_amount_minor >= 0),
  deductions_amount_minor INTEGER NOT NULL CHECK (deductions_amount_minor >= 0),
  net_amount_minor INTEGER NOT NULL CHECK (net_amount_minor >= 0),
  calculation_inputs_hash TEXT NOT NULL CHECK (length(calculation_inputs_hash) = 64),
  calculated_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (period_end > period_start),
  CHECK (gross_amount_minor >= deductions_amount_minor OR net_amount_minor = 0)
);

CREATE TABLE IF NOT EXISTS partner_royalty_allocations (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  calculation_run_id TEXT NOT NULL REFERENCES partner_royalty_calculation_runs(id) ON DELETE RESTRICT,
  usage_event_id TEXT REFERENCES partner_usage_events(id) ON DELETE RESTRICT,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE RESTRICT,
  rights_category TEXT NOT NULL CHECK (rights_category IN ('master','composition','other_approved')),
  rightsholder_record_id TEXT REFERENCES song_rightsholders(id) ON DELETE RESTRICT,
  payee_reference TEXT,
  ownership_bps INTEGER CHECK (ownership_bps IS NULL OR ownership_bps BETWEEN 0 AND 10000),
  pool_amount_minor INTEGER NOT NULL CHECK (pool_amount_minor >= 0),
  gross_allocation_minor INTEGER NOT NULL CHECK (gross_allocation_minor >= 0),
  deductions_minor INTEGER NOT NULL CHECK (deductions_minor >= 0),
  net_allocation_minor INTEGER NOT NULL CHECK (net_allocation_minor >= 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  allocation_status TEXT NOT NULL DEFAULT 'calculated'
    CHECK (allocation_status IN ('calculated','approved','held','payable','settled','reversed')),
  hold_reason_code TEXT,
  rights_snapshot_reference TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (gross_allocation_minor >= deductions_minor OR net_allocation_minor = 0)
);

CREATE TABLE IF NOT EXISTS partner_royalty_adjustments (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  calculation_run_id TEXT NOT NULL REFERENCES partner_royalty_calculation_runs(id) ON DELETE RESTRICT,
  allocation_id TEXT REFERENCES partner_royalty_allocations(id) ON DELETE RESTRICT,
  adjustment_type TEXT NOT NULL
    CHECK (adjustment_type IN ('correction','refund','chargeback','reversal','manual')),
  amount_minor INTEGER NOT NULL,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  reason_code TEXT NOT NULL,
  evidence_reference TEXT,
  created_by TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS partner_statements (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  calculation_run_id TEXT NOT NULL REFERENCES partner_royalty_calculation_runs(id) ON DELETE RESTRICT,
  statement_number TEXT NOT NULL,
  statement_version INTEGER NOT NULL CHECK (statement_version > 0),
  statement_type TEXT NOT NULL CHECK (statement_type IN ('partner','rightsholder')),
  payee_reference TEXT,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  total_gross_minor INTEGER NOT NULL CHECK (total_gross_minor >= 0),
  total_deductions_minor INTEGER NOT NULL CHECK (total_deductions_minor >= 0),
  total_net_minor INTEGER NOT NULL CHECK (total_net_minor >= 0),
  document_reference TEXT,
  document_hash TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','approved','issued','superseded','disputed')),
  issued_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (statement_number, statement_version),
  CHECK ((statement_type = 'partner' AND payee_reference IS NULL)
      OR (statement_type = 'rightsholder' AND payee_reference IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS partner_settlements (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  statement_id TEXT NOT NULL REFERENCES partner_statements(id) ON DELETE RESTRICT,
  settlement_reference TEXT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval','approved','processing','paid','failed','cancelled','reconciled')),
  approved_by TEXT,
  approved_at TEXT,
  paid_at TEXT,
  reconciled_by TEXT,
  reconciled_at TEXT,
  failure_reason_code TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS partner_api_audit_events (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  credential_id TEXT REFERENCES partner_credentials(id) ON DELETE RESTRICT,
  request_id TEXT,
  event_type TEXT NOT NULL,
  endpoint TEXT,
  song_id TEXT REFERENCES songs(id) ON DELETE RESTRICT,
  use_type TEXT,
  decision TEXT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('partner','system','admin')),
  actor_reference TEXT,
  event_details_json TEXT CHECK (event_details_json IS NULL OR json_valid(event_details_json)),
  occurred_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS partner_idempotency_keys (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  operation_scope TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  response_status INTEGER,
  response_reference TEXT,
  status TEXT NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing','completed','failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  UNIQUE (partner_id, operation_scope, idempotency_key)
);

-- Lookup and reconciliation indexes.
CREATE INDEX IF NOT EXISTS idx_partner_accounts_status ON partner_accounts(status);
CREATE INDEX IF NOT EXISTS idx_partner_credentials_partner_env_status ON partner_credentials(partner_id, environment, status);
CREATE INDEX IF NOT EXISTS idx_partner_agreements_partner_status_dates ON partner_agreements(partner_id, status, effective_at);
CREATE INDEX IF NOT EXISTS idx_partner_schedules_partner_status_dates ON partner_commercial_schedules(partner_id, status, effective_at);
CREATE INDEX IF NOT EXISTS idx_partner_schedule_rules_schedule_use_dates ON partner_schedule_rules(schedule_id, use_type, effective_at);
CREATE INDEX IF NOT EXISTS idx_partner_grants_partner_use_status ON partner_catalogue_grants(partner_id, use_type, status, starts_at);
CREATE INDEX IF NOT EXISTS idx_partner_grants_song_use_status ON partner_catalogue_grants(song_id, use_type, status);
CREATE INDEX IF NOT EXISTS idx_partner_grants_artist_use_status ON partner_catalogue_grants(artist_id, use_type, status);
CREATE INDEX IF NOT EXISTS idx_partner_rights_decisions_partner_song_time ON partner_rights_decisions(partner_id, song_id, use_type, checked_at);
CREATE INDEX IF NOT EXISTS idx_partner_sessions_partner_song_status_expiry ON partner_playback_sessions(partner_id, song_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_partner_batches_partner_period ON partner_usage_report_batches(partner_id, period_start, period_end);
CREATE INDEX IF NOT EXISTS idx_partner_events_batch_status ON partner_usage_events(report_batch_id, validation_status);
CREATE INDEX IF NOT EXISTS idx_partner_events_partner_song_use_time ON partner_usage_events(partner_id, song_id, use_type, occurred_at);
CREATE INDEX IF NOT EXISTS idx_partner_runs_partner_period_status ON partner_royalty_calculation_runs(partner_id, period_start, period_end, status);
CREATE INDEX IF NOT EXISTS idx_partner_allocations_run_status ON partner_royalty_allocations(calculation_run_id, allocation_status);
CREATE INDEX IF NOT EXISTS idx_partner_allocations_payee_status ON partner_royalty_allocations(payee_reference, allocation_status);
CREATE INDEX IF NOT EXISTS idx_partner_allocations_song_right ON partner_royalty_allocations(song_id, rights_category);
CREATE INDEX IF NOT EXISTS idx_partner_adjustments_partner_time ON partner_royalty_adjustments(partner_id, created_at);
CREATE INDEX IF NOT EXISTS idx_partner_statements_partner_status_time ON partner_statements(partner_id, status, issued_at);
CREATE INDEX IF NOT EXISTS idx_partner_settlements_partner_status_time ON partner_settlements(partner_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_partner_audit_partner_time ON partner_api_audit_events(partner_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_partner_audit_request ON partner_api_audit_events(request_id);
CREATE INDEX IF NOT EXISTS idx_partner_idempotency_expiry ON partner_idempotency_keys(expires_at);

-- Append-only audit records. Application roles must not be able to bypass these triggers.
CREATE TRIGGER IF NOT EXISTS trg_partner_api_audit_no_update
BEFORE UPDATE ON partner_api_audit_events
BEGIN SELECT RAISE(ABORT, 'partner_api_audit_events are append-only'); END;

CREATE TRIGGER IF NOT EXISTS trg_partner_api_audit_no_delete
BEFORE DELETE ON partner_api_audit_events
BEGIN SELECT RAISE(ABORT, 'partner_api_audit_events are append-only'); END;
