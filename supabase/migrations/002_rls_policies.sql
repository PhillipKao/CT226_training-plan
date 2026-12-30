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
