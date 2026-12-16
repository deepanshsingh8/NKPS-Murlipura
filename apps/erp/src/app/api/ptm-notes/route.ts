import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@nkps/shared/lib/supabase/server";
import { ptmNotesBulkSchema } from "@nkps/shared/lib/validations";
import { getTeacherStudentIds } from "@/lib/teacher-scope";
import { authorizeMarksCaller } from "@/lib/marks-entry";
import { editorReader } from "@/lib/editor-reader";

// GET /api/ptm-notes?class_id=&exam_type_id=&student_id=&meeting_date=
// Returns ptm_notes matching the filters. RLS scopes visibility:
//   - admins, and editors holding ptm_notes: all rows
//   - teachers: rows for students in their class scope
//   - parents: rows for their own children (student_id implied)
// When class_id is supplied, joins through student_enrollments to filter.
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
  const examTypeId = params.get("exam_type_id");
  const studentId = params.get("student_id");
  const meetingDate = params.get("meeting_date");

  const reader = await editorReader(supabase, user.id, "ptm_notes");

  // Resolve in-scope student ids first when filtering by class — cheaper
  // than a SQL join and keeps the shape simple.
  let studentIdScope: string[] | null = null;
  if (classId) {
    const { data: enrollments, error: enrollErr } = await reader
      .from("student_enrollments")
      .select("student_id")
      .eq("class_id", classId)
      .eq("status", "active");
    if (enrollErr) {
      console.error("[ptm-notes.GET] class list:", enrollErr);
      return NextResponse.json({ error: "Failed to load PTM notes" }, { status: 500 });
    }
    studentIdScope = (enrollments ?? []).map(
      (e) => e.student_id as string
    );
    // Empty class → return empty list, avoid empty .in() blowing up.
    if (studentIdScope.length === 0) {
      return NextResponse.json({ data: [] });
    }
  }

  let query = reader
    .from("ptm_notes")
    .select(
      "id, student_id, exam_type_id, meeting_date, attendance, teacher_remarks, parent_remarks, action_points, recorded_by, created_at, updated_at"
    )
    .order("meeting_date", { ascending: false });

  if (studentIdScope) query = query.in("student_id", studentIdScope);
  if (meetingDate) query = query.eq("meeting_date", meetingDate);
  if (studentId) query = query.eq("student_id", studentId);
  if (examTypeId) query = query.eq("exam_type_id", examTypeId);

  const { data, error } = await query;
  if (error) {
    console.error("[ptm-notes.GET] list:", error);
    return NextResponse.json({ error: "Failed to load PTM notes" }, { status: 500 });
  }
  return NextResponse.json({ data: data ?? [] });
}

// POST /api/ptm-notes
// Body: { exam_type_id?, entries: [{ student_id, meeting_date, attendance,
//   teacher_remarks?, parent_remarks?, action_points? }] }
//
// Bulk upsert via ON CONFLICT(student_id, meeting_date). Teacher and admin
// allowed; RLS enforces per-row access beyond that.
export async function POST(request: Request) {
  const caller = await authorizeMarksCaller("ptm_notes");
  if (!caller.ok) {
    return NextResponse.json({ error: caller.error }, { status: caller.status });
  }
  const { admin } = caller;

  const body = await request.json();
  const parsed = ptmNotesBulkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid data", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const { exam_type_id, entries } = parsed.data;

  // A teacher may only write notes for students in their own classes.
  if (caller.teacherId) {
    const inScope = await getTeacherStudentIds(admin, caller.teacherId);
    if (entries.some((e) => !inScope.has(e.student_id))) {
      return NextResponse.json(
        { error: "You can only record PTM notes for students in your own classes." },
        { status: 403 }
      );
    }
  }

  const rows = entries.map((e) => ({
    student_id: e.student_id,
    // Left out when no exam is chosen, so re-saving a meeting without picking
    // its exam keeps the link it already has.
    ...(exam_type_id ? { exam_type_id } : {}),
    meeting_date: e.meeting_date,
    attendance: e.attendance,
    teacher_remarks: e.teacher_remarks ?? null,
    parent_remarks: e.parent_remarks ?? null,
    action_points: e.action_points ?? null,
    recorded_by: caller.userId,
  }));

  const { data, error } = await admin
    .from("ptm_notes")
    .upsert(rows, { onConflict: "student_id,meeting_date" })
    .select(
      "id, student_id, exam_type_id, meeting_date, attendance, teacher_remarks, parent_remarks, action_points, recorded_by, created_at, updated_at"
    );

  if (error) {
    console.error("[ptm-notes.POST] upsert:", error);
    return NextResponse.json({ error: "Failed to save PTM notes" }, { status: 500 });
  }
  return NextResponse.json({ data: data ?? [], count: data?.length ?? 0 });
}
