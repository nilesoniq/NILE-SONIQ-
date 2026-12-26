-- NileSoniQ AI customer foundation — staging only
-- Apply to D1 database: nilesoniq-ai-customers-staging
-- Customer media is private in R2 bucket: nilesoniq-ai-customer-staging

CREATE TABLE IF NOT EXISTS ai_customers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name TEXT,
  country_code TEXT,
  status TEXT NOT NULL DEFAULT 'pending_verification'
    CHECK(status IN ('pending_verification','active','suspended','deleted')),
  email_verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ai_customer_sessions (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES ai_customers(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  last_seen_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ai_sessions_customer
  ON ai_customer_sessions(customer_id, expires_at);

CREATE TABLE IF NOT EXISTS ai_workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_customer_id TEXT NOT NULL REFERENCES ai_customers(id),
  plan_code TEXT NOT NULL DEFAULT 'free',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK(status IN ('active','suspended','deleted'))
);

CREATE TABLE IF NOT EXISTS ai_workspace_members (
  workspace_id TEXT NOT NULL REFERENCES ai_workspaces(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES ai_customers(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'owner'
    CHECK(role IN ('owner','admin','analyst','viewer')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(workspace_id, customer_id)
);

CREATE TABLE IF NOT EXISTS ai_uploads (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES ai_workspaces(id),
  customer_id TEXT NOT NULL REFERENCES ai_customers(id),
  object_key TEXT NOT NULL UNIQUE,
  media_type TEXT NOT NULL CHECK(media_type IN ('audio','artwork')),
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK(byte_size > 0),
  sha256 TEXT,
  status TEXT NOT NULL DEFAULT 'created'
    CHECK(status IN ('created','uploaded','rejected','deleted')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ai_uploads_customer
  ON ai_uploads(customer_id, created_at);

CREATE TABLE IF NOT EXISTS ai_analyses (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES ai_workspaces(id),
  customer_id TEXT NOT NULL REFERENCES ai_customers(id),
  upload_id TEXT NOT NULL REFERENCES ai_uploads(id),
  media_type TEXT NOT NULL CHECK(media_type IN ('audio','artwork')),
  status TEXT NOT NULL DEFAULT 'created'
    CHECK(status IN ('created','uploaded','queued','processing','completed','failed','rejected')),
  assessment TEXT
    CHECK(assessment IS NULL OR assessment IN ('human_created','ai_assisted','ai_generated','inconclusive')),
  score REAL,
  confidence TEXT
    CHECK(confidence IS NULL OR confidence IN ('low','medium','high')),
  model_version TEXT,
  limitations_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ai_analyses_customer
  ON ai_analyses(customer_id, created_at);

CREATE TABLE IF NOT EXISTS ai_audit_events (
  id TEXT PRIMARY KEY,
  actor_customer_id TEXT,
  workspace_id TEXT,
  event_type TEXT NOT NULL,
  event_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_audit_events_created
  ON ai_audit_events(created_at);
