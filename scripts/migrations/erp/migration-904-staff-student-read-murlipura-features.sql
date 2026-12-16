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
