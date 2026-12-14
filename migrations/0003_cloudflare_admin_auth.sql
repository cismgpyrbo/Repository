-- Cloudflare-native administrator authentication foundation.
-- This migration is additive: it does not alter blog_admins, existing content,
-- Supabase Auth users, or Supabase Storage.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS blog_admin_credentials (
  user_id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL DEFAULT 310000,
  password_algorithm TEXT NOT NULL DEFAULT 'PBKDF2-SHA256',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (user_id) REFERENCES blog_admins(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS blog_admin_sessions (
  session_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (user_id) REFERENCES blog_admins(user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_blog_admin_sessions_user
  ON blog_admin_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_blog_admin_sessions_expiry
  ON blog_admin_sessions(expires_at);

CREATE TABLE IF NOT EXISTS blog_auth_attempts (
  attempt_key TEXT PRIMARY KEY,
  window_started_at TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  blocked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
