import { NextRequest, NextResponse } from "next/server";
import { classTestUpdateSchema } from "@nkps/shared/lib/validations";
import { computeGrade, resolveGradeScaleForClass } from "@/lib/grading";
import { teacherTeachesClassSubject } from "@/lib/teacher-scope";
import { authorizeMarksCaller } from "@/lib/marks-entry";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * Loads the class test and confirms the caller may change it: an admin, a
 * class_tests editor, or the teacher of that class and subject.
 */
async function loadAndAuthorize(testId: string) {
  const caller = await authorizeMarksCaller("class_tests");
  if (!caller.ok) return caller;
  const { admin } = caller;

  const { data: test } = await admin
    .from("class_tests")
    .select("id, class_id, subject_id, max_marks")
    .eq("id", testId)
    .maybeSingle();
  if (!test) {
    return { ok: false as const, status: 404, error: "Class test not found" };
  }
  if (
    caller.teacherId &&
    !(await teacherTeachesClassSubject(
      admin,
      caller.teacherId,
      test.class_id as string,
      test.subject_id as string
    ))
  ) {
    return {
      ok: false as const,
      status: 403,
      error: "You don't teach this class/subject",
    };
  }
  return {
    ok: true as const,
    admin,
    classId: test.class_id as string,
    maxMarks: Number(test.max_marks),
  };
}

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  const { id } = await params;
  const auth = await loadAndAuthorize(id);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { admin } = auth;

  const body = await request.json();
  const parsed = classTestUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid data", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) patch.name = parsed.data.name.trim();
  if (parsed.data.test_date !== undefined) patch.test_date = parsed.data.test_date;
  if (parsed.data.max_marks !== undefined) patch.max_marks = parsed.data.max_marks;
  if (parsed.data.weightage !== undefined) patch.weightage = parsed.data.weightage;
  if (parsed.data.is_published !== undefined) patch.is_published = parsed.data.is_published;

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "No fields to update" }, { status: 400 });
  }
  patch.updated_at = new Date().toISOString();

  // Each saved mark carries its own copy of the maximum, and the final result
  // is worked out from that copy. Changing the test alone would leave them
  // disagreeing, so the marks move with it.
  const newMax = parsed.data.max_marks;
  if (newMax !== undefined && newMax !== auth.maxMarks) {
    const { data: marks, error: marksErr } = await admin
      .from("class_test_results")
      .select("class_test_id, student_id, marks_obtained, entered_by, remarks")
      .eq("class_test_id", id);
    if (marksErr) {
      console.error("[class-tests.PATCH] read marks:", marksErr);
      return NextResponse.json(
        { error: "Failed to update class test" },
        { status: 500 }
      );
    }
    const tooHigh = marks.filter((m) => Number(m.marks_obtained) > newMax).length;
    if (tooHigh > 0) {
      return NextResponse.json(
        {
          error: `${tooHigh} student${tooHigh === 1 ? " has" : "s have"} more than ${newMax} marks in this test. Correct those marks first.`,
        },
        { status: 409 }
      );
    }
    if (marks.length > 0) {
      const scale = await resolveGradeScaleForClass(admin, auth.classId);
      const bands = scale?.bands ?? [];
      const { error: rescaleErr } = await admin.from("class_test_results").upsert(
        marks.map((m) => ({
          ...m,
          max_marks: newMax,
          grade: computeGrade((Number(m.marks_obtained) / newMax) * 100, bands),
        })),
        { onConflict: "class_test_id,student_id" }
      );
      if (rescaleErr) {
        console.error("[class-tests.PATCH] update marks:", rescaleErr);
        return NextResponse.json(
          { error: "Failed to update class test" },
          { status: 500 }
        );
      }
    }
  }

  const { error, data } = await admin
    .from("class_tests")
    .update(patch)
    .eq("id", id)
    .select(
      "id, class_id, subject_id, name, test_date, max_marks, weightage, is_published, updated_at"
    )
    .single();

  if (error) {
    console.error("Class test update error:", error);
    return NextResponse.json(
      { error: "Failed to update class test" },
      { status: 500 }
    );
  }
  return NextResponse.json({ data });
}

export async function DELETE(_request: NextRequest, { params }: RouteParams) {
  const { id } = await params;
  const auth = await loadAndAuthorize(id);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { admin } = auth;

  const { error } = await admin.from("class_tests").delete().eq("id", id);
  if (error) {
    console.error("Class test delete error:", error);
    return NextResponse.json(
      { error: "Failed to delete class test" },
      { status: 500 }
    );
  }
  return NextResponse.json({ success: true });
}
