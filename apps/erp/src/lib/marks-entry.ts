// The checks every marks-writing route shares.
//
// Marks are written on the service-role client, because editors (role 'staff')
// have no write policy on the exam tables: on the cookie client their saves
// were refused by the database after the permission check had let them in.
// Service role skips RLS, so these checks are the only gate. Run them before
// any write.

import { createClient } from "@nkps/shared/lib/supabase/server";
import { createAdminClient } from "@nkps/shared/lib/supabase/admin";
import type { FeatureKey } from "@nkps/shared/lib/permissions";
import { getTeacherIdForUser } from "@/lib/teacher-scope";

type AdminClient = ReturnType<typeof createAdminClient>;

export interface CheckFailure {
  ok: false;
  status: number;
  error: string;
}

export interface MarksCaller {
  ok: true;
  userId: string;
  /** 'editor' is anyone let in by the feature grant rather than by role. */
  kind: "admin" | "teacher" | "editor";
  teacherId: string | null;
  admin: AdminClient;
}

const fail = (status: number, error: string): CheckFailure => ({
  ok: false,
  status,
  error,
});

// `.in()` lists travel in the URL, so long ones have to be split.
const CHUNK = 150;

function chunks<T>(items: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
}

/** Signed-in admin, teacher, or holder of `featureKey`. */
export async function authorizeMarksCaller(
  featureKey: FeatureKey
): Promise<MarksCaller | CheckFailure> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail(401, "Unauthorized");

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile) return fail(401, "Unauthorized");

  if (profile.role === "admin") {
    return { ok: true, userId: user.id, kind: "admin", teacherId: null, admin };
  }
  if (profile.role === "teacher") {
    const teacherId = await getTeacherIdForUser(admin, user.id);
    if (!teacherId) {
      return fail(403, "No teacher record is linked to this account");
    }
    return { ok: true, userId: user.id, kind: "teacher", teacherId, admin };
  }
  if (!(await hasFeature(admin, user.id, featureKey))) {
    return fail(403, "Forbidden");
  }
  return { ok: true, userId: user.id, kind: "editor", teacherId: null, admin };
}

async function hasFeature(
  admin: AdminClient,
  userId: string,
  featureKey: FeatureKey
): Promise<boolean> {
  const { data } = await admin
    .from("editor_permissions")
    .select("feature_key")
    .eq("editor_id", userId)
    .eq("feature_key", featureKey)
    .maybeSingle();
  return !!data;
}

export interface ExamTarget {
  ok: true;
  academicYearId: string;
  /** What marks for this exam are out of in this class. */
  maxMarks: number;
}

/**
 * What an exam is out of for one class: the class's own maximum when Result
 * Master sets one, otherwise the exam's.
 */
export async function loadExamTarget(
  admin: AdminClient,
  classId: string,
  examTypeId: string
): Promise<ExamTarget | CheckFailure> {
  const [cls, exam, config] = await Promise.all([
    admin.from("classes").select("academic_year_id").eq("id", classId).maybeSingle(),
    admin
      .from("exam_types")
      .select("max_marks, academic_year_id")
      .eq("id", examTypeId)
      .maybeSingle(),
    admin
      .from("class_exam_configs")
      .select("max_marks_override")
      .eq("class_id", classId)
      .eq("exam_type_id", examTypeId)
      .maybeSingle(),
  ]);
  const error = cls.error ?? exam.error ?? config.error;
  if (error) {
    console.error("[marks-entry] exam lookup:", error);
    return fail(500, "Could not check the class and exam. Please try again.");
  }
  if (!cls.data) return fail(404, "Class not found");
  if (!exam.data) return fail(404, "Exam type not found");
  if (cls.data.academic_year_id !== exam.data.academic_year_id) {
    return fail(400, "This exam belongs to a different session from the class");
  }
  return {
    ok: true,
    academicYearId: exam.data.academic_year_id as string,
    maxMarks: Number(config.data?.max_marks_override ?? exam.data.max_marks),
  };
}

/** Null when the class is assigned the subject. */
export async function checkClassTakesSubject(
  admin: AdminClient,
  classId: string,
  subjectId: string
): Promise<CheckFailure | null> {
  const { data, error } = await admin
    .from("class_subjects")
    .select("id")
    .eq("class_id", classId)
    .eq("subject_id", subjectId)
    .limit(1);
  if (error) {
    console.error("[marks-entry] class subject lookup:", error);
    return fail(500, "Could not check the subject. Please try again.");
  }
  return data.length > 0
    ? null
    : fail(400, "This class is not assigned that subject");
}

/**
 * Null when every student has an enrolment in the class. Any status counts:
 * marks are still corrected after students have been marked passed or failed.
 */
export async function checkStudentsInClass(
  admin: AdminClient,
  classId: string,
  studentIds: readonly string[]
): Promise<CheckFailure | null> {
  const wanted = [...new Set(studentIds)];
  const found = new Set<string>();
  for (const batch of chunks(wanted)) {
    const { data, error } = await admin
      .from("student_enrollments")
      .select("student_id")
      .eq("class_id", classId)
      .in("student_id", batch);
    if (error) {
      console.error("[marks-entry] enrolment lookup:", error);
      return fail(500, "Could not check the class list. Please try again.");
    }
    for (const row of data) found.add(row.student_id as string);
  }
  const missing = wanted.length - found.size;
  return missing === 0
    ? null
    : fail(
        400,
        `${missing} student${missing === 1 ? " is" : "s are"} not in this class. Refresh the page and try again.`
      );
}

/**
 * Null when the marks may be changed.
 *
 * A finalized marksheet (this exam's, or the year-final) is an official copy:
 * only an admin or a holder of `publish_results` may change marks under it.
 * Published marks are visible to families, so an editor without that grant is
 * stopped there too; teachers may still correct their own subject.
 *
 * A lookup that fails refuses the save. Treating it as "not locked" is how a
 * finalized marksheet gets overwritten.
 */
export async function checkMarksUnlocked(
  caller: MarksCaller,
  target: {
    classId: string;
    examTypeId: string;
    academicYearId: string;
    studentIds: readonly string[];
    /** Omit to skip the published check (co-scholastic grades have no subject). */
    subjectId?: string;
  }
): Promise<CheckFailure | null> {
  if (caller.kind === "admin") return null;
  const { admin } = caller;
  if (await hasFeature(admin, caller.userId, "publish_results")) return null;

  const unreadable = fail(
    500,
    "Could not check whether these marks are locked. Please try again."
  );
  const locked = new Set<string>();
  const published = new Set<string>();
  for (const batch of chunks([...new Set(target.studentIds)])) {
    const { data, error } = await admin
      .from("marksheet_publications")
      .select("student_id")
      .eq("class_id", target.classId)
      .is("unpublished_at", null)
      .or(
        `exam_type_id.eq.${target.examTypeId},academic_year_id.eq.${target.academicYearId}`
      )
      .in("student_id", batch);
    if (error) {
      console.error("[marks-entry] marksheet lock lookup:", error);
      return unreadable;
    }
    for (const row of data) locked.add(row.student_id as string);

    if (caller.kind === "editor" && target.subjectId) {
      const res = await admin
        .from("results")
        .select("student_id")
        .eq("subject_id", target.subjectId)
        .eq("exam_type_id", target.examTypeId)
        .eq("is_published", true)
        .in("student_id", batch);
      if (res.error) {
        console.error("[marks-entry] published lookup:", res.error);
        return unreadable;
      }
      for (const row of res.data) published.add(row.student_id as string);
    }
  }
  if (locked.size > 0) {
    return fail(
      409,
      `${locked.size} student${locked.size === 1 ? " has" : "s have"} a finalized marksheet covering this exam. Ask an admin to unpublish it first.`
    );
  }
  if (published.size > 0) {
    return fail(
      409,
      `${published.size} of these marks ${published.size === 1 ? "is" : "are"} already published to families. Ask an admin to unpublish them first.`
    );
  }
  return null;
}
