-- ============================================================================
-- Kyozzi Investment Ltd — Loan Management Portal
-- Loan Applications Schema for Supabase (PostgreSQL)
--
-- Prerequisites: Run backend/supabase/auth_schema.sql first.
-- Safe to re-run (uses IF NOT EXISTS and ADD COLUMN IF NOT EXISTS).
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'loan_status') THEN
    CREATE TYPE public.loan_status AS ENUM (
      'pending_approval',
      'approved',
      'rejected',
      'disbursed'
    );
  ELSE
    ALTER TYPE public.loan_status ADD VALUE IF NOT EXISTS 'disbursed';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.loan_applications (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code    TEXT NOT NULL UNIQUE,
  branch_id         TEXT NOT NULL REFERENCES public.branches(id),
  submitted_by      UUID NOT NULL REFERENCES public.employees(id),
  status            public.loan_status NOT NULL DEFAULT 'pending_approval',

  -- Client classification & lightweight indexed summary columns
  client_type       TEXT NOT NULL DEFAULT 'new' CHECK (client_type IN ('new', 'old')),
  client_name       TEXT NOT NULL,
  client_contacts   TEXT NOT NULL,
  principal_amount  BIGINT NOT NULL DEFAULT 0,
  interest_amount   BIGINT NOT NULL DEFAULT 0,
  total_repayable   BIGINT NOT NULL DEFAULT 0,
  daily_repayment   BIGINT NOT NULL DEFAULT 0,
  effective_date    DATE NULL,
  repayment_date    DATE NULL,

  -- Complete structured payloads (includes all fields & base64 signatures)
  page1_data        JSONB NOT NULL,
  page2_data        JSONB NOT NULL,
  page3_data        JSONB NOT NULL,
  page4_data        JSONB NOT NULL,
  page5_data        JSONB NOT NULL,

  -- Review, editing, approval & disbursement tracking
  last_edited_by    UUID NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  last_edited_at    TIMESTAMPTZ NULL,
  approved_by       UUID NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  approved_at       TIMESTAMPTZ NULL,
  rejected_by       UUID NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  rejected_at       TIMESTAMPTZ NULL,
  approval_note     TEXT NULL,
  disbursed_amount  BIGINT NOT NULL DEFAULT 0,
  disbursed_by      UUID NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  disbursed_at      TIMESTAMPTZ NULL,

  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT loan_applications_amounts_non_negative CHECK (
    principal_amount >= 0 AND
    interest_amount  >= 0 AND
    total_repayable  >= 0 AND
    daily_repayment  >= 0 AND
    disbursed_amount >= 0
  )
);

-- Safe migrations if table already existed from earlier step
ALTER TABLE public.loan_applications
  ADD COLUMN IF NOT EXISTS client_type TEXT NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS disbursed_amount BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS disbursed_by UUID NULL REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS disbursed_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_loan_applications_status_created
  ON public.loan_applications (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_loan_applications_branch_created
  ON public.loan_applications (branch_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_loan_applications_submitted_by
  ON public.loan_applications (submitted_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_loan_applications_disbursed_at
  ON public.loan_applications (disbursed_at DESC)
  WHERE disbursed_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_loan_applications_created_at
  ON public.loan_applications (created_at DESC);

DROP TRIGGER IF EXISTS trg_loan_applications_updated_at ON public.loan_applications;
CREATE TRIGGER trg_loan_applications_updated_at
  BEFORE UPDATE ON public.loan_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.loan_applications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.loan_applications FROM anon, authenticated;
