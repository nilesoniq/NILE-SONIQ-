-- NileSoniq Partner API quotas and abuse monitoring — staging-first migration.
-- Adds only partner_* tables. Do not apply to production without separate approval.

CREATE TABLE IF NOT EXISTS partner_api_quota_policies (
  partner_id TEXT PRIMARY KEY NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  requests_per_minute INTEGER NOT NULL DEFAULT 120 CHECK (requests_per_minute BETWEEN 1 AND 10000),
  playback_authorizations_per_day INTEGER NOT NULL DEFAULT 1200 CHECK (playback_authorizations_per_day BETWEEN 1 AND 1000000),
  usage_events_per_day INTEGER NOT NULL DEFAULT 10000 CHECK (usage_events_per_day BETWEEN 1 AND 1000000),
  media_deliveries_per_day INTEGER NOT NULL DEFAULT 1200 CHECK (media_deliveries_per_day BETWEEN 1 AND 1000000),
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS partner_api_quota_counters (
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  metric TEXT NOT NULL CHECK (metric IN ('requests_minute','playback_authorizations_day','usage_events_day','media_deliveries_day')),
  window_start TEXT NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (partner_id, metric)
);

CREATE TABLE IF NOT EXISTS partner_api_quota_alerts (
  id TEXT PRIMARY KEY NOT NULL,
  partner_id TEXT NOT NULL REFERENCES partner_accounts(id) ON DELETE RESTRICT,
  metric TEXT NOT NULL CHECK (metric IN ('requests_minute','playback_authorizations_day','usage_events_day','media_deliveries_day')),
  window_start TEXT NOT NULL,
  limit_value INTEGER NOT NULL CHECK (limit_value > 0),
  attempted_value INTEGER NOT NULL CHECK (attempted_value > 0),
  endpoint TEXT,
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (partner_id, metric, window_start)
);

CREATE INDEX IF NOT EXISTS idx_partner_quota_alerts_partner_time
  ON partner_api_quota_alerts(partner_id, occurred_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_partner_quota_alerts_no_update
BEFORE UPDATE ON partner_api_quota_alerts
BEGIN SELECT RAISE(ABORT, 'partner_api_quota_alerts are append-only'); END;

CREATE TRIGGER IF NOT EXISTS trg_partner_quota_alerts_no_delete
BEFORE DELETE ON partner_api_quota_alerts
BEGIN SELECT RAISE(ABORT, 'partner_api_quota_alerts are append-only'); END;
