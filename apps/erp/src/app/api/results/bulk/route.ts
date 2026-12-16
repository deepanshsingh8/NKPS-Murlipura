import { NextResponse } from "next/server";
import { resultsBulkSchema } from "@nkps/shared/lib/validations";
import { computeGrade, resolveGradeScaleForClass } from "@/lib/grading";
import { teacherTeachesClassSubject } from "@/lib/teacher-scope";
import {
  authorizeMarksCaller,
  checkClassTakesSubject,
  checkMarksUnlocked,
  checkStudentsInClass,
  loadExamTarget,
} from "@/lib/marks-entry";

export async function POST(request: Request) {
  try {
    // Admin, teacher, or editor with the `results` permission.
    const caller = await authorizeMarksCaller("results");
    if (!caller.ok) {
      return NextResponse.json({ error: caller.error }, { status: caller.status });
    }
    const { admin } = caller;

    const body = await request.json();
    const result = resultsBulkSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: "Invalid data", details: result.error.flatten() },
        { status: 400 }
      );
    }

    const { class_id, subject_id, exam_type_id, entries } = result.data;

    // A teacher may only post marks for a class and subject they teach.
    if (
      caller.teacherId &&
      !(await teacherTeachesClassSubject(
        admin,
        caller.teacherId,
        class_id,
        subject_id
      ))
    ) {
      return NextResponse.json(
        { error: "You don't teach this class/subject" },
        { status: 403 }
      );
    }

    const exam = await loadExamTarget(admin, class_id, exam_type_id);
    if (!exam.ok) {
      return NextResponse.json({ error: exam.error }, { status: exam.status });
    }
    const { maxMarks } = exam;

    const invalidEntries = entries.filter(
      (entry) => entry.marks_obtained < 0 || entry.marks_obtained > maxMarks
    );
    if (invalidEntries.length > 0) {
      return NextResponse.json(
        {
          error: `Marks must be between 0 and ${maxMarks}`,
          invalid_entries: invalidEntries.map((e) => ({
            student_id: e.student_id,
            marks_obtained: e.marks_obtained,
          })),
        },
        { status: 400 }
      );
    }

    const studentIds = entries.map((e) => e.student_id);
    const problem =
      (await checkClassTakesSubject(admin, class_id, subject_id)) ??
      (await checkStudentsInClass(admin, class_id, studentIds)) ??
      (await checkMarksUnlocked(caller, {
        classId: class_id,
        examTypeId: exam_type_id,
        academicYearId: exam.academicYearId,
        studentIds,
        subjectId: subject_id,
      }));
    if (problem) {
      return NextResponse.json({ error: problem.error }, { status: problem.status });
    }

    // Resolve the grade scale for this class once (falls back to default scale).
    const scale = await resolveGradeScaleForClass(admin, class_id);
    const bands = scale?.bands ?? [];

    // Build records for upsert
    const records = entries.map((entry) => ({
      student_id: entry.student_id,
      class_id,
      subject_id,
      exam_type_id,
      marks_obtained: entry.marks_obtained,
      max_marks: maxMarks,
      grade: computeGrade((entry.marks_obtained / maxMarks) * 100, bands),
      entered_by: caller.userId,
    }));

    const { error } = await admin
      .from("results")
      .upsert(records, {
        onConflict: "student_id,subject_id,exam_type_id",
      });

    if (error) {
      console.error("Results upsert error:", error);
      return NextResponse.json(
        { error: "Failed to save results" },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, count: records.length });
  } catch (err) {
    console.error("API error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
