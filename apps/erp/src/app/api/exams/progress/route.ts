import { YEAR_ROSTER_STATUSES } from "@/lib/class-roster";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCallerAccess } from "@nkps/shared/lib/verify-admin";
import { FEATURE_CATALOG } from "@nkps/shared/lib/permissions";
import { fetchAllRows } from "@nkps/shared/lib/fetch-all-rows";
import type { ExamClassLevel } from "@nkps/shared/types";
import { examAppliesToClass } from "@/lib/exam-level";
import { dbErrorResponse } from "@nkps/shared/lib/api-errors";

const EXAM_FEATURES = FEATURE_CATALOG.filter((f) =>
  f.href.startsWith("/exams/")
).map((f) => f.key);

export interface ExamClassProgress {
  class_id: string;
  /** Papers with a date in the exam timetable. */
  scheduled: number;
  subjects: number;
  /** Subjects where at least one student has a mark. */
  subjects_with_marks: number;
  /** Names of the subjects nobody has marks in yet. */
  waiting_for: string[];
  /** Marks and co-scholastic grades: what there is, and what parents see. */
  entries: number;
  published: number;
  students: number;
  finalized: number;
}

// GET /api/exams/progress?exam_type_id=
// Where every class stands in one exam. Read-only, and counts only — no
// student's marks leave here — so any editor who works on exams may see it.
export async function GET(request: Request) {
  const access = await getCallerAccess();
  if (
    !access ||
    (!access.isAdmin && !EXAM_FEATURES.some((k) => access.permissions.has(k)))
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { admin } = access;

  const parsed = z
    .string()
    .uuid()
    .safeParse(new URL(request.url).searchParams.get("exam_type_id"));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid exam" }, { status: 400 });
  }
  const examTypeId = parsed.data;

  const { data: exam, error: examError } = await admin
    .from("exam_types")
    .select("id, academic_year_id, class_level")
    .eq("id", examTypeId)
    .maybeSingle();
  if (examError) return dbErrorResponse(examError, "exams/progress exam");
  if (!exam) {
    return NextResponse.json({ error: "Exam not found" }, { status: 404 });
  }

  const { data: classRows, error: classError } = await admin
    .from("classes")
    .select("id, name")
    .eq("academic_year_id", exam.academic_year_id)
    .order("sort_order", { ascending: true });
  if (classError) return dbErrorResponse(classError, "exams/progress classes");
  const classes = classRows ?? [];
  if (classes.length === 0) return NextResponse.json({ data: [] });
  const classIds = classes.map((c) => c.id as string);

  // All of these pass the 1000-row response cap in a school this size, so each
  // is paged; ordering by id keeps the pages from overlapping.
  type Marked = { class_id: string; subject_id: string; is_published: boolean };
  type InClass = { class_id: string };
  type Enrolled = { class_id: string; student_id: string };
  const [subjects, results, grades, schedules, sheets, enrollments] =
    await Promise.all([
      fetchAllRows<{
        class_id: string;
        subject_id: string;
        subjects: { name: string; is_active: boolean | null } | null;
      }>((from, to) =>
        admin
          .from("class_subjects")
          .select("class_id, subject_id, subjects(name, is_active)")
          .in("class_id", classIds)
          .order("id")
          .range(from, to)
          .overrideTypes<
            {
              class_id: string;
              subject_id: string;
              subjects: { name: string; is_active: boolean | null } | null;
            }[],
            { merge: false }
          >()
      ),
      fetchAllRows<Marked>((from, to) =>
        admin
          .from("results")
          .select("class_id, subject_id, is_published")
          .eq("exam_type_id", examTypeId)
          .order("id")
          .range(from, to)
      ),
      fetchAllRows<{ class_id: string; is_published: boolean }>((from, to) =>
        admin
          .from("non_scholastic_assessments")
          .select("class_id, is_published")
          .eq("exam_type_id", examTypeId)
          .order("id")
          .range(from, to)
      ),
      fetchAllRows<InClass>((from, to) =>
        admin
          .from("exam_schedules")
          .select("class_id")
          .eq("exam_type_id", examTypeId)
          .order("id")
          .range(from, to)
      ),
      fetchAllRows<Enrolled>((from, to) =>
        admin
          .from("marksheet_publications")
          .select("class_id, student_id")
          .eq("exam_type_id", examTypeId)
          .eq("kind", "per_exam")
          .is("unpublished_at", null)
          .order("id")
          .range(from, to)
      ),
      fetchAllRows<Enrolled>((from, to) =>
        admin
          .from("student_enrollments")
          .select("class_id, student_id")
          .in("class_id", classIds)
          .in("status", YEAR_ROSTER_STATUSES)
          .order("id")
          .range(from, to)
      ),
    ]);

  // A short count would read as "this class is done" or "not started". Better
  // to say nothing than to say that.
  const failed = [subjects, results, grades, schedules, sheets, enrollments].find(
    (r) => r.error || r.truncated
  );
  if (failed) {
    console.error("[exams/progress] read:", failed.error ?? "truncated");
    return NextResponse.json(
      { error: "Couldn't work out the exam's progress" },
      { status: 500 }
    );
  }

  const countByClass = (rows: InClass[]) => {
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.class_id, (counts.get(r.class_id) ?? 0) + 1);
    return counts;
  };
  const scheduled = countByClass(schedules.data);
  // Only students still in the class: a withdrawn student's marksheet must not
  // stand in for a current one's that is missing.
  const enrolled = new Set(
    enrollments.data.map((e) => `${e.class_id}|${e.student_id}`)
  );
  const finalized = countByClass(
    sheets.data.filter((s) => enrolled.has(`${s.class_id}|${s.student_id}`))
  );
  const students = countByClass(enrollments.data);
  const entries = countByClass([...results.data, ...grades.data]);
  const published = countByClass(
    [...results.data, ...grades.data].filter((r) => r.is_published)
  );
  const marked = new Set(results.data.map((r) => `${r.class_id}|${r.subject_id}`));

  const data: ExamClassProgress[] = classes
    .filter(
      (c) =>
        // Marks outrank the level setting: an exam narrowed after the fact
        // must not hide a class that already sat it.
        entries.has(c.id) ||
        examAppliesToClass(exam.class_level as ExamClassLevel, c.name)
    )
    .map((c) => {
      const own = subjects.data.filter(
        (s) => s.class_id === c.id && s.subjects && s.subjects.is_active !== false
      );
      const waiting = own.filter((s) => !marked.has(`${c.id}|${s.subject_id}`));
      return {
        class_id: c.id,
        scheduled: scheduled.get(c.id) ?? 0,
        subjects: own.length,
        subjects_with_marks: own.length - waiting.length,
        waiting_for: waiting.map((s) => s.subjects!.name).sort(),
        entries: entries.get(c.id) ?? 0,
        published: published.get(c.id) ?? 0,
        students: students.get(c.id) ?? 0,
        finalized: finalized.get(c.id) ?? 0,
      };
    });

  return NextResponse.json({ data });
}
