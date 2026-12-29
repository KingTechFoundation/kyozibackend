-- ============================================================================
-- Kyozzi Investment Ltd — Loan Management Portal
-- Authentication & RBAC Schema for Supabase (PostgreSQL)
--
-- Scope: Authentication ONLY (branches, employees, branch access, sessions,
--        rate limiting, lockouts, and auth audit logs).
--
-- Run this entire file once in the Supabase SQL Editor.
-- Safe to re-run (uses IF NOT EXISTS and ON CONFLICT DO UPDATE for seeds).
--
-- Security model:
--   * RLS is enabled on ALL tables with NO anon/authenticated policies.
--   * Only the Express backend using SUPABASE_SERVICE_ROLE_KEY can access data.
--   * Employee PINs are NEVER stored in plaintext:
--       - pin_lookup_hash: HMAC-SHA256 blind index using server-side PIN_PEPPER
--         for O(1) indexed lookup when employees sign in with PIN + branch.
--       - pin_hash: per-employee random-salted scrypt hash verified with
--         constant-time comparison (crypto.timingSafeEqual).
--   * Session tokens are stored ONLY as SHA-256 hashes (token_hash).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Role Enum
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'employee_role') THEN
    CREATE TYPE public.employee_role AS ENUM (
      'cashier',
      'supervisor',
      'boss',
      'field_officer'
    );
  END IF;
END
$$;

-- ----------------------------------------------------------------------------
-- 2. Branches
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.branches (
  id          TEXT PRIMARY KEY,              -- Stable slug identifier (e.g. 'branch-natete')
  code        TEXT NOT NULL UNIQUE,          -- Short branch code (e.g. 'NAT')
  name        TEXT NOT NULL,
  description TEXT NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT branches_id_format CHECK (id ~ '^[a-z0-9-]+$'),
  CONSTRAINT branches_code_format CHECK (code ~ '^[A-Z0-9]{2,10}$')
);

-- Seed the two active Kyozzi Investment Ltd branches
INSERT INTO public.branches (id, code, name, description, is_active)
VALUES
  (
    'branch-natete',
    'NAT',
    'Natete Branch',
    'Access loan application services for Natete branch.',
    TRUE
  ),
  (
    'branch-yesu-amala',
    'YSA',
    'Yesu Amala Branch',
    'Access loan application services for Yesu Amala branch.',
    TRUE
  )
ON CONFLICT (id) DO UPDATE SET
  code        = EXCLUDED.code,
  name        = EXCLUDED.name,
  description = EXCLUDED.description,
  updated_at  = NOW();

-- ----------------------------------------------------------------------------
-- 3. Employees
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employees (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_code       TEXT NOT NULL UNIQUE,  -- Internal staff ID (e.g. 'KYZ-001')
  full_name           TEXT NOT NULL,
  role                public.employee_role NOT NULL,
  -- Server-keyed HMAC-SHA256 blind index of the 5-digit PIN for O(1) lookup
  pin_lookup_hash     TEXT NOT NULL UNIQUE,
  -- Per-employee random-salted scrypt hash: "scrypt$<N>$<r>$<p>$<saltHex>$<hashHex>"
  pin_hash            TEXT NOT NULL,
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  failed_attempts     INTEGER NOT NULL DEFAULT 0,
  lockout_count       INTEGER NOT NULL DEFAULT 0,
  locked_until        TIMESTAMPTZ NULL,
  last_login_at       TIMESTAMPTZ NULL,
  pin_updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by          UUID NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT employees_failed_attempts_non_negative CHECK (failed_attempts >= 0),
  CONSTRAINT employees_lockout_count_non_negative CHECK (lockout_count >= 0),
  CONSTRAINT employees_full_name_length CHECK (char_length(trim(full_name)) >= 2)
);

CREATE INDEX IF NOT EXISTS idx_employees_role_active
  ON public.employees (role)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_employees_locked_until
  ON public.employees (locked_until)
  WHERE locked_until IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. Employee <-> Branch Authorisation Mapping
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_branches (
  employee_id UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  branch_id   TEXT NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  assigned_by UUID NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (employee_id, branch_id)
);

CREATE INDEX IF NOT EXISTS idx_employee_branches_branch_id
  ON public.employee_branches (branch_id);

-- ----------------------------------------------------------------------------
-- 5. Sessions (server-side revocable HttpOnly cookie sessions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_sessions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id  UUID NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  branch_id    TEXT NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,         -- SHA-256 hex of opaque session token
  ip_address   TEXT NULL,
  user_agent   TEXT NULL,
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_active_lookup
  ON public.auth_sessions (token_hash)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_auth_sessions_employee_id
  ON public.auth_sessions (employee_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at
  ON public.auth_sessions (expires_at);

-- ----------------------------------------------------------------------------
-- 6. Auth Audit Logs (never contains plaintext or partial PINs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_audit_logs (
  id          BIGSERIAL PRIMARY KEY,
  event_type  TEXT NOT NULL,
  employee_id UUID NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  actor_id    UUID NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  branch_id   TEXT NULL REFERENCES public.branches(id) ON DELETE SET NULL,
  ip_address  TEXT NULL,
  user_agent  TEXT NULL,
  metadata    JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT auth_audit_logs_event_type_check CHECK (
    event_type IN (
      'login_success',
      'login_failed',
      'login_branch_denied',
      'login_locked',
      'login_inactive',
      'login_rate_limited',
      'logout',
      'employee_created',
      'pin_reset',
      'account_unlocked',
      'employee_status_changed'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_auth_audit_logs_created_at
  ON public.auth_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_audit_logs_employee_id
  ON public.auth_audit_logs (employee_id, created_at DESC)
  WHERE employee_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_auth_audit_logs_event_type
  ON public.auth_audit_logs (event_type, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7. Automatic updated_at trigger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_branches_updated_at ON public.branches;
CREATE TRIGGER trg_branches_updated_at
  BEFORE UPDATE ON public.branches
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_employees_updated_at ON public.employees;
CREATE TRIGGER trg_employees_updated_at
  BEFORE UPDATE ON public.employees
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. Row Level Security (Deny all public/anon access by default)
--    Backend uses SUPABASE_SERVICE_ROLE_KEY which safely bypasses RLS.
-- ----------------------------------------------------------------------------
ALTER TABLE public.branches          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_sessions     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_audit_logs   ENABLE ROW LEVEL SECURITY;

-- Force explicit denial if any anon/authenticated role ever attempts direct access
REVOKE ALL ON TABLE public.branches          FROM anon, authenticated;
REVOKE ALL ON TABLE public.employees         FROM anon, authenticated;
REVOKE ALL ON TABLE public.employee_branches FROM anon, authenticated;
REVOKE ALL ON TABLE public.auth_sessions     FROM anon, authenticated;
REVOKE ALL ON TABLE public.auth_audit_logs   FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9. Optional cleanup helper (call periodically via pg_cron or scheduled task)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cleanup_expired_auth_sessions()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM public.auth_sessions
  WHERE expires_at < NOW() - INTERVAL '1 day'
     OR (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL '7 days');

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_auth_sessions() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 10. Verify setup (optional quick check)
-- ----------------------------------------------------------------------------
-- SELECT id, code, name, is_active FROM public.branches ORDER BY name;
-- SELECT unnest(enum_range(NULL::public.employee_role)) AS role;
