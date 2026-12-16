import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@nkps/shared/lib/supabase/server";
import { supplementaryAttemptsBulkSchema } from "@nkps/shared/lib/validations";
import { teacherTeachesClassSubject } from "@/lib/teacher-scope";
import {
  authorizeMarksCaller,
  checkStudentsInClass,
  loadExamTarget,
} from "@/lib/marks-entry";
import { editorReader } from "@/lib/editor-reader";

// GET /api/supplementary?class_id=&parent_exam_type_id=&student_id=
// List existing supplementary_attempts. RLS scopes visibility per role.
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const classId = params.get("class_id");
  const examTypeId = params.get("parent_exam_type_id");
  const studentId = params.get("student_id");

  const reader = await editorReader(supabase, user.id, "supplementary_exams");
  let query = reader
    .from("supplementary_attempts")
    .select(
      "id, student_id, parent_exam_type_id, subject_id, class_id, retest_date, marks_obtained, max_marks, passed, entered_by, created_at, updated_at"
    )
    .order("created_at", { ascending: false });

  if (classId) query = query.eq("class_id", classId);
  if (examTypeId) query = query.eq("parent_exam_type_id", examTypeId);
  if (studentId) query = query.eq("student_id", studentId);

  const { data, error } = await query;
  if (error) {
    console.error("[supplementary.GET] list:", error);
    return NextResponse.json({ error: "Failed to load supplementary attempts" }, { status: 500 });
  }
  return NextResponse.json({ data: data ?? [] });
}

// POST /api/supplementary
// Body: { class_id, parent_exam_type_id, retest_date?, entries: [{
//   student_id, subject_id, marks_obtained, max_marks, passed }] }
// Bulk upsert with onConflict on (student_id, parent_exam_type_id, subject_id).
// `passed` is the caller's call — usually computed client-side from
// (marks_obtained / max_marks) >= retest pass mark, but we leave the
// decision in the UI so admins can manually override edge cases.
export async function POST(request: Request) {
  const caller = await authorizeMarksCaller("supplementary_exams");
  if (!caller.ok) {
    return NextResponse.json({ error: caller.error }, { status: caller.status });
  }
  const { admin } = caller;

  const body = await request.json();
  const parsed = supplementaryAttemptsBulkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid data", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const { class_id, parent_exam_type_id, retest_date, entries } = parsed.data;

  if (caller.teacherId) {
    for (const subjectId of new Set(entries.map((e) => e.subject_id))) {
      if (
        !(await teacherTeachesClassSubject(
          admin,
          caller.teacherId,
          class_id,
          subjectId
        ))
      ) {
        return NextResponse.json(
          { error: "You don't teach this class/subject" },
          { status: 403 }
        );
      }
    }
  }
  const tooHigh = entries.filter((e) => e.marks_obtained > e.max_marks).length;
  if (tooHigh > 0) {
    return NextResponse.json(
      { error: "Retest marks cannot be more than the retest maximum" },
      { status: 400 }
    );
  }
  // No marksheet-lock check here on purpose: retests are sat after the
  // marksheet is finalized, and the result is then re-finalized.
  const exam = await loadExamTarget(admin, class_id, parent_exam_type_id);
  if (!exam.ok) {
    return NextResponse.json({ error: exam.error }, { status: exam.status });
  }
  const notInClass = await checkStudentsInClass(
    admin,
    class_id,
    entries.map((e) => e.student_id)
  );
  if (notInClass) {
    return NextResponse.json(
      { error: notInClass.error },
      { status: notInClass.status }
    );
  }

  const rows = entries.map((e) => ({
    student_id: e.student_id,
    parent_exam_type_id,
    subject_id: e.subject_id,
    class_id,
    retest_date: retest_date ?? null,
    marks_obtained: e.marks_obtained,
    max_marks: e.max_marks,
    passed: e.passed,
    entered_by: caller.userId,
  }));

  const { data, error } = await admin
    .from("supplementary_attempts")
    .upsert(rows, {
      onConflict: "student_id,parent_exam_type_id,subject_id",
    })
    .select(
      "id, student_id, subject_id, marks_obtained, max_marks, passed, retest_date"
    );

  if (error) {
    console.error("[supplementary.POST] upsert:", error);
    return NextResponse.json({ error: "Failed to save supplementary attempts" }, { status: 500 });
  }
  return NextResponse.json({ data: data ?? [], count: data?.length ?? 0 });
}
