import type { SupabaseClient } from "@supabase/supabase-js";
import { computeGrade, resolveGradeScaleForClass } from "@/lib/grading";

export interface ReportCardSubject {
  subject_id: string;
  subject_name: string;
  subject_code: string | null;
  marks_obtained: number;
  max_marks: number;
  grade: string | null;
}

export interface ReportCardNonScholasticEntry {
  sub_subject_id: string;
  sub_subject_name: string;
  grade_label: string | null;
  remarks: string | null;
}

/** One non-scholastic area (e.g. "Work Education") and its graded indicators. */
export interface ReportCardNonScholasticGroup {
  parent_id: string;
  parent_name: string;
  sub_subjects: ReportCardNonScholasticEntry[];
}

export interface ReportCardExamGroup {
  exam_type_id: string;
  exam_type_name: string;
  sort_order: number;
  subjects: ReportCardSubject[];
  total_obtained: number;
  total_max: number;
  percentage: number;
  overall_grade: string;
  remark: string | null;
  /**
   * Published non-scholastic grades for this exam, grouped by area. Optional
   * because the PDF route and marksheet snapshots build virtual exam groups
   * by hand and have no non-scholastic data to attach.
   */
  non_scholastic?: ReportCardNonScholasticGroup[];
}

export interface ReportCardStudent {
  id: string;
  name: string;
  email: string | null;
  class: { name: string; section: string } | null;
  roll_number: number | null;
}

export interface ReportCardAttendance {
  total_days: number;
  present_days: number; // present + late + half_day count as attended
  percentage: number;
  academic_year_label: string | null;
}

export interface ReportCardData {
  student: ReportCardStudent;
  exams: ReportCardExamGroup[];
  attendance: ReportCardAttendance | null;
}

/**
 * Authorize a viewer to see a given student's report card.
 * - admin / teacher: any student
 * - student: only themselves
 * - parent: only their linked children
 *
 * Returns `true` if allowed, `false` otherwise.
 */
export async function canViewReportCard(
  supabase: SupabaseClient,
  userId: string,
  studentId: string,
  /** Any one of these lets an editor through. */
  featureKeys: readonly string[] = ["results"]
): Promise<boolean> {
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, student_id, parent_id")
    .eq("id", userId)
    .single();

  if (!profile) return false;

  // Admins and teachers see every student's report card. Staff and any
  // capability-bearing user are gated on the `results` feature key
  // (audit H3): a permissionless staff member or one with only e.g.
  // `gallery` rights can no longer pull a student's marksheet by URL.
  if (profile.role === "admin" || profile.role === "teacher") {
    return true;
  }
  if (profile.role === "staff") {
    const { data: perm } = await supabase
      .from("editor_permissions")
      .select("feature_key")
      .eq("editor_id", userId)
      .in("feature_key", featureKeys)
      .limit(1);
    return Boolean(perm?.length);
  }

  if (profile.role === "student") {
    return profile.student_id === studentId;
  }

  if (profile.role === "parent") {
    if (!profile.parent_id) return false;
    const { data: link } = await supabase
      .from("student_parents")
      .select("student_id")
      .eq("parent_id", profile.parent_id)
      .eq("student_id", studentId)
      .maybeSingle();
    return Boolean(link);
  }

  return false;
}


export async function getReportCardData(
  supabase: SupabaseClient,
  studentId: string,
  academicYearId?: string | null,
  options?: { includeUnpublished?: boolean }
): Promise<ReportCardData | null> {
  const includeUnpublished = options?.includeUnpublished ?? false;
  const { data: studentProfile } = await supabase
    .from("students")
    .select("id, full_name, email")
    .eq("id", studentId)
    .single();

  if (!studentProfile) return null;

  // Audit H7: scope the enrollment lookup to the requested academic year
  // when one is provided. Without this, an alumni or transferred student
  // would surface their first-ever enrollment row (`limit(1)` was effectively
  // arbitrary), which then bled into snapshot V2 student.class fields.
  let enrollmentQuery = supabase
    .from("student_enrollments")
    .select("class_id, roll_number, academic_year_id, classes(name, section)")
    .eq("student_id", studentId);
  if (academicYearId) {
    enrollmentQuery = enrollmentQuery.eq("academic_year_id", academicYearId);
  }
  // Order by enrollment_date first (the school-meaningful date), then
  // created_at as the tie-break. NOTE: `created_at` only exists as of
  // migration 086 — before it, this ordering silently failed with PostgREST
  // 42703 and the discarded error meant `enrollment` came back null on EVERY
  // report card, stripping class, roll number, grade scale and attendance.
  // Never swallow this error again.
  const { data: enrollment, error: enrollmentError } = await enrollmentQuery
    .order("enrollment_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (enrollmentError) {
    console.error(
      `[getReportCardData] enrollment lookup failed for student ${studentId}:`,
      enrollmentError
    );
  }

  // Resolve the grade scale for this student's class (falls back to the
  // default scholastic scale if no per-class override exists). Subject and
  // overall grades below are recomputed from the live scale so edits to the
  // Grade Master are reflected on report cards immediately — even for marks
  // saved under previous cutoffs.
  const gradeScale = enrollment?.class_id
    ? await resolveGradeScaleForClass(supabase, enrollment.class_id)
    : null;
  const gradeBands = gradeScale?.bands ?? [];

  // Academic year — used for the attendance window and the printed year
  // label. Honours the requested year when one is given: hardcoding
  // is_current meant a past-year report card counted THIS year's attendance
  // and printed this year's name, both wrong.
  const academicYearQuery = supabase
    .from("academic_years")
    .select("id, name, start_date, end_date");
  const { data: academicYear } = academicYearId
    ? await academicYearQuery.eq("id", academicYearId).limit(1).maybeSingle()
    : await academicYearQuery.eq("is_current", true).limit(1).maybeSingle();

  let attendance: ReportCardAttendance | null = null;
  if (enrollment?.class_id) {
    let attQuery = supabase
      .from("attendance")
      .select("status")
      .eq("student_id", studentId)
      .eq("class_id", enrollment.class_id);

    if (academicYear?.start_date && academicYear?.end_date) {
      attQuery = attQuery
        .gte("date", academicYear.start_date)
        .lte("date", academicYear.end_date);
    }

    const { data: attRows } = await attQuery;
    const total = attRows?.length ?? 0;
    const attended = (attRows ?? []).filter(
      (r) => r.status === "present" || r.status === "late" || r.status === "half_day"
    ).length;

    attendance = {
      total_days: total,
      present_days: attended,
      percentage: total > 0 ? Math.round((attended / total) * 100) : 0,
      academic_year_label: academicYear?.name ?? null,
    };
  }

  let query = supabase
    .from("results")
    .select(
      "id, marks_obtained, max_marks, grade, remarks, subjects(id, name, code), exam_types(id, name, max_marks, sort_order, academic_year_id)"
    )
    .eq("student_id", studentId)
    .order("created_at", { ascending: true });

  if (!includeUnpublished) {
    query = query.eq("is_published", true);
  }

  // Exam types belonging to the requested session, shared by the scholastic
  // and non-scholastic queries below. `null` = no year filter requested.
  let yearExamTypeIds: string[] | null = null;
  if (academicYearId) {
    const { data: examTypes } = await supabase
      .from("exam_types")
      .select("id")
      .eq("academic_year_id", academicYearId);
    yearExamTypeIds = (examTypes ?? []).map((et) => et.id as string);

    if (yearExamTypeIds.length > 0) {
      query = query.in("exam_type_id", yearExamTypeIds);
    }
  }

  const { data: results, error } = await query;
  if (error) throw error;

  const examGroups: Record<string, ReportCardExamGroup> = {};

  for (const r of results ?? []) {
    const examType = r.exam_types as unknown as {
      id: string;
      name: string;
      sort_order: number;
    };
    const subject = r.subjects as unknown as {
      id: string;
      name: string;
      code: string | null;
    };

    if (!examType || !subject) continue;

    if (!examGroups[examType.id]) {
      examGroups[examType.id] = {
        exam_type_id: examType.id,
        exam_type_name: examType.name,
        sort_order: examType.sort_order,
        subjects: [],
        total_obtained: 0,
        total_max: 0,
        percentage: 0,
        overall_grade: "",
        remark: null,
      };
    }

    const group = examGroups[examType.id];
    const subjectPct =
      r.max_marks > 0 ? (r.marks_obtained / r.max_marks) * 100 : 0;
    group.subjects.push({
      subject_id: subject.id,
      subject_name: subject.name,
      subject_code: subject.code,
      marks_obtained: r.marks_obtained,
      max_marks: r.max_marks,
      grade:
        gradeBands.length > 0
          ? computeGrade(subjectPct, gradeBands)
          : r.grade,
    });
    group.total_obtained += r.marks_obtained;
    group.total_max += r.max_marks;
  }

  for (const group of Object.values(examGroups)) {
    if (group.total_max > 0) {
      group.percentage = Math.round(
        (group.total_obtained / group.total_max) * 100
      );
      group.overall_grade =
        computeGrade(group.percentage, gradeBands) ?? "";
    }
  }

  // Non-scholastic grades, per exam. These were entered and published
  // alongside the scholastic marks but never left the result-master PDF
  // branch, so the portals never saw them. Published-only for non-staff
  // callers, exactly like `results` above; the most recent row per
  // (exam, indicator) wins so a re-grade replaces rather than duplicates.
  let nsQuery = supabase
    .from("non_scholastic_assessments")
    .select(
      `exam_type_id, sub_subject_id, grade_label, remarks, updated_at,
       exam_types(id, name, sort_order),
       sub:non_scholastic_sub_subjects(id, name, sort_order, is_active,
         parent:non_scholastic_subjects(id, name, sort_order, is_active))`
    )
    .eq("student_id", studentId)
    .order("updated_at", { ascending: false });
  if (!includeUnpublished) {
    nsQuery = nsQuery.eq("is_published", true);
  }
  if (yearExamTypeIds) {
    // A session with no exam types has no assessments either; PostgREST
    // rejects an empty `.in()`, so use an impossible filter instead.
    nsQuery =
      yearExamTypeIds.length > 0
        ? nsQuery.in("exam_type_id", yearExamTypeIds)
        : nsQuery.eq("exam_type_id", "00000000-0000-0000-0000-000000000000");
  }
  const { data: nsRows } = await nsQuery;

  type NsMaster = { id: string; name: string; sort_order: number; is_active: boolean };
  type NsRow = {
    exam_type_id: string;
    sub_subject_id: string;
    grade_label: string | null;
    remarks: string | null;
    exam_types:
      | { id: string; name: string; sort_order: number }
      | { id: string; name: string; sort_order: number }[]
      | null;
    sub: (NsMaster & { parent: NsMaster | NsMaster[] | null }) | (NsMaster & { parent: unknown })[] | null;
  };
  type NsBucket = ReportCardNonScholasticGroup & {
    parent_sort: number;
    sub_sorts: Record<string, number>;
  };
  const nsByExam = new Map<string, Map<string, NsBucket>>();
  const seenNs = new Set<string>();
  for (const r of (nsRows ?? []) as unknown as NsRow[]) {
    const dedupKey = `${r.exam_type_id}:${r.sub_subject_id}`;
    if (seenNs.has(dedupKey)) continue;
    seenNs.add(dedupKey);

    const sub = Array.isArray(r.sub) ? r.sub[0] : r.sub;
    if (!sub || !sub.is_active) continue;
    const parent = Array.isArray(sub.parent) ? sub.parent[0] : sub.parent;
    if (!parent || !parent.is_active) continue;
    const examType = Array.isArray(r.exam_types) ? r.exam_types[0] : r.exam_types;
    if (!examType) continue;

    // An exam can carry non-scholastic grades without a single scholastic
    // mark (a co-curricular assessment round), so create the group if the
    // results loop above never did.
    if (!examGroups[examType.id]) {
      examGroups[examType.id] = {
        exam_type_id: examType.id,
        exam_type_name: examType.name,
        sort_order: examType.sort_order,
        subjects: [],
        total_obtained: 0,
        total_max: 0,
        percentage: 0,
        overall_grade: "",
        remark: null,
      };
    }

    const buckets = nsByExam.get(examType.id) ?? new Map<string, NsBucket>();
    const bucket: NsBucket = buckets.get(parent.id) ?? {
      parent_id: parent.id,
      parent_name: parent.name,
      parent_sort: parent.sort_order ?? 0,
      sub_subjects: [],
      sub_sorts: {},
    };
    bucket.sub_subjects.push({
      sub_subject_id: sub.id,
      sub_subject_name: sub.name,
      grade_label: r.grade_label,
      remarks: r.remarks,
    });
    bucket.sub_sorts[sub.id] = sub.sort_order ?? 0;
    buckets.set(parent.id, bucket);
    nsByExam.set(examType.id, buckets);
  }

  for (const [examTypeId, buckets] of nsByExam) {
    examGroups[examTypeId].non_scholastic = Array.from(buckets.values())
      .sort(
        (a, b) =>
          a.parent_sort - b.parent_sort ||
          a.parent_name.localeCompare(b.parent_name)
      )
      .map(({ parent_id, parent_name, sub_subjects, sub_sorts }) => ({
        parent_id,
        parent_name,
        sub_subjects: sub_subjects.sort(
          (x, y) =>
            sub_sorts[x.sub_subject_id] - sub_sorts[y.sub_subject_id] ||
            x.sub_subject_name.localeCompare(y.sub_subject_name)
        ),
      }));
  }

  // Attach class-teacher remarks per exam
  const examTypeIds = Object.keys(examGroups);
  if (examTypeIds.length > 0) {
    const { data: remarks } = await supabase
      .from("student_remarks")
      .select("exam_type_id, remark")
      .eq("student_id", studentId)
      .in("exam_type_id", examTypeIds);

    for (const r of remarks ?? []) {
      const group = examGroups[r.exam_type_id as string];
      if (group) group.remark = r.remark as string;
    }
  }

  const sortedExams = Object.values(examGroups).sort(
    (a, b) => a.sort_order - b.sort_order
  );

  return {
    student: {
      id: studentProfile.id,
      name: studentProfile.full_name,
      email: studentProfile.email,
      class: enrollment
        ? (enrollment.classes as unknown as { name: string; section: string })
        : null,
      roll_number: enrollment?.roll_number ?? null,
    },
    exams: sortedExams,
    attendance,
  };
}
