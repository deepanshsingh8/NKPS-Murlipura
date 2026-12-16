-- =====================================================================
-- CONSOLIDATED MIGRATION — ERP + CMS sync with NKPS upstream (December 2026)
-- =====================================================================
-- Upstream: github.com/deepanshsingh8/NKPS @ 1495b56 (2026-12-16)
-- Previous sync: 2886b25 → CONSOLIDATED-upstream-sync-2026-09.sql
--
-- HOW TO RUN: Supabase → the NKPS-Murlipura project → SQL Editor → paste this
-- whole file → Run. Run it AFTER the new ERP code is deployed (133 closes two
-- views that the old Clash Check screen reads from the browser).
--
-- One transaction: if anything fails, nothing is changed. Safe to re-run.
--
-- This sync brings 16 upstream migrations (127-142). Thirteen were already live on
-- Murlipura when this was written — checked read-only on 2026-12-16 by
-- comparing function bodies, policies, triggers and indexes — so only what is
-- missing is here:
--
--   133  pin search_path on helper functions; close two diagnostic views
--   138  WhatsApp bus notices and fee reminders (whatsapp_broadcasts)
--   141  one old-software receipt may settle several bus months
--   904  Murlipura only: Prospectus / Holiday Homework grants do not open
--        student records
--
-- Already live, not repeated: 127-132, 134-137, 139, 140, 142. The second
-- guard below stops the script if any of them turns out to be missing.
-- =====================================================================

BEGIN;

-- =====================================================================
-- WRONG-DATABASE GUARD — do not remove. See the August script for why.
-- =====================================================================
do $$
begin
  if to_regclass('public.holiday_homework') is null
     or to_regclass('public.prospectus_documents') is null then
    raise exception
      'WRONG DATABASE - aborted, nothing was changed. This script targets the NKPS Murlipura project, but the Murlipura-only tables holiday_homework / prospectus_documents were not found. Switch projects in the Supabase dashboard and re-run.';
  end if;
end $$;

-- =====================================================================
-- PREREQUISITE GUARD — the migrations this sync expects to be live already.
-- =====================================================================
do $$
declare
  missing text;
begin
  select string_agg(n, ', ' order by n) into missing
  from (values
    ('127', to_regprocedure('public.teacher_display_names(uuid[])') is not null),
    ('128', exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'teachers_select_staff')),
    ('129', to_regprocedure('public.attendance_totals(date, date, text, uuid[])') is not null),
    ('130', to_regprocedure('public.staff_can_read_students()') is not null),
    ('131', to_regclass('public.staff_details') is not null),
    ('132', to_regclass('public.rate_limits') is not null),
    ('134', to_regclass('public.audit_log') is not null),
    ('135', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_super_admin')),
    ('136', to_regprocedure('public.absence_teacher_id(uuid)') is not null),
    ('137', to_regprocedure('public.trg_enrollment_release_roll_on_activate()') is not null),
    ('139', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'fee_payments' and column_name = 'payment_group_id')),
    ('140', to_regclass('public.student_transport_periods') is not null),
    ('142', exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'Admins insert remarks'))
  ) as t(n, ok)
  where not ok;

  if missing is not null then
    raise exception 'Migration(s) % are not live on this database - aborted, nothing was changed. Run those files from scripts/migrations first.', missing;
  end if;
end $$;


-- #####################################################################
-- ### cross/migration-133-db-lint.sql
-- #####################################################################
-- Migration 133 — clear the Supabase advisor's function and view findings.
--
-- ── What ────────────────────────────────────────────────────────────────────
--
-- 1. `function_search_path_mutable` — pin search_path = public on 25 functions.
--    A function without a pinned search_path resolves unqualified names against
--    whatever the CALLER's search_path is. For a SECURITY DEFINER function that
--    is a privilege-escalation path (a caller who can create objects in a
--    schema earlier on their path shadows `profiles` or `classes` with their
--    own). For the rest it is a correctness hazard. Every body below was read
--    against supabase-schema.sql: unqualified names are all tables in `public`
--    (student_parents, classes, class_subjects, marksheet_publications,
--    student_enrollments, students) or built-ins in pg_catalog (now(),
--    array_agg, jsonb_build_object), which is always searched first. auth.uid()
--    and auth.role() are schema-qualified. Nothing references `extensions`.
--
--    bump_rate_limit() is deliberately absent — migration 132 owns it.
--
-- 2. `anon_security_definer_function_executable` — who may call the RLS
--    helpers. Only has_editor_feature(text) is revoked from anon. The other
--    seven are SKIPPED, on purpose:
--
--      get_user_role, get_my_student_id, get_my_teacher_id, get_my_parent_id,
--      get_my_children_ids, get_my_class_ids, has_editor_capability(text)
--
--    Each is called by policies that carry no `TO` clause and so apply to
--    PUBLIC, anon included — 119 policies for get_user_role alone, among them
--    "admins full access to gallery events" and the calendar_events write
--    policies, on tables the public website reads with the anon key.
--    PostgreSQL checks EXECUTE on every function in every applicable policy
--    when the query starts, short-circuit or not, so revoking any of these
--    from anon turns an anonymous SELECT on those tables from "zero rows" (or
--    the public rows) into "permission denied for function". The fix for them
--    is to scope those policies `TO authenticated` first; that is a separate,
--    larger migration. has_editor_capability's own comment in the schema
--    already records the same decision.
--
--    has_editor_feature(text) is referenced only by the three staff_* SELECT
--    policies from migration 131, all `TO authenticated`, and by no RPC call
--    in the apps. Even so, the revoke below re-checks pg_policies on the live
--    database first and skips with a NOTICE if any anon-applicable policy
--    there calls it — both production databases have drifted from this repo.
--
--    Note the REVOKE has to name PUBLIC as well as anon: every function is
--    executable by PUBLIC by default, and anon inherits from PUBLIC, so a
--    REVOKE … FROM anon alone changes nothing.
--
-- 3. Two diagnostic timetable views stop being readable by `authenticated`.
--    Both run with their owner's rights and are keyed on a teacher, so any
--    signed-in parent or student could read every teacher's double bookings.
--    timetable_assignment_drift has no reader in the apps.
--    timetable_teacher_clashes was read from the browser by /timetable/clashes
--    and /timetable/setup; both now go through GET /api/timetable/clashes
--    (verifyAdminOrEditor("timetable") + service role), shipped in the same
--    change. DEPLOY THAT CODE BEFORE APPLYING THIS, or the Clash Check screen
--    reports "Failed to load".
--
-- 4. Two functions that exist only on one of the production databases,
--    drop_temp_credential_on_password_set() and rls_auto_enable(), lose
--    EXECUTE for every API role. Trigger and event-trigger functions are not
--    permission-checked when they fire, so this only removes them as RPC
--    endpoints.
--
-- ── Safety ──────────────────────────────────────────────────────────────────
-- Re-runnable: ALTER … SET, REVOKE and GRANT are idempotent. Every statement
-- is guarded by to_regprocedure / to_regclass so a database missing an object
-- skips it instead of failing.
--
-- Before applying to a drifted database, compare the live bodies with the
-- schema — a body that calls an unqualified function from `extensions` (e.g.
-- uuid_generate_v4) would stop resolving once search_path is pinned:
--
--   SELECT p.oid::regprocedure, p.prosrc ~* 'uuid_generate|crypt\(|gen_salt|digest\(|unaccent|similarity'
--     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public' AND p.proconfig IS NULL;
--
-- Mirrored at the end of supabase-schema.sql.

-- ── 1. Pin search_path ──────────────────────────────────────────────────────
DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.get_user_role()',
    'public.get_my_student_id()',
    'public.get_my_teacher_id()',
    'public.get_my_parent_id()',
    'public.get_my_children_ids()',
    'public.get_my_class_ids()',
    'public.has_editor_feature(text)',
    'public.handle_new_user()',
    'public.guard_profile_privileged_cols()',
    'public.enforce_profile_role_link()',
    'public.set_updated_at()',
    'public.finalize_marksheet_one(uuid, uuid, uuid, jsonb, text, uuid, text)',
    'public.finalize_year_final_one(uuid, uuid, uuid, jsonb, text, uuid, text)',
    'public.recompute_roll_numbers(uuid, text)',
    'public.apply_roll_numbers(uuid, uuid[])',
    'public.trg_enrollment_insert_recompute()',
    'public.trg_enrollment_delete_recompute()',
    'public.trg_enrollment_update_recompute()',
    'public.trg_student_name_recompute()',
    'public.ptm_notes_touch_updated_at()',
    'public.ptm_formats_touch_updated_at()',
    'public.supplementary_attempts_touch_updated_at()',
    'public.teacher_absences_touch_updated_at()',
    'public.substitutions_touch_updated_at()',
    'public.trg_learn_teacher_subject()'
  ] LOOP
    IF to_regprocedure(fn) IS NOT NULL THEN
      EXECUTE format('ALTER FUNCTION %s SET search_path = public', fn);
    ELSE
      RAISE NOTICE 'migration 133: % not found, search_path left alone', fn;
    END IF;
  END LOOP;
END $$;

-- ── 2. has_editor_feature: authenticated only ───────────────────────────────
DO $$
DECLARE
  callers text;
BEGIN
  IF to_regprocedure('public.has_editor_feature(text)') IS NULL THEN
    RAISE NOTICE 'migration 133: has_editor_feature(text) not found, skipped';
    RETURN;
  END IF;

  SELECT string_agg(format('%I.%I "%s"', schemaname, tablename, policyname), ', ')
    INTO callers
    FROM pg_policies
   WHERE roles && ARRAY['public', 'anon']::name[]
     AND (coalesce(qual, '') ~ '\mhas_editor_feature\s*\('
          OR coalesce(with_check, '') ~ '\mhas_editor_feature\s*\(');

  IF callers IS NOT NULL THEN
    RAISE NOTICE 'migration 133: has_editor_feature left executable by anon; anon-applicable policies call it: %', callers;
    RETURN;
  END IF;

  REVOKE EXECUTE ON FUNCTION public.has_editor_feature(text) FROM PUBLIC, anon;
  GRANT  EXECUTE ON FUNCTION public.has_editor_feature(text) TO authenticated, service_role;
END $$;

-- ── 3. Diagnostic timetable views: service role only ────────────────────────
DO $$
DECLARE
  v text;
BEGIN
  FOREACH v IN ARRAY ARRAY['public.timetable_teacher_clashes', 'public.timetable_assignment_drift'] LOOP
    IF to_regclass(v) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON %s FROM PUBLIC, anon, authenticated', v);
      EXECUTE format('GRANT SELECT ON %s TO service_role', v);
    ELSE
      RAISE NOTICE 'migration 133: view % not found, skipped', v;
    END IF;
  END LOOP;
END $$;

-- ── 4. Not RPC endpoints ────────────────────────────────────────────────────
DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.drop_temp_credential_on_password_set()',
    'public.rls_auto_enable()'
  ] LOOP
    IF to_regprocedure(fn) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
    END IF;
  END LOOP;
END $$;


-- #####################################################################
-- ### erp/migration-138-whatsapp-outbound.sql
-- #####################################################################
-- migration-138-whatsapp-outbound.sql
--
-- Outbound WhatsApp from the office: bus notices to every family riding a bus,
-- and fee reminders to one family. SAFE TO RE-RUN.
--
-- Migration 113 built the channel for the inbound assistant and logged each
-- message in whatsapp_messages. An office-initiated send needs two things that
-- log cannot say: WHO pressed the button and WHICH action a message belonged
-- to. "Bus 9 ran late on Tuesday, 38 families were told" is one row here and
-- 38 rows there.
--
-- ── What is stored, and what is not ─────────────────────────────────────────
-- body_text is the text the office typed. It is school-authored and carries
-- no parent data, so it is kept in full — the office needs to see what was
-- said. Phone numbers stay OUT of both tables: whatsapp_messages keeps
-- phone_last4 only, exactly as before (call_logs precedent).

CREATE TABLE IF NOT EXISTS whatsapp_broadcasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  kind text NOT NULL CHECK (kind IN ('bus_notice', 'fee_reminder')),

  -- Who pressed Send. SET NULL rather than RESTRICT: a staff member leaving
  -- must not make the history undeletable, and the audit_log row keeps the
  -- actor independently.
  actor_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  actor_role text,

  -- Exactly one of these is set, by kind. Not enforced with a CHECK so a
  -- future kind (a class notice, say) does not need a schema change.
  bus_id uuid REFERENCES buses(id) ON DELETE SET NULL,
  student_id uuid REFERENCES students(id) ON DELETE SET NULL,
  academic_year_id uuid REFERENCES academic_years(id) ON DELETE SET NULL,

  template_name text NOT NULL,
  body_text text,

  -- Families the action tried to reach, and how it went. skipped_count is
  -- students with no usable number — the figure the office should act on.
  recipient_count integer NOT NULL DEFAULT 0,
  sent_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,

  status text NOT NULL DEFAULT 'sending'
    CHECK (status IN ('sending', 'completed', 'failed')),

  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_broadcasts_bus
  ON whatsapp_broadcasts (bus_id, created_at DESC) WHERE bus_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_whatsapp_broadcasts_student
  ON whatsapp_broadcasts (student_id, created_at DESC) WHERE student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_whatsapp_broadcasts_actor
  ON whatsapp_broadcasts (actor_id, created_at DESC);

-- ── Tie each message to its action, its student and its sender ──────────────
ALTER TABLE whatsapp_messages
  ADD COLUMN IF NOT EXISTS broadcast_id uuid REFERENCES whatsapp_broadcasts(id) ON DELETE SET NULL;
ALTER TABLE whatsapp_messages
  ADD COLUMN IF NOT EXISTS student_id uuid REFERENCES students(id) ON DELETE SET NULL;
ALTER TABLE whatsapp_messages
  ADD COLUMN IF NOT EXISTS actor_id uuid REFERENCES profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_broadcast
  ON whatsapp_messages (broadcast_id) WHERE broadcast_id IS NOT NULL;
-- Per-student history, and the "one fee reminder per family per day" rule
-- reads this index.
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_student
  ON whatsapp_messages (student_id, created_at DESC) WHERE student_id IS NOT NULL;

-- ── RLS ─────────────────────────────────────────────────────────────────────
-- Enabled with NO policies, intentionally: service-role only, like every
-- table migration 113 created. The office reads this through the API routes,
-- which gate on the transport / fees feature keys.
ALTER TABLE whatsapp_broadcasts ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE whatsapp_broadcasts IS
  'RLS enabled with NO policies, intentionally: service-role only. One row per '
  'office-initiated WhatsApp action (bus notice, fee reminder); the messages '
  'it produced are whatsapp_messages rows with this broadcast_id.';


-- #####################################################################
-- ### erp/migration-141-source-receipt-bus-months.sql
-- #####################################################################
-- Migration 141 — one old-software receipt may settle several bus months.
--
-- ── Why ─────────────────────────────────────────────────────────────────────
-- The day-book importer now places a "Transport Fee" head on the student's
-- bus months, oldest first, one fee_payments row per month — the row shape a
-- bus payment taken on the fee desk has (bus_stop_id + month). The idempotency
-- index from migration 115 keys a source receipt on
-- COALESCE(fee_structure_id, bus_stop_id), and every month of one receipt at
-- one stop shares that key: the second month's row violated the index and the
-- whole insert chunk was refused.
--
-- ── What ────────────────────────────────────────────────────────────────────
-- The same index with the month added. An instalment slice carries the
-- schedule's month label, which is one per instalment, so nothing an
-- instalment import relied on is loosened; a bus slice carries the month it
-- settles, so two months of one receipt are two keys.
--
-- Safe to re-run: the old index is dropped if present, the new one created if
-- absent.

DROP INDEX IF EXISTS fee_payments_source_receipt_unique;

CREATE UNIQUE INDEX IF NOT EXISTS fee_payments_source_receipt_unique
  ON fee_payments (
    academic_year_id,
    source_receipt_no,
    COALESCE(fee_structure_id, bus_stop_id),
    COALESCE(month, '')
  )
  WHERE source_receipt_no IS NOT NULL;

COMMENT ON INDEX fee_payments_source_receipt_unique IS
  'Idempotency key for the day-book importer: one row per (year, old receipt '
  'number, instalment or bus stop, month). The month is what lets one old '
  'receipt settle several bus months (migration 141).';


-- #####################################################################
-- ### erp/migration-904-staff-student-read-murlipura-features.sql
-- #####################################################################
-- Migration 904 (Murlipura-local) — Prospectus and Holiday Homework grants do
-- not open student records.
--
-- Migration 130 lets a staff login read students / enrollments when it holds
-- any feature outside an exclusion list of features that touch no student
-- data. That list is upstream's, so it does not name the two CMS features that
-- exist only here: someone granted nothing but Prospectus could read every
-- student row, Aadhaar and address included. Same function, two more keys.
--
-- Safe to re-run. Must run after 130; if a later sync changes 130's list, copy
-- the change here.

CREATE OR REPLACE FUNCTION public.staff_can_read_students()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles p
      JOIN public.editor_permissions ep ON ep.editor_id = p.id
     WHERE p.id = auth.uid()
       AND p.role = 'staff'
       AND ep.feature_key NOT IN (
         'gallery', 'articles', 'contact', 'site_media', 'disclosure',
         'calendar', 'academic_years', 'exam_types', 'staff',
         'prospectus', 'holiday_homework'
       )
  );
$$;

REVOKE EXECUTE ON FUNCTION public.staff_can_read_students() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.staff_can_read_students() TO authenticated;

COMMIT;
