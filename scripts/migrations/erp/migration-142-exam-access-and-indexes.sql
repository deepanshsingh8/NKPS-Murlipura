-- Migration 142 — exam tables: the two databases agree on who may do what.
--
-- Brings the policies, triggers and indexes on the examination tables into
-- line with supabase-schema.sql, so every database ends up the same:
--
--   1. Editors can read what they were granted (as in migration 125).
--   2. A teacher's direct writes are limited to their own class-subject and to
--      unpublished rows (as in migration 121).
--   3. Report-card remarks are written only by the server.
--   4. Families see a retest once its exam is published, and keep the year's
--      class tests after promotion.
--   5-7. Per-query role checks, duplicate indexes, updated_at triggers.
--
-- No table, column or row is changed.
--
-- ── Order ───────────────────────────────────────────────────────────────────
-- Deploy the code from the same pull request FIRST. From that version on, every
-- exam write goes through a server route on the service role, so nothing in the
-- app depends on the teacher write policies. With the older code, a teacher
-- editing marks that are already published would be refused.
--
-- Requires migration 124 (has_editor_capability). SAFE TO RE-RUN.
-- Apply to BOTH databases.

BEGIN;

DO $mig$
BEGIN
  IF to_regprocedure('public.has_editor_capability(text)') IS NULL THEN
    RAISE EXCEPTION
      'has_editor_capability(text) is missing — apply migration 124 first.';
  END IF;
END
$mig$;

-- ─── 1. Editors can read what they were granted (migration 125 again) ───────
DROP POLICY IF EXISTS "attendance_select_editor" ON public.attendance;
CREATE POLICY "attendance_select_editor"
  ON public.attendance FOR SELECT
  USING ((SELECT public.has_editor_capability('attendance')));

DROP POLICY IF EXISTS "results_select_editor" ON public.results;
CREATE POLICY "results_select_editor"
  ON public.results FOR SELECT
  USING ((SELECT public.has_editor_capability('results')));

DROP POLICY IF EXISTS "non_scholastic_assessments_select_editor"
  ON public.non_scholastic_assessments;
CREATE POLICY "non_scholastic_assessments_select_editor"
  ON public.non_scholastic_assessments FOR SELECT
  USING ((SELECT public.has_editor_capability('non_scholastic_entry')));

DROP POLICY IF EXISTS "marksheet_publications_select_editor"
  ON public.marksheet_publications;
CREATE POLICY "marksheet_publications_select_editor"
  ON public.marksheet_publications FOR SELECT
  USING ((SELECT public.has_editor_capability('publish_results')));

DROP POLICY IF EXISTS "ptm_notes_select_editor" ON public.ptm_notes;
CREATE POLICY "ptm_notes_select_editor"
  ON public.ptm_notes FOR SELECT
  USING ((SELECT public.has_editor_capability('ptm_notes')));

-- ─── 2. A teacher's direct writes: own class-subject, never published ───────
-- The two *_teacher policies are older names for the pair migration 121
-- replaced. Dropped by name so that only the current pair exists.
DROP POLICY IF EXISTS "results_insert_teacher" ON public.results;
DROP POLICY IF EXISTS "results_update_teacher" ON public.results;

DROP POLICY IF EXISTS "Teachers can insert results for their class-subject combos" ON public.results;
CREATE POLICY "Teachers can insert results for their class-subject combos"
  ON public.results FOR INSERT
  WITH CHECK (
    (SELECT public.get_user_role()) = 'teacher'
    AND is_published IS NOT TRUE
    AND EXISTS (
      SELECT 1 FROM public.class_subjects cs
       WHERE cs.class_id   = results.class_id
         AND cs.subject_id = results.subject_id
         AND cs.teacher_id = (SELECT public.get_my_teacher_id())
    )
  );

DROP POLICY IF EXISTS "Teachers can update results for their class-subject combos" ON public.results;
CREATE POLICY "Teachers can update results for their class-subject combos"
  ON public.results FOR UPDATE
  USING (
    (SELECT public.get_user_role()) = 'teacher'
    AND is_published IS NOT TRUE
    AND EXISTS (
      SELECT 1 FROM public.class_subjects cs
       WHERE cs.class_id   = results.class_id
         AND cs.subject_id = results.subject_id
         AND cs.teacher_id = (SELECT public.get_my_teacher_id())
    )
  )
  WITH CHECK (
    (SELECT public.get_user_role()) = 'teacher'
    AND is_published IS NOT TRUE
    AND EXISTS (
      SELECT 1 FROM public.class_subjects cs
       WHERE cs.class_id   = results.class_id
         AND cs.subject_id = results.subject_id
         AND cs.teacher_id = (SELECT public.get_my_teacher_id())
    )
  );

DROP POLICY IF EXISTS "Teachers can insert assessments for their classes"
  ON public.non_scholastic_assessments;
CREATE POLICY "Teachers can insert assessments for their classes"
  ON public.non_scholastic_assessments FOR INSERT
  WITH CHECK (
    (SELECT public.get_user_role()) = 'teacher'
    AND is_published IS NOT TRUE
    AND class_id IN (SELECT public.get_my_class_ids())
  );

DROP POLICY IF EXISTS "Teachers can update assessments for their classes"
  ON public.non_scholastic_assessments;
CREATE POLICY "Teachers can update assessments for their classes"
  ON public.non_scholastic_assessments FOR UPDATE
  USING (
    (SELECT public.get_user_role()) = 'teacher'
    AND is_published IS NOT TRUE
    AND class_id IN (SELECT public.get_my_class_ids())
  )
  WITH CHECK (
    (SELECT public.get_user_role()) = 'teacher'
    AND is_published IS NOT TRUE
    AND class_id IN (SELECT public.get_my_class_ids())
  );

-- Retests change the final result, so they follow the marks rule. Deleting
-- one is left to admins; no screen does it.
DROP POLICY IF EXISTS "Teachers write supplementary_attempts for own classes" ON public.supplementary_attempts;
CREATE POLICY "Teachers write supplementary_attempts for own classes"
  ON public.supplementary_attempts FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.class_subjects cs
       WHERE cs.class_id   = supplementary_attempts.class_id
         AND cs.subject_id = supplementary_attempts.subject_id
         AND cs.teacher_id = (SELECT public.get_my_teacher_id())
    )
  );

DROP POLICY IF EXISTS "Teachers update supplementary_attempts for own classes" ON public.supplementary_attempts;
CREATE POLICY "Teachers update supplementary_attempts for own classes"
  ON public.supplementary_attempts FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.class_subjects cs
       WHERE cs.class_id   = supplementary_attempts.class_id
         AND cs.subject_id = supplementary_attempts.subject_id
         AND cs.teacher_id = (SELECT public.get_my_teacher_id())
    )
  );

DROP POLICY IF EXISTS "Teachers delete supplementary_attempts for own classes" ON public.supplementary_attempts;

-- ─── 3. Report-card remarks ─────────────────────────────────────────────────
-- The remarks route checks the class teacher and saves on the service role, so
-- only admins need a direct write policy.
DROP POLICY IF EXISTS "Teachers upsert remarks" ON public.student_remarks;
DROP POLICY IF EXISTS "Teachers update remarks" ON public.student_remarks;
DROP POLICY IF EXISTS "Admins insert remarks" ON public.student_remarks;
CREATE POLICY "Admins insert remarks"
  ON public.student_remarks FOR INSERT
  WITH CHECK ((SELECT public.get_user_role()) = 'admin');
DROP POLICY IF EXISTS "Admins update remarks" ON public.student_remarks;
CREATE POLICY "Admins update remarks"
  ON public.student_remarks FOR UPDATE
  USING ((SELECT public.get_user_role()) = 'admin')
  WITH CHECK ((SELECT public.get_user_role()) = 'admin');

DROP POLICY IF EXISTS "Teachers read all remarks" ON public.student_remarks;
CREATE POLICY "Teachers read all remarks"
  ON public.student_remarks FOR SELECT
  USING (
    (SELECT public.get_user_role()) IN ('admin', 'teacher')
    OR (SELECT public.has_editor_capability('results'))
  );

-- ─── 4. What families see ───────────────────────────────────────────────────
-- A retest shows once its exam's result is published, not before.
DROP POLICY IF EXISTS "Parents read supplementary_attempts for own children" ON public.supplementary_attempts;
CREATE POLICY "Parents read supplementary_attempts for own children"
  ON public.supplementary_attempts FOR SELECT
  USING (
    student_id IN (SELECT public.get_my_children_ids())
    AND EXISTS (
      SELECT 1 FROM public.results r
       WHERE r.student_id   = supplementary_attempts.student_id
         AND r.exam_type_id = supplementary_attempts.parent_exam_type_id
         AND r.subject_id   = supplementary_attempts.subject_id
         AND r.is_published = true
    )
  );

DROP POLICY IF EXISTS "Students read own supplementary_attempts" ON public.supplementary_attempts;
CREATE POLICY "Students read own supplementary_attempts"
  ON public.supplementary_attempts FOR SELECT
  USING (
    student_id = (SELECT public.get_my_student_id())
    AND EXISTS (
      SELECT 1 FROM public.results r
       WHERE r.student_id   = supplementary_attempts.student_id
         AND r.exam_type_id = supplementary_attempts.parent_exam_type_id
         AND r.subject_id   = supplementary_attempts.subject_id
         AND r.is_published = true
    )
  );

-- Class tests count towards the final result. They were readable only while
-- the enrolment was 'active', so once a student was promoted the family's
-- final result silently lost them and no longer matched the school's.
DROP POLICY IF EXISTS "Students can read own published class_tests" ON public.class_tests;
CREATE POLICY "Students can read own published class_tests"
  ON public.class_tests FOR SELECT
  USING (
    is_published = true
    AND class_id IN (
      SELECT se.class_id FROM public.student_enrollments se
       WHERE se.student_id = (SELECT public.get_my_student_id())
         AND se.status IN ('active', 'passed', 'failed')
    )
  );

DROP POLICY IF EXISTS "Parents can read children published class_tests" ON public.class_tests;
CREATE POLICY "Parents can read children published class_tests"
  ON public.class_tests FOR SELECT
  USING (
    is_published = true
    AND class_id IN (
      SELECT se.class_id FROM public.student_enrollments se
       WHERE se.student_id IN (SELECT public.get_my_children_ids())
         AND se.status IN ('active', 'passed', 'failed')
    )
  );

-- ─── 5. Speed: check the role once per query, not once per row ──────────────
DROP POLICY IF EXISTS "Admins full access to marksheet_publications" ON public.marksheet_publications;
CREATE POLICY "Admins full access to marksheet_publications"
  ON public.marksheet_publications FOR ALL
  USING ((SELECT public.get_user_role()) = 'admin');

DROP POLICY IF EXISTS "Teachers can read marksheet_publications for their classes" ON public.marksheet_publications;
CREATE POLICY "Teachers can read marksheet_publications for their classes"
  ON public.marksheet_publications FOR SELECT
  USING (
    (SELECT public.get_user_role()) = 'teacher'
    AND class_id IN (SELECT public.get_my_class_ids())
  );

DROP POLICY IF EXISTS "Students read own remarks" ON public.student_remarks;
CREATE POLICY "Students read own remarks"
  ON public.student_remarks FOR SELECT
  USING (
    student_id = (SELECT public.get_my_student_id())
    AND EXISTS (
      SELECT 1 FROM public.results r
       WHERE r.student_id   = student_remarks.student_id
         AND r.exam_type_id = student_remarks.exam_type_id
         AND r.is_published = true
    )
  );

-- ─── 6. Indexes that only cost writes ───────────────────────────────────────
-- Each is the leading column(s) of another index on the same table, which
-- answers the same lookups. Every mark saved had to update both.
DROP INDEX IF EXISTS public.idx_results_student_id;         -- results_student_id_subject_id_exam_type_id_key
DROP INDEX IF EXISTS public.idx_results_class_id;           -- idx_results_class_exam
DROP INDEX IF EXISTS public.idx_class_test_results_test;    -- class_test_results_unique
DROP INDEX IF EXISTS public.idx_class_tests_class;          -- idx_class_tests_class_subject
DROP INDEX IF EXISTS public.idx_nsa_student;                -- non_scholastic_assessments_unique
DROP INDEX IF EXISTS public.idx_student_remarks_student;    -- student_remarks_student_id_exam_type_id_key
DROP INDEX IF EXISTS public.idx_supplementary_attempts_student; -- supplementary_attempts_unique
DROP INDEX IF EXISTS public.idx_ptm_notes_student;          -- ptm_notes_unique_per_date
DROP INDEX IF EXISTS public.idx_result_masters_class_year;  -- result_masters_unique (identical)

-- ─── 7. updated_at triggers, where missing ──────────────────────────────────
-- Skips a table that already has any trigger calling an updated_at function,
-- because the two databases name theirs differently.
DO $mig$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'admit_card_templates', 'class_exam_configs', 'class_tests',
    'exam_schedules', 'grade_scales', 'non_scholastic_sub_subjects',
    'non_scholastic_subjects', 'pdf_footer_configs', 'pdf_header_configs',
    'result_masters', 'student_elective_picks', 'student_remarks'
  ]
  LOOP
    IF EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = t
            AND column_name = 'updated_at'
       )
       AND NOT EXISTS (
         SELECT 1
           FROM pg_trigger tg
           JOIN pg_proc p ON p.oid = tg.tgfoid
          WHERE tg.tgrelid = format('public.%I', t)::regclass
            AND NOT tg.tgisinternal
            AND p.proname LIKE '%updated_at%'
       )
    THEN
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE UPDATE ON public.%I '
        'FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
        'set_updated_at_' || t, t
      );
    END IF;
  END LOOP;
END
$mig$;

COMMIT;

-- ── VERIFY ──────────────────────────────────────────────────────────────────
-- Expect 5, then 0, then 0:
--
--   SELECT count(*) FROM pg_policies WHERE schemaname = 'public'
--      AND policyname IN ('attendance_select_editor', 'results_select_editor',
--        'non_scholastic_assessments_select_editor',
--        'marksheet_publications_select_editor', 'ptm_notes_select_editor');
--   SELECT count(*) FROM pg_policies WHERE schemaname = 'public'
--      AND policyname IN ('results_insert_teacher', 'results_update_teacher',
--        'Teachers upsert remarks', 'Teachers update remarks');
--   SELECT count(*) FROM pg_indexes WHERE schemaname = 'public'
--      AND indexname IN ('idx_results_student_id', 'idx_results_class_id',
--        'idx_result_masters_class_year');
