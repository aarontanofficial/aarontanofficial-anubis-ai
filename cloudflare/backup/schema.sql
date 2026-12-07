PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backup_manifests (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('supabase','github','desktop')),
  backup_kind TEXT NOT NULL CHECK (backup_kind IN ('metadata','encrypted_archive','source_snapshot')),
  created_at TEXT NOT NULL,
  byte_size INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
  checksum_sha256 TEXT,
  storage_location TEXT,
  encryption_version TEXT,
  status TEXT NOT NULL CHECK (status IN ('planned','created','verified','failed','expired')),
  notes TEXT,
  inserted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_backup_manifests_created_at
  ON backup_manifests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_backup_manifests_source_status
  ON backup_manifests(source,status);

CREATE TABLE IF NOT EXISTS sync_state (
  source TEXT PRIMARY KEY CHECK (source IN ('supabase','github','desktop')),
  last_attempt_at TEXT,
  last_success_at TEXT,
  cursor TEXT,
  status TEXT NOT NULL DEFAULT 'not_configured'
    CHECK (status IN ('not_configured','idle','running','healthy','degraded','failed')),
  detail TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS recovery_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL CHECK (event_type IN ('backup_verified','restore_started','restore_completed','restore_failed','integrity_check')),
  source TEXT NOT NULL,
  manifest_id TEXT,
  occurred_at TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ok','warning','failed')),
  detail TEXT,
  FOREIGN KEY(manifest_id) REFERENCES backup_manifests(id)
);

INSERT OR IGNORE INTO schema_migrations(version,description)
VALUES (1,'Initial ANUBIS backup metadata schema');

INSERT OR IGNORE INTO sync_state(source,status,detail)
VALUES
 ('supabase','not_configured','Primary database remains Supabase; backup export is not connected yet.'),
 ('github','not_configured','Source versioning is managed by the existing GitHub repository.'),
 ('desktop','not_configured','Local encrypted archive integration is not configured yet.');
