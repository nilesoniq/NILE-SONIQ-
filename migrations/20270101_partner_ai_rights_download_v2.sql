-- NileSoniq AI rights, download and commercial controls — additive migration v2
-- DRAFT: do not apply to production until tested on an isolated D1 clone and explicitly approved.
-- This migration adds new tables only. It does not rewrite existing rights, artist balances,
-- consumer downloads, payouts, PesaJet records, or the existing partner API tables.

PRAGMA foreign_keys = ON;

-- Every recorded master/composition rightsholder must have an independently reviewable
-- consent record for each AI use. An artist-level flag is not a substitute for these rows.
CREATE TABLE IF NOT EXISTS song_rightsholder_ai_consents (
  id TEXT PRIMARY KEY NOT NULL,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE RESTRICT,
  song_rightsholder_id TEXT NOT NULL REFERENCES song_rightsholders(id) ON DELETE RESTRICT,
  use_type TEXT NOT NULL CHECK (use_type IN ('ai_playback','ai_download','ai_training')),
  consent_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (consent_status IN ('pending','granted','rejected','revoked','expired')),
  territory TEXT NOT NULL DEFAULT 'WORLDWIDE',
  starts_at TEXT,
  expires_at TEXT,
  evidence_id TEXT NOT NULL REFERENCES rights_evidence(id) ON DELETE RESTRICT,
  submitted_by TEXT NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  review_note TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (expires_at IS NULL OR starts_at IS NULL OR datetime(expires_at) > datetime(starts_at))
);
CREATE INDEX IF NOT EXISTS idx_song_ai_consents_song_use
  ON song_rightsholder_ai_consents(song_id,use_type,consent_status);
CREATE INDEX IF NOT EXISTS idx_song_ai_consents_holder
  ON song_rightsholder_ai_consents(song_rightsholder_id,use_type,consent_status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pending_or_granted_song_holder_ai_consent
  ON song_rightsholder_ai_consents(song_rightsholder_id,use_type,territory)
  WHERE consent_status IN ('pending','granted');

CREATE TABLE IF NOT EXISTS song_ai_consent_events (
  id TEXT PRIMARY KEY NOT NULL,
  consent_id TEXT NOT NULL REFERENCES song_rightsholder_ai_consents(id) ON DELETE RESTRICT,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE RESTRICT,
  song_rightsholder_id TEXT NOT NULL REFERENCES song_rightsholders(id) ON DELETE RESTRICT,
  use_type TEXT NOT NULL CHECK (use_type IN ('ai_playback','ai_download','ai_training')),
  event_type TEXT NOT NULL CHECK (event_type IN ('submitted','granted','rejected','revoked','expired','evidence_replaced')),
  previous_status TEXT,
  new_status TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_song_ai_consent_events_song_time
  ON song_ai_consent_events(song_id,created_at);
CREATE TRIGGER IF NOT EXISTS trg_song_ai_consent_events_no_update
  BEFORE UPDATE ON song_ai_consent_events BEGIN
    SELECT RAISE(ABORT,'song_ai_consent_events are append-only');
  END;
CREATE TRIGGER IF NOT EXISTS trg_song_ai_consent_events_no_delete
  BEFORE DELETE ON song_ai_consent_events BEGIN
    SELECT RAISE(ABORT,'song_ai_consent_events are append-only');
  END;

-- Separate AI-download partner grants avoid treating ordinary paid_download as AI permission.
CREATE TABLE IF NOT EXISTS partner_ai_download_grants (
  id TEXT PRIMARY KEY NOT NULL,
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  agreement_id TEXT NOT NULL REFERENCES partner_agreements(id) ON DELETE RESTRICT,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('song','artist','all_eligible','approved_collection')),
  song_id TEXT REFERENCES songs(id) ON DELETE RESTRICT,
  artist_id TEXT REFERENCES artists(id) ON DELETE RESTRICT,
  collection_reference TEXT,
  territory TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','suspended','revoked','expired')),
  approved_by TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (
    (scope_type='song' AND song_id IS NOT NULL AND artist_id IS NULL AND collection_reference IS NULL)
    OR (scope_type='artist' AND song_id IS NULL AND artist_id IS NOT NULL AND collection_reference IS NULL)
    OR (scope_type='all_eligible' AND song_id IS NULL AND artist_id IS NULL AND collection_reference IS NULL)
    OR (scope_type='approved_collection' AND song_id IS NULL AND artist_id IS NULL AND collection_reference IS NOT NULL)
  ),
  CHECK (expires_at IS NULL OR datetime(expires_at) > datetime(starts_at))
);
CREATE INDEX IF NOT EXISTS idx_partner_ai_download_grants_partner_status
  ON partner_ai_download_grants(partner_id,status,starts_at,expires_at);

CREATE TABLE IF NOT EXISTS partner_ai_download_quota_policies (
  partner_id TEXT PRIMARY KEY NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  downloads_per_day INTEGER NOT NULL DEFAULT 1200 CHECK (downloads_per_day BETWEEN 1 AND 1000000),
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS partner_ai_download_quota_counters (
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  window_start TEXT NOT NULL,
  count INTEGER NOT NULL CHECK (count>=0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(partner_id,window_start)
);

-- Download tokens are short-lived, one-use and independent from playback sessions.
CREATE TABLE IF NOT EXISTS partner_ai_download_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  credential_id TEXT NOT NULL REFERENCES partner_credentials(id) ON DELETE RESTRICT,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE RESTRICT,
  grant_id TEXT NOT NULL REFERENCES partner_ai_download_grants(id) ON DELETE RESTRICT,
  client_request_id TEXT NOT NULL,
  territory TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'authorised'
    CHECK (status IN ('authorised','delivered','expired','revoked','failed')),
  media_token_hash TEXT NOT NULL,
  schedule_id TEXT NOT NULL REFERENCES partner_commercial_schedules(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL CHECK (length(currency)=3),
  price_amount_minor INTEGER NOT NULL CHECK (price_amount_minor>=0),
  rightsholder_pool_bps INTEGER NOT NULL CHECK (rightsholder_pool_bps BETWEEN 0 AND 10000),
  nilesoniq_share_bps INTEGER NOT NULL CHECK (nilesoniq_share_bps BETWEEN 0 AND 10000),
  price_version TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(partner_id,client_request_id)
);
CREATE INDEX IF NOT EXISTS idx_partner_ai_download_sessions_partner_status
  ON partner_ai_download_sessions(partner_id,status,expires_at);

-- Append-only delivery and billing facts. Amounts are snapshotted at delivery time;
-- a later commercial schedule cannot rewrite historical prices.
CREATE TABLE IF NOT EXISTS partner_ai_download_usage (
  id TEXT PRIMARY KEY NOT NULL,
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  session_id TEXT NOT NULL UNIQUE REFERENCES partner_ai_download_sessions(id) ON DELETE RESTRICT,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE RESTRICT,
  schedule_id TEXT REFERENCES partner_commercial_schedules(id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL CHECK (event_type IN ('delivered','failed')),
  territory TEXT NOT NULL,
  currency TEXT,
  price_amount_minor INTEGER CHECK (price_amount_minor IS NULL OR price_amount_minor >= 0),
  rightsholder_pool_bps INTEGER CHECK (rightsholder_pool_bps IS NULL OR rightsholder_pool_bps BETWEEN 0 AND 10000),
  nilesoniq_share_bps INTEGER CHECK (nilesoniq_share_bps IS NULL OR nilesoniq_share_bps BETWEEN 0 AND 10000),
  price_version TEXT,
  delivered_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_partner_ai_download_usage_partner_time
  ON partner_ai_download_usage(partner_id,delivered_at);
CREATE INDEX IF NOT EXISTS idx_partner_ai_download_usage_song_time
  ON partner_ai_download_usage(song_id,delivered_at);
CREATE TRIGGER IF NOT EXISTS trg_partner_ai_download_usage_no_update
  BEFORE UPDATE ON partner_ai_download_usage BEGIN
    SELECT RAISE(ABORT,'partner_ai_download_usage is append-only');
  END;
CREATE TRIGGER IF NOT EXISTS trg_partner_ai_download_usage_no_delete
  BEFORE DELETE ON partner_ai_download_usage BEGIN
    SELECT RAISE(ABORT,'partner_ai_download_usage is append-only');
  END;

-- Per-schedule AI download price. Currency is ISO-4217; amounts are minor units.
CREATE TABLE IF NOT EXISTS partner_ai_download_rates (
  id TEXT PRIMARY KEY NOT NULL,
  schedule_id TEXT NOT NULL REFERENCES partner_commercial_schedules(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL CHECK (length(currency)=3),
  price_amount_minor INTEGER NOT NULL CHECK (price_amount_minor>=0),
  rightsholder_pool_bps INTEGER NOT NULL CHECK (rightsholder_pool_bps BETWEEN 0 AND 10000),
  nilesoniq_share_bps INTEGER NOT NULL CHECK (nilesoniq_share_bps BETWEEN 0 AND 10000),
  price_version TEXT NOT NULL,
  effective_at TEXT NOT NULL,
  expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','expired','superseded')),
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (rightsholder_pool_bps+nilesoniq_share_bps=10000),
  CHECK (expires_at IS NULL OR datetime(expires_at)>datetime(effective_at)),
  UNIQUE(schedule_id,price_version)
);
CREATE INDEX IF NOT EXISTS idx_partner_ai_download_rates_active
  ON partner_ai_download_rates(schedule_id,status,effective_at,expires_at);
