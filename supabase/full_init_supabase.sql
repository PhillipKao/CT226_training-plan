-- =============================================================================
-- 001_init.sql — Personal Triathlon Training Management System Schema
-- Compatible with PostgreSQL 15+ (Supabase / Neon / Self-hosted) & PGlite
-- Every user-owned record is bound to owner_id.
-- =============================================================================

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '運動員',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '運動員',
  timezone TEXT NOT NULL DEFAULT 'Asia/Taipei',
  context_md TEXT,
  training_zones JSONB NOT NULL DEFAULT '{}'::jsonb,
  race_targets JSONB NOT NULL DEFAULT '[]'::jsonb,
  schedule_time TEXT NOT NULL DEFAULT '21:30',
  ai_consent BOOLEAN NOT NULL DEFAULT FALSE,
  ai_consent_at TIMESTAMPTZ,
  weekly_limit_default INTEGER NOT NULL DEFAULT 600,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '主要訓練課表',
  timezone TEXT NOT NULL DEFAULT 'Asia/Taipei',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  weeks_meta JSONB NOT NULL DEFAULT '[]'::jsonb,
  days_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plans_owner ON plans(owner_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  external_session_id TEXT NOT NULL,
  date TEXT NOT NULL,
  original_date TEXT NOT NULL,
  week INTEGER NOT NULL,
  original_week INTEGER NOT NULL,
  type TEXT NOT NULL,
  minutes INTEGER,
  original_minutes INTEGER,
  description TEXT NOT NULL,
  original_description TEXT NOT NULL,
  slot TEXT NOT NULL DEFAULT 'flexible',
  optional BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending',
  status_reason TEXT,
  completed_at TIMESTAMPTZ,
  actual_minutes INTEGER,
  actual_distance_m INTEGER,
  rpe INTEGER,
  avg_hr INTEGER,
  avg_power INTEGER,
  fueling TEXT,
  notes TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  has_manual_adjustment BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_id, external_session_id)
);

CREATE INDEX IF NOT EXISTS idx_sessions_owner_date ON sessions(owner_id, date);
CREATE INDEX IF NOT EXISTS idx_sessions_owner_week ON sessions(owner_id, week);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  parent_external_id TEXT,
  is_multisport_parent BOOLEAN NOT NULL DEFAULT FALSE,
  activity_date TEXT NOT NULL,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  crosses_midnight BOOLEAN NOT NULL DEFAULT FALSE,
  sport_type TEXT NOT NULL,
  title TEXT,
  minutes INTEGER,
  distance_m INTEGER,
  avg_hr INTEGER,
  avg_power INTEGER,
  rpe INTEGER,
  raw_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  confirmation_status TEXT NOT NULL DEFAULT 'pending_confirm',
  multisport_count_mode TEXT NOT NULL DEFAULT 'split',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_id, source, external_id)
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_owner_date ON activity_logs(owner_id, activity_date);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_log_id TEXT NOT NULL REFERENCES activity_logs(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  match_type TEXT NOT NULL DEFAULT 'candidate',
  status TEXT NOT NULL DEFAULT 'pending',
  count_in_actual BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_id, activity_log_id)
);

CREATE INDEX IF NOT EXISTS idx_matches_owner_session ON matches(owner_id, session_id);

CREATE TABLE IF NOT EXISTS daily_checkins (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  rest_checked BOOLEAN NOT NULL DEFAULT FALSE,
  sleep_hours DOUBLE PRECISION,
  fatigue INTEGER,
  pain_area TEXT,
  pain_affects_form BOOLEAN,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_id, date)
);

CREATE INDEX IF NOT EXISTS idx_daily_checkins_owner_date ON daily_checkins(owner_id, date);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  review_date TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  data_cutoff_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing JSONB NOT NULL DEFAULT '[]'::jsonb,
  tomorrow TEXT NOT NULL,
  proposal JSONB,
  proposal_status TEXT NOT NULL DEFAULT 'none',
  model_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_id, review_date, version)
);

CREATE INDEX IF NOT EXISTS idx_reviews_owner_date ON reviews(owner_id, review_date);

CREATE TABLE IF NOT EXISTS changes (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  review_id TEXT REFERENCES reviews(id) ON DELETE SET NULL,
  change_type TEXT NOT NULL,
  before_snapshot JSONB NOT NULL,
  after_snapshot JSONB NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reverted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_changes_owner_created ON changes(owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS job_runs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL,
  target_date TEXT NOT NULL,
  input_version TEXT NOT NULL,
  lock_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'running',
  attempt INTEGER NOT NULL DEFAULT 1,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  data_cutoff_at TIMESTAMPTZ NOT NULL,
  sync_status TEXT,
  analysis_status TEXT,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_job_runs_owner_date ON job_runs(owner_id, target_date DESC);

CREATE TABLE IF NOT EXISTS oauth_connections (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  encrypted_access_token TEXT,
  encrypted_refresh_token TEXT,
  token_expires_at TIMESTAMPTZ,
  scopes TEXT,
  available_tools JSONB NOT NULL DEFAULT '[]'::jsonb,
  pkce_verifier_enc TEXT,
  oauth_state TEXT,
  dynamic_client_enc TEXT,
  status TEXT NOT NULL DEFAULT 'disconnected',
  last_sync_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_id, provider)
);


-- =============================================================================
-- 002_rls_policies.sql — Row Level Security Policies for Supabase / PostgreSQL
-- Enforces strict per-owner isolation and prohibits anonymous reads/writes.
-- Run this migration on Supabase / PostgreSQL after 001_init.sql.
-- =============================================================================

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_connections ENABLE ROW LEVEL SECURITY;

-- Helper expression: supports either Supabase auth.uid() or server session app.current_user_id
CREATE OR REPLACE FUNCTION app_current_owner_id() RETURNS TEXT AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_user_id', true), ''),
    NULLIF(current_setting('request.jwt.claim.sub', true), '')
  );
$$ LANGUAGE SQL STABLE;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'profiles',
    'plans',
    'sessions',
    'activity_logs',
    'matches',
    'daily_checkins',
    'reviews',
    'changes',
    'job_runs',
    'oauth_connections'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS owner_isolation_select ON %I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS owner_isolation_insert ON %I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS owner_isolation_update ON %I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS owner_isolation_delete ON %I;', tbl);

    EXECUTE format(
      'CREATE POLICY owner_isolation_select ON %I FOR SELECT USING (owner_id = app_current_owner_id());',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY owner_isolation_insert ON %I FOR INSERT WITH CHECK (owner_id = app_current_owner_id());',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY owner_isolation_update ON %I FOR UPDATE USING (owner_id = app_current_owner_id()) WITH CHECK (owner_id = app_current_owner_id());',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY owner_isolation_delete ON %I FOR DELETE USING (owner_id = app_current_owner_id());',
      tbl
    );
  END LOOP;
END $$;


-- 003_coros_dcr.sql — Add encrypted storage for RFC 7591 Dynamic Client Registration credentials
ALTER TABLE oauth_connections ADD COLUMN IF NOT EXISTS dynamic_client_enc TEXT;
