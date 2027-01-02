export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS tenants (
  tenant_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('student', 'admin')),
  state TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id)
);

CREATE INDEX IF NOT EXISTS sessions_token_hash_idx ON sessions(token_hash);

CREATE TABLE IF NOT EXISTS workspaces (
  workspace_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  state TEXT NOT NULL,
  limits_json TEXT NOT NULL,
  private_network_id TEXT NOT NULL,
  storage_used_bytes INTEGER NOT NULL DEFAULT 0,
  database_id TEXT,
  active_deployment_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS preflight_audits (
  submission_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  repository_ref TEXT NOT NULL,
  commit_sha TEXT,
  outcome TEXT NOT NULL,
  findings_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS preflight_audits_immutable_update
BEFORE UPDATE ON preflight_audits
BEGIN
  SELECT RAISE(ABORT, 'preflight audit outcomes are immutable');
END;

CREATE TRIGGER IF NOT EXISTS preflight_audits_immutable_delete
BEFORE DELETE ON preflight_audits
BEGIN
  SELECT RAISE(ABORT, 'preflight audit outcomes are immutable');
END;

CREATE TABLE IF NOT EXISTS deployments (
  deployment_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  state TEXT NOT NULL,
  route_id TEXT,
  last_accessed_at TEXT,
  idle_since TEXT,
  idle_timeout_seconds INTEGER NOT NULL DEFAULT 900,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS heavy_tasks (
  task_id TEXT PRIMARY KEY,
  task_type TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT,
  outcome_summary TEXT,
  attempt INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 1,
  idempotency_key TEXT,
  worker_id TEXT,
  lease_expires_at TEXT,
  cancel_requested_at TEXT,
  timeout_ms INTEGER NOT NULL DEFAULT 60000,
  idempotent INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS quota_snapshots (
  snapshot_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  used_bytes INTEGER NOT NULL,
  limit_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS quota_snapshots_immutable_update
BEFORE UPDATE ON quota_snapshots
BEGIN
  SELECT RAISE(ABORT, 'quota snapshots are immutable');
END;

CREATE TRIGGER IF NOT EXISTS quota_snapshots_immutable_delete
BEFORE DELETE ON quota_snapshots
BEGIN
  SELECT RAISE(ABORT, 'quota snapshots are immutable');
END;
`;
